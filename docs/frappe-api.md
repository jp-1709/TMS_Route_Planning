# What the app expects from Frappe

`src/services/frappeTransport.ts` is written and unit-tested against stubbed replies. It has not been run against a live site.

## Standard endpoints used

`GET|POST|PUT /api/resource/<DocType>[/<name>]`, with the session cookie and `X-Frappe-CSRF-Token`. `PUT` sends `modified`; Frappe's `TimestampMismatchError` becomes the conflict dialog. If the error reply also has `current` (the stored document), the dialog can show what changed.

DocType names are in `src/services/transport.ts` (`DOCTYPE`), fields in `src/services/types/doctypes.ts`. Multi-value fields (`cargo_types`, `permits`, `approved_customers`) are plain lists in JSON.

## Whitelisted methods to write

Prefix: `ils_tms.api.`

| Method | Arguments | Returns |
|---|---|---|
| `list_documents` | `doctype, start, page_length, cursor, search, filters, order_by` | `{rows, total, next_cursor}` |
| `workspace.session` | | `{user, full_name, roles, today, demo: false}` |
| `workspace.attention` | | `[{kind, count, ref, label}]` |
| `orders.tab_counts` | `filters, search` | `{pending, scheduled, completed, all}` |
| `orders.detail` | `name` | `{order, plan, trip, driver_name, vehicle, activity}` |
| `orders.cancel` | `orders: [{name, modified}], reason` | `{done, failed: [{name, message}]}` |
| `orders.change_date` | `orders, date` | same |
| `orders.assign_to_plan` | `orders, plan` | same |
| `orders.split` | `name, modified, reference_number, lines: [{idx, qty}]` | the new order |
| `items.bulk_upsert` | `rows` | `{created, updated, failed}` |
| `views.remove` | `name` | null |
| `imports.receive` | `document_id, orders` | the batch. Called by the WMS, not by the app |
| `imports.retry` | `name` | the batch |
| `imports.existing_references` | `references` (up to 2,000) | the ones already used |
| `imports.commit_orders` | `upload, filename, orders` (up to 100) | `{created, failed: [{name: reference, message}]}` |
| `planning.list` | `search, status, order_by, start, page_length` | page of plan summaries (`PlanSummaryDoc`) |
| `planning.fleet` | `date, customer` | `{busy: {vehicles, drivers}, previous, previous_date}` |
| `planning.jobs` | `date, customer` | free Pending orders (`PlanOrder`), with `left_over` = name of the locked plan that left them out |
| `planning.wizard_draft`, `planning.save_wizard_draft` | `state` (JSON text or null) | `{state, saved_at}` or null. One per user |
| `planning.create` | `plan` | `{name}` |
| `planning.board` | `plan` | `PlanBoardDoc` |
| `planning.generate` | `plan, modified` | `PlanBoardDoc`. The real optimizer goes here |
| `planning.save` | `plan, modified, layout` (`LayoutDoc`) | `PlanBoardDoc` |
| `planning.override` | `plan, modified, vehicle, reason` | `PlanBoardDoc` |
| `planning.finalize`, `planning.reopen`, `planning.cancel` | `plan, modified` and, for the last two, `reason` | `PlanBoardDoc` |
| `trips.list` | `date, status, search, order_by, start, page_length` | page of `TripSummaryDoc`. Draft trips only when asked for |
| `trips.detail` | `trip` | `TripDetailDoc` |
| `trips.start_loading`, `trips.stop_loading` | `trip, modified` | `TripDetailDoc` |
| `trips.check` | `trip, keys, on` | `{loaded}`. No `modified`, because several people may check one truck |
| `trips.dispatch` | `trip, modified, actual_start, start_odometer` | `TripDetailDoc` |
| `trips.record_stop` | `trip, modified, outlet, actual_arrival, actual_departure, note, short: [{order, line, qty}]` | `TripDetailDoc` |
| `trips.close` | `trip, modified, actual_end, end_odometer, delay_reason, delay_note` | `TripDetailDoc` |
| `trips.cancel` | `trip, modified, reason` | `TripDetailDoc` |
| `reports.day` | `date` | `DayDoc`: the day's figures, workflow counts and trips with their stops. `position` (latitude, longitude, heading, time) of a truck on the road comes from its telematics unit. Leave it out when there is none: the map then shows no truck |
| `reports.trips` | `from, to, customer, brand, vehicle, driver` (the last three are lists), `start, page_length` | page of `TripReportDoc`, without draft and cancelled trips. The KPI pack is calculated from these lines |

`workspace.session` may also return `now` (server clock). It fills the time fields of the trip forms.

`TMS Settings` is a single document. `list_documents` returns it as one row. An import batch has `issues: [{code, value, orders}]`, with the codes `unknown_item`, `unknown_outlet`, `reference_exists` and `invalid`.

Orders sent to `imports.*` carry `reference_number, outlet, shipment_date, order_category, service_type, source_address, address_type, remarks, items: [{item_code, qty, weight_kg, length_cm, width_cm}]`. Weight and size are optional.

`filters` maps a field to a value or `[operator, value]`. Operators: `=`, `!=`, `in`, `not in`, `>`, `<`, `>=`, `<=`, `between`, `is` (`set` / `not set`), `overlaps` (a multi-value field shares a value with the list).

Order list rows have `line_count` in place of `items`, plus `outlet_name`, `brand_name` and `region` fetched from the outlet.

## To do when connecting

Seen in the Frappe v16 source and not handled in `frappeTransport.ts` yet:

- Frappe answers 409 for a duplicate name. `toError` treats every 409 as an edit conflict. Only `exc_type: TimestampMismatchError` is one.
- After a session ends, Frappe answers 403 as Guest, not 401, so the app shows "not permitted" instead of the login page. Look at `session_expired` in the reply or the `user_id` cookie.
- Messages for single form fields are not read from the reply yet. The forms expect them in `ApiError.fields`.

## Rules the server must enforce

The mock enforces the same ones in `src/services/mock/handlers.ts`.

1. Order totals and cargo types are calculated from Item Master when the order is saved.
2. A change to an item's size or weight recalculates orders that are still Pending, and their draft trips.
3. Only Pending orders can change date, plan or quantity, or be cancelled. An order on a finalized plan is released by reopening the plan.
4. Taking an order off a draft plan also takes it off its trip and recalculates that trip.
5. On every plan, jobs on trips plus unassigned jobs equal selected jobs.
6. `source_ref` is unique, and so is `reference_number`.
7. A WMS document is accepted once. The same document id again is stored as a Duplicate and creates nothing.
8. A WMS batch is created as a whole or held as a whole (`Needs fix`). An uploaded order is created with all its lines or not at all.
9. Weight or size sent with an order replaces the Item Master value on that line, and later item changes leave the line alone.
10. Vehicles and drivers need at least one approved customer, and the default driver must be approved for every customer of the vehicle. Employee IDs are required and unique.
11. A vehicle in maintenance, or without a valid audit date on the movement date, cannot be planned. The same goes for a driver who is inactive, on leave or without a valid licence. See `src/domain/fleet.ts`.
12. A renamed or moved outlet is updated on its Pending orders only.
13. A plan uses only vehicles and drivers that are approved for its customer, valid on the movement date and on no other plan that day. Each driver has one vehicle.
14. A job cannot be moved to a truck without the outlet's permit (vehicle and driver both need it) or the cargo capability, or when the outlet has no coordinates.
15. A plan with a trip above 100% of payload or volume cannot be finalized without an override. Only the roles in TMS Settings may override. The reason is logged, and it ends when the load of that trip changes.
16. Finalizing sets trips to Planned and their orders to Scheduled. Reopening needs a reason and is refused while a trip is being loaded.
17. A vehicle cannot be dispatched while its earlier trip is open. The first dispatch sets the plan to Dispatched, the last closing sets it to Completed.
18. A stop with a missing quantity needs a note. A result can be corrected until the trip is closed.
19. A trip closes only when every stop has a result, the end odometer is at least the start odometer, and a trip later than the threshold has a delay reason. "Other" needs a note.
20. Cancelling a trip puts its orders back to Pending and lists them as unassigned on the plan.

Rules 13 to 16 are in `mock/planning-handlers.ts` and `domain/planning.ts`, 17 to 20 in `mock/trip-handlers.ts` and `domain/trip.ts`. Rules 7 to 9 are in `mock/import-handlers.ts`, 10 to 12 in `mock/master-rules.ts`.

On-time, average utilization and the other figures of `reports.day` follow `domain/report.ts`. `workspace.attention` lists the topics of `AttentionItem` in `services/types/doctypes.ts`.
