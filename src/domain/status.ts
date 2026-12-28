/** The only place where status lifecycles are defined. The UI and the mock backend both read it. */
export const ORDER_STATUSES = ['Pending', 'Scheduled', 'In Transit', 'Completed', 'Partially Delivered', 'Failed', 'Cancelled'] as const
export type OrderStatus = (typeof ORDER_STATUSES)[number]

export const PLAN_STATUSES = ['Draft', 'Finalized', 'Dispatched', 'Completed', 'Cancelled'] as const
export type PlanStatus = (typeof PLAN_STATUSES)[number]

export const TRIP_STATUSES = ['Draft', 'Planned', 'Loading', 'Dispatched', 'Completed', 'Cancelled'] as const
export type TripStatus = (typeof TRIP_STATUSES)[number]

type Transitions<S extends string> = Readonly<Record<S, readonly S[]>>

const ORDER: Transitions<OrderStatus> = {
  Pending: ['Scheduled', 'Cancelled'],
  // Back to Pending happens when a finalized plan is reopened. A scheduled order sits on a
  // locked plan, so it has to be released that way before it can be cancelled.
  Scheduled: ['Pending', 'In Transit'],
  'In Transit': ['Completed', 'Partially Delivered', 'Failed'],
  // A result can be corrected while the trip is still open.
  Completed: ['Partially Delivered', 'Failed'],
  'Partially Delivered': ['Completed', 'Failed'],
  Failed: ['Completed', 'Partially Delivered'],
  Cancelled: [],
}

const PLAN: Transitions<PlanStatus> = {
  Draft: ['Finalized', 'Cancelled'],
  Finalized: ['Draft', 'Dispatched', 'Cancelled'],
  Dispatched: ['Completed'],
  Completed: [],
  Cancelled: [],
}

const TRIP: Transitions<TripStatus> = {
  Draft: ['Planned', 'Cancelled'],
  Planned: ['Draft', 'Loading', 'Cancelled'],
  Loading: ['Planned', 'Dispatched', 'Cancelled'],
  Dispatched: ['Completed'],
  Completed: [],
  Cancelled: [],
}

const TABLES = { order: ORDER, plan: PLAN, trip: TRIP } as const
export interface StatusOf {
  order: OrderStatus
  plan: PlanStatus
  trip: TripStatus
}
export type Lifecycle = keyof StatusOf

export function allowedTransitions<K extends Lifecycle>(kind: K, from: StatusOf[K]): readonly StatusOf[K][] {
  const table = TABLES[kind] as unknown as Transitions<StatusOf[K]>
  return table[from]
}

export const canTransition = <K extends Lifecycle>(kind: K, from: StatusOf[K], to: StatusOf[K]) =>
  allowedTransitions(kind, from).includes(to)

/** Date changes, splits and plan assignment are planning edits, so they stop once the order is on a locked plan. */
export const isOrderEditable = (status: OrderStatus) => status === 'Pending'

export const ORDER_TABS = {
  pending: ['Pending'],
  scheduled: ['Scheduled', 'In Transit'],
  completed: ['Completed', 'Partially Delivered', 'Failed'],
  all: ORDER_STATUSES,
} as const satisfies Record<string, readonly OrderStatus[]>
export type OrderTab = keyof typeof ORDER_TABS
