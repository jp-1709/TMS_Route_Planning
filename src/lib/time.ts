/**
 * The backend works in Asia/Muscat wall-clock strings (`YYYY-MM-DD` and `YYYY-MM-DD HH:mm:ss`), as Frappe does.
 * They are handled as plain wall-clock values here, so the browser's own timezone never shifts a date.
 */
export const TIMEZONE = 'Asia/Muscat'

const pad = (n: number) => String(n).padStart(2, '0')

export function parseWall(s: string): Date {
  const [d = '', t = '00:00:00'] = s.split(' ')
  const [y = 0, m = 1, day = 1] = d.split('-').map(Number)
  const [hh = 0, mm = 0, ss = 0] = t.split(':').map(Number)
  return new Date(Date.UTC(y, m - 1, day, hh, mm, Math.floor(ss)))
}

export const toIsoDate = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
export const toWall = (d: Date) => `${toIsoDate(d)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`

export const addDays = (isoDate: string, days: number) => toIsoDate(new Date(parseWall(isoDate).getTime() + days * 86_400_000))
export const addMinutes = (wall: string, minutes: number) => toWall(new Date(parseWall(wall).getTime() + minutes * 60_000))
export const minutesBetween = (a: string, b: string) => Math.round((parseWall(b).getTime() - parseWall(a).getTime()) / 60_000)

export function isIsoDate(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && toIsoDate(parseWall(s)) === s
}

/** Current date in Oman, whatever the device timezone is. */
export function todayInMuscat(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}
