import {
  bestInsertion, carryBlock, clockText, evaluateRoute, loadOf, optimizeStops, shiftOf,
  type Job, type Layout, type LayoutStop, type PlanContext, type Truck, type Unassigned,
} from './planning'

/** Kilometres that starting one more truck has to save. */
const NEW_TRUCK_KM = 25
const pct = (n: number) => `${(n * 100).toFixed(1)}%`

interface Bin {
  truck: Truck
  stops: LayoutStop[]
  jobs: string[]
}

/**
 * Stand-in for the backend optimizer: filters by permit and cargo, works region by region with the hardest
 * outlets first, puts each outlet on the truck where it costs least, then shortens each route.
 */
export function generatePlan(ctx: PlanContext, trucks: readonly Truck[]): Layout {
  const { rules, jobs, places } = ctx
  const bins: Bin[] = trucks.filter((x) => !x.blocked).map((truck) => ({ truck, stops: [], jobs: [] }))
  const unassigned: Unassigned[] = []
  const leave = (job: Job, code: Unassigned['code'], detail: string) => unassigned.push({ job: job.id, code, detail })

  // ---- Jobs no selected truck may carry ----
  const groups = new Map<string, { jobs: Job[]; trucks: Bin[] }>()
  for (const job of jobs.values()) {
    const place = places.get(job.outlet)
    if (place?.lat == null || place.lng == null) {
      leave(job, 'no_coordinates', 'Outlet has no map coordinates')
      continue
    }
    const able = bins.filter((b) => !carryBlock(b.truck, job, place))
    if (!able.length) {
      const permitted = bins.filter((b) => !place.permit || b.truck.permits.includes(place.permit))
      if (!bins.length) leave(job, 'not_routed', 'No usable vehicle is selected')
      else if (!permitted.length) leave(job, 'permit', `No selected vehicle holds the ${place.permit} permit`)
      else leave(job, 'temperature', `No selected vehicle is certified for ${job.cargo.find((c) => !permitted.some((b) => b.truck.cargo.includes(c))) ?? job.cargo.join(' + ')} cargo`)
      continue
    }
    // Jobs of one outlet that need different trucks are placed separately.
    const key = `${job.outlet} ${able.map((b) => b.truck.id).join()}`
    const g = groups.get(key)
    if (g) g.jobs.push(job)
    else groups.set(key, { jobs: [job], trucks: able })
  }

  // ---- Fewest choices first, then by region, large outlets before small ones ----
  const cbm = (list: readonly Job[]) => list.reduce((n, j) => n + j.cbm, 0)
  const list = [...groups.values()].map((g) => ({ ...g, region: places.get(g.jobs[0]!.outlet)!.region, size: cbm(g.jobs) }))
  const regionSize = new Map<string, number>()
  for (const g of list) regionSize.set(g.region, (regionSize.get(g.region) ?? 0) + g.size)
  list.sort((a, b) => a.trucks.length - b.trucks.length || regionSize.get(b.region)! - regionSize.get(a.region)! || a.region.localeCompare(b.region) || b.size - a.size)

  const add = (bin: Bin, group: readonly Job[]): LayoutStop[] => {
    const outlet = group[0]!.outlet
    const ids = group.map((j) => j.id)
    if (bin.stops.some((s) => s.outlet === outlet)) return bin.stops.map((s) => (s.outlet === outlet ? { ...s, jobs: [...s.jobs, ...ids] } : s))
    const stops = [...bin.stops]
    stops.splice(bestInsertion(ctx, stops, outlet).index, 0, { outlet, jobs: ids })
    return stops
  }
  type Fit = { cost: number; stops: LayoutStop[] } | { full: string } | { late: string }
  const tryFit = (bin: Bin, group: readonly Job[]): Fit => {
    const { truck } = bin
    const load = loadOf([...bin.jobs, ...group.map((j) => j.id)], jobs)
    const volume = load.cbm / truck.cbm
    const weight = load.kg / truck.kg
    const measure = volume >= weight ? 'volume' : 'weight'
    const ratio = Math.max(volume, weight)
    if (ratio > rules.fillRatio) return { full: `Would take ${truck.id} to ${pct(ratio)} ${measure}, the limit is ${pct(rules.fillRatio)}` }
    if (bin.jobs.length + group.length > rules.maxJobsPerTrip) return { full: `${truck.id} already has the most jobs allowed, ${rules.maxJobsPerTrip}` }
    const stops = add(bin, group)
    const before = bin.stops.length ? evaluateRoute(ctx, truck, bin.stops).km : 0
    let route = evaluateRoute(ctx, truck, stops)
    if (route.end > shiftOf(truck, rules).end || route.stops.some((s) => s.late)) route = evaluateRoute(ctx, truck, optimizeStops(ctx, stops))
    if (route.end > shiftOf(truck, rules).end) return { late: `${truck.id} would return at ${clockText(route.end)}, after the shift` }
    if (route.stops.some((s) => s.late)) return { late: `${truck.id} would reach an outlet after it closes` }
    // Best fit: a truck that ends up fuller is a little cheaper, so small trucks are not opened for nothing.
    return { cost: route.km - before + (bin.stops.length ? 0 : NEW_TRUCK_KM) + (1 - ratio) * 8, stops: route.stops.map(({ outlet, jobs: ids }) => ({ outlet, jobs: ids })) }
  }
  const place = (able: Bin[], group: readonly Job[]): Unassigned['detail'] | true => {
    let best: { bin: Bin; cost: number; stops: LayoutStop[] } | null = null
    let late = ''
    let full = ''
    for (const bin of able) {
      const fit = tryFit(bin, group)
      if ('cost' in fit) {
        if (!best || fit.cost < best.cost) best = { bin, ...fit }
      } else if ('late' in fit) late ||= fit.late
      else full ||= fit.full
    }
    if (!best) return late ? `~${late}` : full
    best.bin.stops = best.stops
    best.bin.jobs = [...best.bin.jobs, ...group.map((j) => j.id)]
    return true
  }
  for (const g of list) {
    if (place(g.trucks, g.jobs) === true) continue
    // The outlet does not fit as a whole: place its orders one by one. Small ones first, so that as many as possible go out.
    for (const job of [...g.jobs].sort((a, b) => a.cbm - b.cbm)) {
      const reason = place(g.trucks, [job])
      if (reason !== true) leave(job, reason.startsWith('~') ? 'time_window' : 'capacity', reason.replace(/^~/, ''))
    }
  }

  return {
    trips: bins.filter((b) => b.stops.length).map((b) => {
      const shorter = optimizeStops(ctx, b.stops)
      // A shorter route may reach a stop too late. Then the checked order stays.
      return { vehicle: b.truck.id, stops: evaluateRoute(ctx, b.truck, shorter).stops.some((s) => s.late) ? b.stops : shorter }
    }),
    unassigned,
  }
}
