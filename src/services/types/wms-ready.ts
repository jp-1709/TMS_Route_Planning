/** Replies of `quantbit_3pl.ils_tms.wms_orders`. */
export interface WmsReadyDoc {
  order: string
  reference: string
  customer: string
  facility: string
  location: string
  location_name: string
  /** ISO date. */
  expected_date: string | null
  status: string
  ordered_qty: number
  picked_qty: number
  weight_kg: number
  cbm: number
  temperature: string
  stage_bins: string[]
  /** 1 while there is still something to pick: view only. */
  picking: 0 | 1
  /** Why it cannot be added. */
  problem: string | null
  notes: string[]
  items: { item: string; description: string; qty: number; uom: string; stage_bin: string; pick_list: string }[]
}
export interface WmsReadyList {
  ready: WmsReadyDoc[]
  picking: WmsReadyDoc[]
}
export interface WmsSent {
  order: string
  state: 'Sent' | 'Already Sent' | 'Pending Approval' | 'Credit Hold' | 'Waiting for Transport' | 'Failed'
  message: string
}
