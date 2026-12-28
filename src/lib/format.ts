import { parseWall } from './time'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const pad = (n: number) => String(n).padStart(2, '0')
const numbers = new Map<string, Intl.NumberFormat>()

function format(n: number, min: number, max: number) {
  const key = `${min}-${max}`
  let f = numbers.get(key)
  if (!f) numbers.set(key, (f = new Intl.NumberFormat('en-GB', { minimumFractionDigits: min, maximumFractionDigits: max })))
  return f.format(n)
}

export const EMPTY = '–'
export const fmtInt = (n: number) => format(n, 0, 0)
export const fmtCbm = (n: number | null) => (n === null ? EMPTY : format(n, 3, 3))
export const fmtKg = (n: number | null) => (n === null ? EMPTY : format(n, 1, 1))
export const fmtCm = (n: number | null) => (n === null ? EMPTY : format(n, 0, 1))
export const fmtPct = (ratio: number) => (Number.isFinite(ratio) ? `${format(ratio * 100, 0, 1)}%` : EMPTY)

/** `23 Dec 2026` */
export function fmtDate(iso: string) {
  const d = parseWall(iso)
  return `${pad(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
}
export function fmtDateTime(wall: string) {
  const d = parseWall(wall)
  return `${fmtDate(wall)}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
}
