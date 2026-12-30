# Live connection to ERPNext

`VITE_API_MODE=live` runs the app on the records of `quantbit_3pl` and `quantbit_routing_optimization`. The Excel import needs `quantbit_3pl` with `ils_tms/order_import.py` (phase 3).

## Run it

1. Copy `.env.example` to `.env.local` and set `VITE_API_MODE=live` and `FRAPPE_SITE_URL=http://10.10.50.12:4001`.
2. Start `npm run dev` and open the app. It sends you to the ERPNext sign-in page, then back.

The app uses the rights of the signed-in user. Route plans need the role Route Planner or System Manager. A table the user may not read is left out.

## How data is loaded

- `src/services/live/store.ts` keeps each table in memory, indexed by name, with child rows indexed by parent. Screens that need the same table share one request.
- After the first load it asks only for records whose `modified` is the newest known time or later. Data is reused for 4 seconds. Every 5 minutes everything is read again, which is how deleted records disappear.
- `src/services/live/map.ts` turns the records into the documents the screens use.
- A save sends only the changed fields together with the `modified` time the user saw. ERPNext refuses it if someone else saved in between.

## What each screen shows

| App | ERPNext |
|---|---|
| Order | Transport Job, submitted or cancelled. Drafts are not shown |
| Warehouse status of an order | WMS Shipment Order the job's Transport Request was sent from |
| Import history | Transport Order Import, Excel files only |
| Outlet, warehouse | Logistics Location |
| Trip | Transport Trip |
| Plan | Route Plan Run |
| Vehicle, driver, item | Vehicle, Driver, Item |

- Distances and times on a plan board are the app's own estimate, not the optimizer's.
- A partly delivered stop shows no delivered quantity. ERPNext keeps it on the proof of delivery, which is not read.
- Brands are empty: ERPNext has no matching records.

## What can be saved

| Action | Goes to |
|---|---|
| Item: name, size, weight | Item |
| Outlet: name, city, coordinates, access times | Logistics Location |
| Vehicle: capacity, default driver, telematics id | Vehicle |
| Driver: name, phone, licence, shift | Driver |
| Excel upload | `order_import.commit_orders`, 10 orders per request. Each reference becomes one submitted Transport Request and Transport Job, or nothing. A known reference is refused |
| Create a plan | new Route Plan Run, with the plan name, the plan type and its rules |
| Generate | `solve_plan` |
| Move jobs, change the order of stops, take jobs off, lock a stop | `save_layout`, which checks load, temperature, permits and sharing and stores the new times |
| Allow a load above the limit | `allow_overload`, with a reason, for the roles in Routing Settings |
| Add or change a planning template | Route Plan Type |
| Finalize | `accept_plan`, which creates draft Transport Trips |
| Reopen or cancel a plan | `reopen_plan`, `cancel_plan`. The draft trips are cancelled. Refused once a trip has started |

Everything else is refused with a message and changes nothing: single new orders and masters, cancelling, splitting or moving orders, loading, dispatch, stop results and closing of trips, settings, templates and saved views. These need methods on the server.
