import { ApiError } from '../errors'
import type { LiveClient } from './client'

export type Row = Record<string, unknown> & { name: string; modified?: string }
type Filter = [field: string, op: string, value: unknown]

interface Source {
  doctype: string
  fields: string[]
  filters?: Filter[]
  /** Child tables: the table field on the parent and the DocType of its rows. */
  children?: { field: string; doctype: string; fields: string[] }[]
  /** Without access to it the app still works, with less to show. */
  optional?: boolean
}

const RULE_FIELDS = ['average_speed_kmh', 'minutes_per_stop', 'minutes_per_unit', 'max_jobs_per_trip', 'fill_percent', 'driver_shift_start', 'driver_shift_end', 'overnight', 'delivery_from', 'delivery_to']
const STAMPS = ['name', 'owner', 'creation', 'modified', 'docstatus']
export const SOURCES: readonly Source[] = [
  {
    doctype: 'Transport Job',
    fields: ['job_date', 'transport_request', 'customer', 'service_profile', 'company', 'origin', 'destination', 'planned_pickup', 'planned_delivery', 'cargo_weight', 'cargo_volume', 'number_of_packages', 'temperature_class', 'notes', 'operational_status', 'cancellation_reason', 'parent_transport_job'],
    // A draft job is not released for transport yet.
    filters: [['docstatus', '>', 0]],
  },
  {
    doctype: 'Transport Request', optional: true, fields: ['customer_reference', 'external_reference', 'source_doctype', 'source_document'],
    children: [{ field: 'items', doctype: 'Transport Request Item', fields: ['item', 'item_description', 'quantity', 'number_of_packages', 'gross_weight', 'volume'] }],
  },
  // The warehouse order a transport job was sent from.
  { doctype: 'WMS Shipment Order', optional: true, fields: ['operational_status'], filters: [['docstatus', '<', 2]] },
  {
    doctype: 'Transport Trip',
    fields: ['trip_status', 'vehicle', 'driver', 'origin', 'planned_start', 'planned_end', 'planned_distance', 'actual_start', 'actual_end', 'actual_distance', 'odometer_start', 'odometer_end', 'allocated_weight', 'allocated_volume', 'interrupted_reason', 'route_plan_run',
      'tms_loading_started_at', 'tms_app_dispatched_at', 'tms_app_closed_at', 'tms_delay_reason', 'tms_delay_note', 'tms_cancel_reason', 'tms_loaded_lines'],
    children: [
      { field: 'stops', doctype: 'Transport Trip Stop', fields: ['stop_type', 'location', 'transport_job', 'stop_status', 'planned_arrival', 'planned_departure', 'actual_arrival', 'actual_departure', 'failure_reason'] },
      { field: 'allocations', doctype: 'Transport Trip Allocation', fields: ['transport_job', 'allocation_status', 'number_of_packages'] },
    ],
  },
  {
    doctype: 'Route Plan Run', optional: true, fields: ['plan_name', 'plan_type', 'plan_date', 'company', 'status', 'plan_start', 'depot_location', 'cancel_reason', ...RULE_FIELDS],
    children: [
      { field: 'jobs', doctype: 'Route Plan Job', fields: ['transport_job'] },
      { field: 'vehicles', doctype: 'Route Plan Vehicle', fields: ['vehicle', 'driver', 'overload_reason', 'overload_by'] },
      { field: 'results', doctype: 'Route Plan Result Stop', fields: ['vehicle', 'sequence', 'stop_type', 'location', 'reference_name', 'planned_arrival', 'planned_departure', 'leg_distance_km', 'locked'] },
      { field: 'unassigned', doctype: 'Route Plan Unassigned', fields: ['reference_name', 'reason'] },
    ],
  },
  { doctype: 'Route Plan Type', optional: true, fields: ['plan_type_name', 'customer', 'warehouse', 'return_to_start', 'check_permits', ...RULE_FIELDS], filters: [['active', '=', 1]] },
  {
    doctype: 'Vehicle',
    fields: ['tms_vehicle_type', 'tms_maximum_weight', 'tms_maximum_volume', 'tms_current_status', 'tms_default_driver', 'tms_temperature_controlled', 'tms_telematics_vehicle_id', 'tms_last_position_at', 'tms_last_position_lat', 'tms_last_position_lng', 'tms_approved_customers', 'last_odometer'],
    filters: [['tms_active', '=', 1]],
    children: [{ field: 'tms_documents', doctype: 'Transport Compliance Document', fields: ['document_type', 'document_number', 'expiry_date'] }],
  },
  { doctype: 'Transport Vehicle Type', fields: ['maximum_weight', 'maximum_volume', 'length', 'width', 'height', 'standard_cost_per_km'], optional: true },
  { doctype: 'Driver', fields: ['full_name', 'status', 'employee', 'tms_legacy_driver_code', 'cell_number', 'license_number', 'expiry_date', 'tms_current_status', 'tms_shift_start_time', 'tms_shift_end_time'] },
  { doctype: 'Logistics Location', fields: ['location_name', 'location_type', 'city', 'latitude', 'longitude', 'tms_access_time_from', 'tms_access_time_to'], filters: [['active', '=', 1]] },
  {
    doctype: 'Item',
    fields: ['item_name', 'description', 'stock_uom', 'custom_wms_length', 'custom_wms_width', 'custom_wms_height', 'custom_wms_dimension_uom', 'custom_wms_unit_volume', 'custom_wms_temperature_class', 'weight_per_unit', 'weight_uom'],
    filters: [['is_stock_item', '=', 1], ['disabled', '=', 0]],
  },
]

const FRESH_MS = 4_000
/** Deleted and deactivated records never show up as changes, so everything is read again now and then. */
const FULL_MS = 5 * 60_000
const PARENTS_PER_REQUEST = 50

/**
 * The records of the site, indexed by name, with child rows indexed by parent.
 * After the first load only records changed since the newest `modified` are asked for, and child rows only for those.
 */
export class LiveStore {
  private tables = new Map<string, Map<string, Row>>()
  private lines = new Map<string, Map<string, Row[]>>()
  private running: Promise<void> | null = null
  private syncedAt = -Infinity
  private fullAt = -Infinity
  /** Goes up when any record changed, so results derived from the store can be kept until then. */
  version = 0
  readonly denied = new Set<string>()

  constructor(private readonly client: LiveClient, private readonly clock: () => number = Date.now) {}

  table = (doctype: string): ReadonlyMap<string, Row> => this.tables.get(doctype) ?? new Map<string, Row>()
  children = (doctype: string, parent: string): readonly Row[] => this.lines.get(doctype)?.get(parent) ?? []

  /** Callers at the same time share one round of requests. */
  async sync(force = false): Promise<void> {
    if (force && this.running) await this.running.catch(() => undefined)
    if (!force && this.clock() - this.syncedAt < FRESH_MS) return
    this.running ??= this.load().finally(() => (this.running = null))
    return this.running
  }

  private async load() {
    const started = this.clock()
    const full = started - this.fullAt >= FULL_MS
    // Nothing is stored until every table has arrived: a failure half-way must not leave trips without their orders.
    const parts = await Promise.all(SOURCES.map((s) => this.read(s, full)))
    let changed = false
    for (const apply of parts) changed = apply() || changed
    if (changed) this.version++
    this.syncedAt = this.clock()
    if (full) this.fullAt = started
  }

  private list = (doctype: string, fields: string[], filters: Filter[], order_by: string) =>
    this.client.get<Row[]>('frappe.client.get_list', { doctype, fields, filters, order_by, limit_page_length: 0 })

  private async read(s: Source, full: boolean): Promise<() => boolean> {
    const known = this.table(s.doctype)
    let since = ''
    if (!full) for (const r of known.values()) if ((r.modified ?? '') > since) since = r.modified!
    let rows: Row[]
    let lines: Row[][] = []
    let changed: Row[]
    try {
      rows = await this.list(s.doctype, [...STAMPS, ...s.fields], [...(s.filters ?? []), ...(since ? [['modified', '>=', since] satisfies Filter] : [])], 'modified asc')
      changed = rows.filter((r) => known.get(r.name)?.modified !== r.modified)
      lines = await Promise.all((s.children ?? []).map((c) => this.readLines(s, c, full ? null : changed.map((r) => r.name))))
    } catch (e) {
      if (!s.optional || !(e instanceof ApiError) || e.kind !== 'permission') throw e
      return () => {
        this.denied.add(s.doctype)
        return this.tables.delete(s.doctype)
      }
    }
    return () => {
      this.denied.delete(s.doctype)
      const table = full ? new Map<string, Row>() : new Map(known)
      for (const r of rows) table.set(r.name, r)
      this.tables.set(s.doctype, table)
      s.children?.forEach((c, i) => {
        const index = full ? new Map<string, Row[]>() : new Map(this.lines.get(c.doctype))
        if (!full) for (const r of changed) index.delete(r.name)
        for (const line of lines[i]!) {
          const list = index.get(line.name)
          if (list) list.push(line)
          else index.set(line.name, [line])
        }
        this.lines.set(c.doctype, index)
      })
      return full || changed.length > 0
    }
  }

  /** Child rows come through their parent. Asked for directly, Frappe refuses those of a table without permissions of its own. */
  private async readLines(s: Source, table: { field: string; fields: string[] }, names: string[] | null): Promise<Row[]> {
    const fields = ['name', `${table.field}.idx as line`, ...table.fields.map((f) => `${table.field}.${f}`)]
    const filters = s.filters ?? []
    const blocks: (string[] | null)[] = names ? [] : [null]
    if (names) for (let i = 0; i < names.length; i += PARENTS_PER_REQUEST) blocks.push(names.slice(i, i + PARENTS_PER_REQUEST))
    const rows = (await Promise.all(blocks.map((b) => this.list(s.doctype, fields, b ? [...filters, ['name', 'in', b]] : filters, 'name asc')))).flat()
    // A parent without lines still comes back once, with an empty line number.
    return rows.filter((r) => r.line != null).sort((a, b) => Number(a.line) - Number(b.line))
  }
}
