import type { FrappeDoc, ListParams, Page } from './types'

/** DocType names as they will exist in Frappe. */
export const DOCTYPE = {
  order: 'Distribution Order',
  item: 'Item',
  customer: 'Customer',
  brand: 'Brand',
  outlet: 'Outlet',
  warehouse: 'Warehouse',
  vehicle: 'Vehicle',
  driver: 'Driver',
  template: 'Planning Template',
  plan: 'Transport Plan',
  trip: 'Trip',
  importBatch: 'Import Batch',
  savedView: 'TMS Saved View',
  settings: 'TMS Settings',
} as const
export type DocTypeName = (typeof DOCTYPE)[keyof typeof DOCTYPE]

export interface CallOptions {
  signal?: AbortSignal
}

/**
 * The seam between the app and its backend. Results are `unknown` on purpose:
 * api.ts validates and maps them, so a transport cannot leak unchecked data into the UI.
 */
export interface Transport {
  list(doctype: DocTypeName, params: ListParams, opts?: CallOptions): Promise<Page<unknown>>
  get(doctype: DocTypeName, name: string, opts?: CallOptions): Promise<unknown>
  insert(doctype: DocTypeName, doc: object): Promise<unknown>
  /** `modified` is the timestamp the user last saw. A newer server copy rejects with ConflictError. */
  update(doctype: DocTypeName, name: string, patch: object, modified: string | undefined): Promise<unknown>
  /** Whitelisted server method, e.g. `orders.cancel`. */
  call(method: string, args: object, opts?: CallOptions): Promise<unknown>
}

export type DocRef = Required<Pick<FrappeDoc, 'name'>> & Pick<FrappeDoc, 'modified'>
