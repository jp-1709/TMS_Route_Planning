import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { useSession } from '@/components/shell/app-shell'
import { pairBlock, type Busy } from '@/domain/fleet'
import { carryBlock, type Place, type PlanRules, type RouteIssue, type Truck } from '@/domain/planning'
import { masterQuery } from '@/features/masters/queries'
import { useStore } from '@/lib/store'
import { addDays } from '@/lib/time'
import { api } from '@/services/api'
import { snakeDoc } from '@/services/camel'
import type { DriverModel, OutletModel, PlanJob, TemplateModel, VehicleModel } from '@/services/models'
import { toPlace, toRules, toTruck } from '@/services/plan-mapping'
import type { Driver, Outlet, PlanRuleFields, Vehicle } from '@/services/types'
import { planFleetQuery, planJobsQuery, plansQuery } from '../queries'
import { wizardStore, type WizardState } from './state'

const all = (s: WizardState) => s
const NONE: never[] = []
const FREE: Busy = { vehicles: {}, drivers: {} }
const suggest = (customer: string, date: string) => (customer && date ? `ILS${customer.split('-')[0]}${date.slice(8)}${date.slice(5, 7)}${date.slice(0, 4)}` : '')

export interface FleetChoice {
  vehicle: VehicleModel
  driver: string
  /** Drivers that may take this vehicle, the chosen one included. */
  drivers: DriverModel[]
  chosen: boolean
  block?: string
}

/** Everything the four steps share, worked out from the wizard state and the masters. */
export function useWizard() {
  const state = useStore(wizardStore, all)
  const today = useSession().data?.today
  const templates = useQuery(masterQuery(api.resources.templates))
  const vehicles = useQuery(masterQuery(api.resources.vehicles))
  const drivers = useQuery(masterQuery(api.resources.drivers))
  const outlets = useQuery(masterQuery(api.resources.outlets))
  const customers = useQuery(masterQuery(api.resources.customers))

  const template: TemplateModel | undefined = templates.data?.find((x) => x.name === state.template) ?? templates.data?.[0]
  const customer = template?.customer ?? ''
  const date = state.date || (today ? addDays(today, 1) : '')
  const base = suggest(customer, date)
  const taken = useQuery({ ...plansQuery({ search: base, page: 1, size: 50 }), enabled: !!base }).data?.rows
  let suggestion = base
  for (let n = 2; taken?.some((p) => p.planName === suggestion && p.status !== 'Cancelled'); n++) suggestion = `${base}-${n}`
  const name = state.name ?? suggestion
  const rules = useMemo<PlanRules | undefined>(() => template && { ...toRules(snakeDoc(template) as unknown as PlanRuleFields), ...state.overrides }, [template, state.overrides])

  const fleetInfo = useQuery(planFleetQuery(date, customer))
  const busy = fleetInfo.data?.busy ?? FREE
  const fleet = useMemo<FleetChoice[]>(() => {
    const snake = (d: DriverModel) => snakeDoc(d) as unknown as Driver
    return (vehicles.data ?? NONE).map((vehicle) => {
      const v = snakeDoc(vehicle) as unknown as Vehicle
      const chosen = vehicle.name in state.fleet
      const driver = state.fleet[vehicle.name] ?? vehicle.defaultDriver ?? ''
      const elsewhere = new Set(Object.entries(state.fleet).filter(([id]) => id !== vehicle.name).map(([, d]) => d))
      const options = (drivers.data ?? NONE).filter((d) => d.name === driver || (!elsewhere.has(d.name) && !pairBlock(v, snake(d), date, customer, busy)))
      const mine = drivers.data?.find((d) => d.name === driver)
      const block = pairBlock(v, mine && snake(mine), date, customer, busy) ?? (chosen && elsewhere.has(driver) ? 'Driver is chosen for two vehicles' : undefined)
      return { vehicle, driver, drivers: options, chosen, block }
    }).sort((a, b) => Number(!!a.block) - Number(!!b.block))
  }, [vehicles.data, drivers.data, state.fleet, date, customer, busy])
  const chosen = useMemo(() => fleet.filter((f) => f.chosen), [fleet])
  const trucks = useMemo<Truck[]>(
    () => chosen.map((f) => { const d = drivers.data?.find((x) => x.name === f.driver); return toTruck(snakeDoc(f.vehicle) as unknown as Vehicle, d && (snakeDoc(d) as unknown as Driver), f.block) }),
    [chosen, drivers.data],
  )

  const jobsQuery = useQuery(planJobsQuery(date, customer))
  const jobs: PlanJob[] = jobsQuery.data ?? NONE
  const places = useMemo(() => new Map<string, Place>((outlets.data ?? NONE).map((o: OutletModel) => [o.name, toPlace(snakeDoc(o) as unknown as Outlet)])), [outlets.data])
  const selected = useMemo(() => {
    const wanted = state.jobs && new Set(state.jobs)
    return new Set(jobs.filter((j) => !wanted || wanted.has(j.id)).map((j) => j.id))
  }, [jobs, state.jobs])

  const totals = useMemo(() => {
    const list = jobs.filter((j) => selected.has(j.id))
    const sum = (get: (j: PlanJob) => number) => list.reduce((n, j) => n + get(j), 0)
    const usable = trucks.filter((x) => !x.blocked)
    return {
      jobs: list.length, lines: sum((j) => j.lines), qty: sum((j) => j.qty), cbm: sum((j) => j.cbm), kg: sum((j) => j.kg), outlets: new Set(list.map((j) => j.outlet)).size,
      truckCbm: usable.reduce((n, x) => n + x.cbm, 0), truckKg: usable.reduce((n, x) => n + x.kg, 0),
    }
  }, [jobs, selected, trucks])
  /** Selected jobs that no chosen truck may carry, by reason. */
  const stranded = useMemo(() => {
    const out = new Map<string, { code: RouteIssue['code']; what: string; jobs: number }>()
    if (!trucks.length) return []
    for (const j of jobs) {
      if (!selected.has(j.id)) continue
      const place = places.get(j.outlet)
      const blocks = trucks.map((x) => carryBlock(x, j, place))
      if (blocks.some((b) => !b)) continue
      const b = blocks.find((x) => x!.code === 'temperature') ?? blocks[0]!
      const what = b.code === 'no_coordinates' ? (place?.name ?? j.outlet) : String(b.params[1])
      const key = `${b.code} ${what}`
      const had = out.get(key)
      if (had) had.jobs++
      else out.set(key, { code: b.code, what, jobs: 1 })
    }
    return [...out.values()]
  }, [jobs, selected, trucks, places])

  return {
    state, today, template, templates: templates.data ?? NONE, customer, customerName: customers.data?.find((c) => c.name === customer)?.customerName ?? customer, date, name, suggestion, rules,
    fleet, chosen, trucks, previous: fleetInfo.data?.previous ?? NONE, previousDate: fleetInfo.data?.previousDate ?? null, permitsOf: places, outlets: outlets.data ?? NONE,
    jobs, selected, places, totals, stranded,
    loading: { fleet: vehicles.isPending || drivers.isPending || fleetInfo.isPending, jobs: jobsQuery.isPending || outlets.isPending, setup: templates.isPending || !today },
    error: templates.error ?? vehicles.error ?? drivers.error ?? outlets.error ?? fleetInfo.error ?? jobsQuery.error,
    retry: () => { for (const q of [templates, vehicles, drivers, outlets, fleetInfo, jobsQuery]) if (q.error) void q.refetch() },
  }
}
export type Wizard = ReturnType<typeof useWizard>
