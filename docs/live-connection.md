# Live connection to ERPNext

`VITE_API_MODE=live` runs the app on the records of `quantbit_3pl` and `quantbit_routing_optimization`. Nothing has to be installed on the server.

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
| Outlet, warehouse | Logistics Location |
| Trip | Transport Trip |
| Plan | Route Plan Run |
| Vehicle, driver, item | Vehicle, Driver, Item |

- Distances and times on a plan board are the app's own estimate, not the optimizer's.
- A partly delivered stop shows no delivered quantity. ERPNext keeps it on the proof of delivery, which is not read.
- ERPNext names plans itself, so the name typed in the plan wizard is not kept.
- Brands and import history are empty: ERPNext has no matching records.

## What can be saved

| Action | Goes to |
|---|---|
| Item: name, size, weight | Item |
| Outlet: name, city, coordinates, access times | Logistics Location |
| Vehicle: capacity, default driver, telematics id | Vehicle |
| Driver: name, phone, licence, shift | Driver |
| Create a plan | new Route Plan Run |
| Generate | `solve_plan` |
| Move one job to another truck | `move_job`, which solves the plan again |
| Finalize | `accept_plan`, which creates draft Transport Trips |

Everything else is refused with a message and changes nothing: new orders and masters, imports, cancelling, splitting or moving orders, loading, dispatch, stop results and closing of trips, reopening or cancelling a plan, the order of stops, taking a job off a trip, settings, templates and saved views. These need methods on the server.
