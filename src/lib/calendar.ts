// Calendar dates are plain 'YYYY-MM-DD' strings, so they never shift with the timezone.

const pad = (n: number) => String(n).padStart(2, '0')

/** The date as seen on the user's clock. (toISOString() would give the UTC date, a day early in India.) */
export function toLocalDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function localToday(): string {
  return toLocalDate(new Date())
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000)
}

/** `month` is 'YYYY-MM'. */
export function addMonths(month: string, count: number): string {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + count, 1)).toISOString().slice(0, 7)
}

export function formatDate(date: string, options: Intl.DateTimeFormatOptions): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', { ...options, timeZone: 'UTC' })
}

interface Span { checkin: string; checkout: string }

/**
 * Packs stays into as few rows as possible without overlaps. A stay may start on the
 * day another ends. Expects `stays` sorted by check-in.
 */
export function packLanes<T extends Span>(stays: T[]): T[][] {
  const lanes: T[][] = []
  for (const stay of stays) {
    const lane = lanes.find(l => l[l.length - 1].checkout <= stay.checkin)
    if (lane) lane.push(stay)
    else lanes.push([stay])
  }
  return lanes
}

/** Rooms occupied on the night starting at `date` (check-out day is free again). */
export function roomsBookedOn(date: string, stays: (Span & { rooms: number; status: string })[]): number {
  return stays.reduce(
    (sum, s) => (s.status !== 'CANCELLED' && s.checkin <= date && s.checkout > date ? sum + s.rooms : sum),
    0
  )
}
