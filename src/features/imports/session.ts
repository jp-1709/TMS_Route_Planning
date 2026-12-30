import type { QueryClient } from '@tanstack/react-query'
import { wrap, type Remote } from 'comlink'
import { editLine, type ImportField, type ImportLine, type Mapping } from '@/domain/order-import'
import { masterQuery } from '@/features/masters/queries'
import { createStore } from '@/lib/store'
import { api } from '@/services/api'
import { errorMessage } from '@/services/errors'
import type { ItemRow } from '@/services/models'
import { keys } from '@/services/queryKeys'
import type { CheckResult, ImportService, SheetInfo } from '@/workers/import.worker'

export type Step = 'pick' | 'busy' | 'map' | 'fix' | 'done'
export interface ImportState {
  step: Step
  filename: string
  /** What is running, and how far it is when that is known. */
  busy?: { label: 'read' | 'check' | 'save'; done?: number; total?: number }
  error?: string
  sheet?: SheetInfo
  mapping: Mapping
  lines: ImportLine[]
  result?: CheckResult
  /** Goes up when many lines changed at once, so the grid picks its rows again. */
  version: number
  created: number
  /** Saved, but an approval in ERPNext is needed before they show as orders. */
  waiting: number
  failed: { name: string; message: string }[]
  stopped?: boolean
}
const START: ImportState = { step: 'pick', filename: '', mapping: {}, lines: [], version: 0, created: 0, waiting: 0, failed: [] }

/**
 * The running import. It lives outside the screen, so opening another page and coming back loses nothing.
 * It is kept in memory only.
 */
export const importStore = createStore<ImportState>(START)
const patch = (p: Partial<ImportState>) => importStore.set((s) => ({ ...s, ...p }))

const CHUNK = 100
let worker: Worker | undefined
let service: Remote<ImportService> | undefined
let upload = ''
let stop = new AbortController()
let items = new Map<string, boolean>()
let existing = new Set<string>()

const isComplete = (i: ItemRow) => i.cbm !== null && i.weightKg !== null

/** Ends the worker at once, whatever it is doing, and forgets the file. */
export function resetImport() {
  stop.abort()
  worker?.terminate()
  worker = service = undefined
  importStore.set(START)
}

/** Runs one step. A step that was cancelled must not write its result. */
async function run(job: (signal: AbortSignal) => Promise<void>, back: Step) {
  stop = new AbortController()
  const { signal } = stop
  // Terminating a worker leaves its open calls hanging, so the abort has to end the wait.
  const aborted = new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason as Error), { once: true }))
  try {
    await Promise.race([job(signal), aborted])
  } catch (e) {
    if (!signal.aborted) patch({ step: back, busy: undefined, error: errorMessage(e) })
  }
}

export function openFile(file: File) {
  if (!/\.xlsx$/i.test(file.name)) return patch({ error: 'Choose an .xlsx file. Older .xls and .csv files can be saved as .xlsx in Excel.' })
  resetImport()
  worker = new Worker(new URL('../../workers/import.worker.ts', import.meta.url), { type: 'module' })
  worker.onerror = (e) => patch({ step: 'pick', busy: undefined, error: e.message || 'The import could not start.' })
  service = wrap<ImportService>(worker)
  upload = `XLS-${crypto.randomUUID().slice(0, 8)}`
  patch({ step: 'busy', busy: { label: 'read' }, filename: file.name })
  void run(async (signal) => {
    const sheet = await service!.open(file)
    if (!signal.aborted) patch({ step: 'map', busy: undefined, sheet, mapping: sheet.mapping })
  }, 'pick')
}

export async function chooseSheet(name: string) {
  const sheet = await service!.choose(name)
  patch({ sheet, mapping: sheet.mapping })
}
export const setColumn = (field: ImportField, at: number | undefined) =>
  importStore.set((s) => ({ ...s, mapping: { ...s.mapping, [field]: at } }))
export const backToMapping = () => patch({ step: 'map', error: undefined })

export function checkFile(client: QueryClient, today: string) {
  patch({ step: 'busy', busy: { label: 'check', total: importStore.get().sheet?.rowCount }, error: undefined })
  void run(async (signal) => {
    const { lines, references } = await service!.read(importStore.get().mapping)
    const [known, outlets, master] = await Promise.all([
      api.imports.existing(references, signal),
      client.fetchQuery(masterQuery(api.resources.outlets)),
      api.items.all({ page: 1, size: 500 }),
    ])
    existing = known
    items = new Map(master.map((i) => [i.code, isComplete(i)]))
    const result = await service!.check({ today, existing, items, outlets: new Set(outlets.map((o) => o.name)) })
    if (!signal.aborted) importStore.set((s) => ({ ...s, step: 'fix', busy: undefined, lines, result, version: s.version + 1 }))
  }, 'map')
}

/** Changes one field on one or many lines and checks again. */
export async function editLines(rows: number[], field: ImportField, value: string) {
  const wanted = new Set(rows)
  const many = rows.length > 1
  importStore.set((s) => ({ ...s, lines: s.lines.map((l) => (wanted.has(l.row) ? editLine(l, field, value) : l)) }))
  try {
    if (field === 'reference' && value && !existing.has(value)) {
      const found = await api.imports.existing([value])
      if (found.size) {
        existing = new Set([...existing, ...found])
        await service!.check({ existing })
      }
    }
    const result = await service!.edit(rows, field, value)
    importStore.set((s) => ({ ...s, result, error: undefined, version: many ? s.version + 1 : s.version }))
  } catch (e) {
    patch({ error: errorMessage(e) })
  }
}

async function recheck(change: Parameters<ImportService['check']>[0]) {
  const result = await service!.check(change)
  importStore.set((s) => ({ ...s, result, version: s.version + 1 }))
}
export function itemSaved(item: ItemRow) {
  items = new Map(items).set(item.code, isComplete(item))
  return recheck({ items })
}
export async function outletSaved(client: QueryClient) {
  const outlets = await client.fetchQuery({ ...masterQuery(api.resources.outlets), staleTime: 0 })
  return recheck({ outlets: new Set(outlets.map((o) => o.name)) })
}

/** Sends the orders without errors, in blocks. Stopping keeps what was saved and leaves the rest in the wizard. */
export async function commit(client: QueryClient) {
  stop = new AbortController()
  const { signal } = stop
  const { filename } = importStore.get()
  patch({ step: 'busy', busy: { label: 'save' }, error: undefined })
  const orders = await service!.ready()
  const created: string[] = []
  const failed: ImportState['failed'] = []
  let waiting = 0
  let error: string | undefined
  try {
    for (let i = 0; i < orders.length && !signal.aborted; i += CHUNK) {
      patch({ busy: { label: 'save', done: i, total: orders.length } })
      const block = orders.slice(i, i + CHUNK)
      const r = await api.imports.commit(upload, filename, block)
      failed.push(...r.failed)
      waiting += r.waiting?.length ?? 0
      const refused = new Set(r.failed.map((f) => f.name))
      created.push(...block.map((o) => o.reference).filter((ref) => !refused.has(ref)))
    }
  } catch (e) {
    error = errorMessage(e)
  }
  const { lines, result } = await service!.drop(created)
  importStore.set((s) => ({
    ...s, step: 'done', busy: undefined, lines, result, error, failed, version: s.version + 1, created: s.created + created.length, waiting: s.waiting + waiting, stopped: signal.aborted && created.length < orders.length,
  }))
  for (const queryKey of [keys.imports, keys.orders.all, keys.attention]) void client.invalidateQueries({ queryKey })
}
export const stopSaving = () => stop.abort()
export const continueFixing = () => patch({ step: 'fix', error: undefined })
