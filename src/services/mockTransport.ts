import { ApiError } from './errors'
import { mockControls } from './mock/controls'
import { collection, createDb, DEMO_USER, query, stamp } from './mock/db'
import { assertLatest, find, handlers, insertItem, insertOrder, patchItem } from './mock/handlers'
import { saveMaster } from './mock/master-rules'
import { DOCTYPE, type Transport } from './transport'
import type { DistributionOrder, FrappeDoc, Item, SavedView } from './types'

export interface MockOptions {
  /** Milliseconds per request. 0 in tests. */
  latency?: number
}

/** In-browser backend. State lives in memory, so a page reload restores the seed. */
export function createMockTransport({ latency = 160 }: MockOptions = {}): Transport {
  const db = createDb()

  async function reply<T>(work: () => T | Promise<T>, signal?: AbortSignal): Promise<T> {
    const wait = mockControls.slow ? 2500 : latency
    if (wait) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, wait)
        signal?.addEventListener('abort', () => {
          clearTimeout(timer)
          reject(new DOMException('Aborted', 'AbortError'))
        }, { once: true })
      })
    }
    signal?.throwIfAborted()
    if (mockControls.offline) throw new ApiError('network', 'The server could not be reached. (Demo: "Server offline" is on.)')
    // Copies, so the UI can never change the "server" by accident.
    return structuredClone(await work())
  }

  return {
    list: (doctype, params, opts) =>
      reply(() => {
        const page = query(collection(db, doctype), doctype, params)
        if (doctype === DOCTYPE.importBatch) return { ...page, rows: page.rows.map((r) => ({ ...r, staged: undefined })) }
        if (doctype !== DOCTYPE.order) return page
        return { ...page, rows: page.rows.map((r) => {
          const { items, ...head } = r as DistributionOrder
          return { ...head, line_count: items.length }
        }) }
      }, opts?.signal),
    get: (doctype, name, opts) => reply(() => find(collection(db, doctype), name, doctype), opts?.signal),
    insert: (doctype, doc) =>
      reply<FrappeDoc>(() => {
        if (doctype === DOCTYPE.order) return insertOrder(db, doc as Partial<DistributionOrder>)
        if (doctype === DOCTYPE.item) return insertItem(db, doc as Partial<Item>)
        if (doctype === DOCTYPE.savedView) {
          const at = stamp()
          const view = { ...(doc as SavedView), name: `VIEW-${at.replace(/\D/g, '')}`, owner: DEMO_USER, creation: at, modified: at }
          db.savedViews.push(view)
          return view
        }
        return saveMaster(db, doctype, doc as Partial<FrappeDoc>)
      }),
    update: (doctype, name, patch, modified) =>
      reply(() => {
        if (doctype !== DOCTYPE.item) {
          const doc = find(collection(db, doctype), name, doctype)
          assertLatest(doc, modified)
          return saveMaster(db, doctype, patch as Partial<FrappeDoc>, doc)
        }
        const item = find(db.items, name, 'Item')
        assertLatest(item, modified)
        return patchItem(db, item, patch as Partial<Item>)
      }),
    call: (method, args, opts) =>
      reply(() => {
        if (method === 'views.remove') {
          db.savedViews = db.savedViews.filter((v) => v.name !== (args as { name: string }).name)
          return null
        }
        const handler = handlers[method]
        if (!handler) throw new ApiError('not_found', `Method ${method} does not exist.`)
        return handler(db, args as Record<string, unknown>, opts?.signal)
      }, opts?.signal),
  }
}
