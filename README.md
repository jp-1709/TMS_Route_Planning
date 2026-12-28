# ILS Transport (TMS)

Transport management console for ILS Barka DC. React, TypeScript (strict), Tailwind v4, TanStack Start/Router/Query/Table/Virtual.

All five phases are built: Control Tower, Orders, Import Center, Planning (wizard, engine, plan board with map), Trips (loading, dispatch, stop results, closing), Reports (Trip List, customer KPI pack), Fleet, Masters and Settings. It runs on a seeded demo backend in the browser. It can also show and edit the records of an ERPNext site: see [docs/live-connection.md](docs/live-connection.md). What is still open is in [docs/frappe-api.md](docs/frappe-api.md).

## Run

```
npm install
npm run dev               # http://localhost:3000, demo data
npm run typecheck && npm run lint && npm test
npm run build && npm run e2e   # browser tests; set CHROME_PATH or run `npx playwright install chromium`
npm run build:standalone  # dist-standalone/: static demo, no server needed
```

`npm run build` writes a static single-page app to `dist/client`. Serve unknown paths with `_shell.html`.

## Backend switch

| Variable | Values |
|---|---|
| `VITE_API_MODE` | `mock` (default), `live` (ERPNext as it is, see [docs/live-connection.md](docs/live-connection.md)) or `frappe` (needs the methods of docs/frappe-api.md) |
| `FRAPPE_SITE_URL` | Development only. The ERPNext site that `npm run dev` passes API and sign-in requests to |
| `VITE_FRAPPE_BASE_URL` | Site address. Empty when Frappe serves the app itself |
| `VITE_MAP_STYLE_URL` | Any MapLibre style, such as the OpenStreetMap-based `https://tiles.openfreemap.org/styles/dark`, or your own Protomaps server. Empty uses the bundled street map of northern Oman, which needs no map service. It also takes over when the service cannot be reached |

Components only call `src/services/api.ts`. What Frappe has to offer is in [docs/frappe-api.md](docs/frappe-api.md).

## Layout

| Path | Holds |
|---|---|
| `src/domain` | Pure rules: CBM, utilization, status lifecycles, reconciliation, distance. No React, no network |
| `src/services` | `api.ts` (what the UI calls), `transport.ts` (the seam), mock and Frappe transports, DocType types, mappers |
| `src/services/mock` | Seed, in-memory database and server rules of the demo |
| `src/components` | `ui` primitives, `data` (table, chips, capacity bar, states), `shell` |
| `src/features` | One folder per module |
| `src/workers` | Web workers, called through typed wrappers in `src/lib` |

## Planning

- `src/domain/planning.ts` holds every rule of a plan. The board, the mock server and the engine share it, so a figure shown while dragging is the figure that is saved.
- `src/domain/planning-engine.ts` stands in for the real optimizer. It runs in `src/workers/planning.worker.ts` and is reached only through `api.planning.generate()`.
- `src/features/planning/board/session.ts` keeps the open plan: edits show at once, are saved one after the other, and can be undone.
- Distances are straight lines times 1.3 until the backend supplies road distances.
- `scripts/build-map.py` rebuilds the bundled street map and the road network from Overture Maps (OpenStreetMap data, ODbL). Run it again when outlets open in a new region: routes follow roads only between the places known when it ran, and are drawn straight elsewhere.
- `scripts/build-surroundings.mjs` rebuilds the outline of the neighbouring countries from Natural Earth (public domain).

## Reports

- `src/domain/report.ts` holds the rules behind every KPI. The Control Tower, the reports and the mock server share it. On time means closed no later than the limit in Settings.
- `src/features/reports/columns.ts` is the one list of Trip List columns. Screen, Excel and print read it. A new customer column is one more line there. A customer format is a choice and order of columns, saved as a view.
- Charts are drawn with Recharts and loaded only on the KPI pack.

## Conventions

- Dates are wall-clock strings in Asia/Muscat, as Frappe stores them. Use `src/lib/time.ts`, never `new Date(string)`.
- Every visible string goes through `t('English text {0}', value)`, the same model as Frappe's `__()`.
- Use logical classes (`ms-`, `pe-`, `start-`) so the layout mirrors for Arabic.
- Status changes are checked with `src/domain/status.ts`, in the UI and in the mock.
- Saves send the `modified` timestamp. A newer server copy raises `ConflictError`.
- Browser storage holds display preferences only.
