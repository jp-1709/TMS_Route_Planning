import type { PlanRules } from '@/domain/planning'
import { createStore } from '@/lib/store'
import { api } from '@/services/api'

export type StepId = 'configuration' | 'vehicles' | 'jobs' | 'review'
export const STEPS: { id: StepId; label: string }[] = [
  { id: 'configuration', label: 'Configuration' }, { id: 'vehicles', label: 'Vehicles' }, { id: 'jobs', label: 'Jobs' }, { id: 'review', label: 'Review' },
]
export interface WizardState {
  step: StepId
  template: string
  date: string
  /** Null follows the suggestion. */
  name: string | null
  /** Only the values that differ from the template. */
  overrides: Partial<PlanRules>
  /** Vehicle to driver. */
  fleet: Record<string, string>
  /** Null means every job of the day, including those that still arrive. */
  jobs: string[] | null
}
export const START: WizardState = { step: 'configuration', template: '', date: '', name: null, overrides: {}, fleet: {}, jobs: null }

/** Lives outside the screen, so going to another page and back loses nothing. */
export const wizardStore = createStore<WizardState>(START)
/** `loading` until the server's copy of an unfinished wizard was looked up. */
export const draftStore = createStore<{ phase: 'new' | 'loading' | 'ready'; restored: boolean; saved: 'yes' | 'saving' | 'failed' | 'no' }>({ phase: 'new', restored: false, saved: 'no' })

let timer: ReturnType<typeof setTimeout> | undefined
async function save() {
  const state = JSON.stringify(wizardStore.get())
  draftStore.set((d) => ({ ...d, saved: 'saving' }))
  const ok = await api.planning.saveDraft(state).then(() => true, () => false)
  if (state === JSON.stringify(wizardStore.get())) draftStore.set((d) => ({ ...d, saved: ok ? 'yes' : 'failed' }))
}
export function change(patch: Partial<WizardState>) {
  wizardStore.set((s) => ({ ...s, ...patch }))
  clearTimeout(timer)
  timer = setTimeout(() => void save(), 800)
}

export async function openWizard() {
  if (draftStore.get().phase !== 'new') return
  draftStore.set((d) => ({ ...d, phase: 'loading' }))
  const saved = await api.planning.draft().catch(() => null)
  if (saved) wizardStore.set({ ...START, ...(JSON.parse(saved) as Partial<WizardState>) })
  draftStore.set({ phase: 'ready', restored: !!saved, saved: saved ? 'yes' : 'no' })
}
/** After the plan was created, or to start again. */
export function clearWizard(alsoServer: boolean) {
  clearTimeout(timer)
  wizardStore.set(START)
  draftStore.set({ phase: 'ready', restored: false, saved: 'no' })
  if (alsoServer) void api.planning.saveDraft(null).catch(() => {})
}
