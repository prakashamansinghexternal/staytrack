'use client'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { addDays, addMonths, daysBetween, formatDate, localToday, packLanes, roomsBookedOn } from '@/lib/calendar'
import { fmtINR, getPlanLabel } from '@/lib/utils'

type Status = 'PAID' | 'PARTIAL' | 'PENDING' | 'CANCELLED'

interface Hotel { id: string; name: string; location: string; totalRooms: number }
interface Stay {
  id: string; hotelId: string; checkin: string; checkout: string
  rooms: number; guests: number; childGuests: number; planType: string; roomType: string | null
  bookingId: string; bookingRef: string; guestName: string; phone: string; status: Status
  totalCost: number; paid: number; bookedBy: string | null; stayCount: number
}
interface CalendarData { month: string; hotels: Hotel[]; stays: Stay[]; loadedAt: Date }

// Same colour families and symbols as the bookings list
const STATUS: Record<Status, { label: string; icon: string; bg: string; color: string }> = {
  PAID: { label: 'Paid', icon: '✓', bg: '#D3EEDD', color: '#17643D' },
  PARTIAL: { label: 'Partial', icon: '½', bg: '#FBEFB5', color: '#85560F' },
  PENDING: { label: 'Pending', icon: '✗', bg: '#FAD7D3', color: '#A52F22' },
  CANCELLED: { label: 'Cancelled', icon: '✕', bg: '#E7E7E7', color: '#5A5A5A' },
}
const STATUS_KEYS = Object.keys(STATUS) as Status[]

const REFRESH_MS = 30_000
const DAY_MIN_WIDTH = 44
const LANE_HEIGHT = 36

interface Props {
  month: string
  onMonthChange: (month: string) => void
  hotelId: string
  onHotelChange: (hotelId: string) => void
  onPickNight: (date: string, hotelId: string) => void
}

export default function BookingCalendar({ month, onMonthChange, hotelId, onHotelChange, onPickNight }: Props) {
  const [data, setData] = useState<CalendarData | null>(null)
  const [error, setError] = useState('')
  const [hidden, setHidden] = useState<Status[]>([])
  const [selected, setSelected] = useState<Stay | null>(null)
  const scroller = useRef<HTMLDivElement>(null)

  const from = `${month}-01`
  const to = `${addMonths(month, 1)}-01`
  const dayCount = daysBetween(from, to)
  const days = useMemo(() => Array.from({ length: dayCount }, (_, i) => addDays(from, i)), [from, dayCount])
  const today = localToday()
  const loaded = data?.month === month

  // Load the month, then keep it current: every 30s and whenever the app is reopened
  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      if (document.hidden) return
      try {
        const res = await fetch(`/api/calendar?from=${from}&to=${to}`, { signal: controller.signal })
        const body = await res.json()
        if (!res.ok) throw new Error(body.error)
        setData({ month, hotels: body.hotels, stays: body.stays, loadedAt: new Date() })
        setError('')
      } catch {
        if (!controller.signal.aborted) setError('Could not load the latest bookings. Retrying shortly.')
      }
    }
    load()
    const timer = setInterval(load, REFRESH_MS)
    document.addEventListener('visibilitychange', load)
    return () => {
      controller.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', load)
    }
  }, [month, from, to])

  // Bring today into view when the month first appears (not on every refresh)
  useEffect(() => {
    const el = scroller.current
    if (!loaded || !el) return
    const now = localToday()
    const index = now.slice(0, 7) === month ? Number(now.slice(8)) - 1 : 0
    el.scrollLeft = Math.max(0, index - 1) * (el.scrollWidth / dayCount)
  }, [loaded, month, dayCount])

  const hotels = data?.hotels ?? []
  // A remembered hotel may have been deactivated since
  const activeHotelId = hotels.some(h => h.id === hotelId) ? hotelId : 'all'
  const visibleHotels = hotels.filter(h => activeHotelId === 'all' || h.id === activeHotelId)
  const stays = loaded ? data.stays.filter(s => activeHotelId === 'all' || s.hotelId === activeHotelId) : []
  const closeDetails = useCallback(() => setSelected(null), [])

  return (
    <div>
      {/* Month + hotel */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <button aria-label="Previous month" onClick={() => onMonthChange(addMonths(month, -1))} style={navBtn}>‹</button>
          <div aria-live="polite" style={{ fontWeight: 700, fontSize: '16px', color: '#1B3A2D', width: '150px', textAlign: 'center', whiteSpace: 'nowrap' }}>
            {formatDate(from, { month: 'long', year: 'numeric' })}
          </div>
          <button aria-label="Next month" onClick={() => onMonthChange(addMonths(month, 1))} style={navBtn}>›</button>
          {month !== today.slice(0, 7) && (
            <button onClick={() => onMonthChange(today.slice(0, 7))} style={{ ...navBtn, width: 'auto', padding: '0 14px', fontSize: '13px' }}>Today</button>
          )}
        </div>
        {hotels.length > 1 && (
          <select
            aria-label="Hotel"
            value={activeHotelId}
            onChange={e => onHotelChange(e.target.value)}
            style={{ flex: '1 1 200px', maxWidth: '324px', height: '40px', padding: '0 10px', border: '1.5px solid #D1DDD4', borderRadius: '10px', fontSize: '14px', background: '#fff', color: '#1B3A2D', fontFamily: 'Inter, sans-serif' }}
          >
            <option value="all">All hotels</option>
            {hotels.map(h => <option key={h.id} value={h.id}>{h.name} — {h.location}</option>)}
          </select>
        )}
      </div>

      {/* Colour key, doubles as a filter */}
      <div role="group" aria-label="Show statuses" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
        {STATUS_KEYS.map(key => {
          const s = STATUS[key]
          const on = !hidden.includes(key)
          return (
            <button
              key={key}
              aria-pressed={on}
              onClick={() => setHidden(h => (on ? [...h, key] : h.filter(k => k !== key)))}
              style={{
                padding: '7px 11px', borderRadius: '20px', fontSize: '12px', fontWeight: 600, cursor: 'pointer',
                fontFamily: 'Inter, sans-serif', border: `1.5px solid ${on ? s.color : '#D1DDD4'}`,
                background: on ? s.bg : '#fff', color: on ? s.color : '#718096',
                textDecoration: on ? 'none' : 'line-through',
              }}
            >
              {s.icon} {s.label} {loaded ? stays.filter(x => x.status === key).length : ''}
            </button>
          )
        })}
      </div>

      {error && (
        <div role="alert" style={{ background: '#FDECEA', color: '#C0392B', borderRadius: '8px', padding: '8px 12px', fontSize: '13px', marginBottom: '12px' }}>{error}</div>
      )}

      {/* Timeline */}
      {!loaded ? (
        <div style={emptyBox}>{error ? 'Bookings unavailable' : 'Loading bookings…'}</div>
      ) : visibleHotels.length === 0 ? (
        <div style={emptyBox}>No hotels found</div>
      ) : (
        <div ref={scroller} style={{ background: '#fff', border: '1px solid #D1DDD4', borderRadius: '14px', overflow: 'auto', maxHeight: '70dvh', boxShadow: '0 2px 12px rgba(27,58,45,0.08)' }}>
          <div style={{ minWidth: `${dayCount * DAY_MIN_WIDTH}px` }}>
            <div style={{ display: 'grid', gridTemplateColumns: `repeat(${dayCount}, 1fr)`, position: 'sticky', top: 0, zIndex: 3, background: '#fff', borderBottom: '1px solid #D1DDD4' }}>
              {days.map(d => (
                <div key={d} aria-current={d === today ? 'date' : undefined} style={{ textAlign: 'center', padding: '6px 0', background: dayBg(d, today) }}>
                  <div style={{ fontSize: '10px', color: '#718096' }}>{formatDate(d, { weekday: 'short' })}</div>
                  <div style={{
                    width: '26px', lineHeight: '26px', margin: '0 auto', borderRadius: '50%', fontSize: '13px', fontWeight: 700,
                    background: d === today ? '#1B3A2D' : 'transparent', color: d === today ? '#fff' : '#1B3A2D',
                  }}>{Number(d.slice(8))}</div>
                </div>
              ))}
            </div>

            {visibleHotels.map(h => (
              <HotelRows
                key={h.id}
                hotel={h}
                days={days}
                from={from}
                to={to}
                today={today}
                stays={stays.filter(s => s.hotelId === h.id)}
                hidden={hidden}
                onSelect={setSelected}
                onPickNight={onPickNight}
              />
            ))}
          </div>
        </div>
      )}

      {loaded && (
        <div style={{ fontSize: '11px', color: '#718096', marginTop: '8px' }}>
          Updated {data.loadedAt.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })} · refreshes every 30 seconds
        </div>
      )}

      {selected && <StayDetails stay={selected} hotel={hotels.find(h => h.id === selected.hotelId)} onClose={closeDetails} />}
    </div>
  )
}

function HotelRows({ hotel, days, from, to, today, stays, hidden, onSelect, onPickNight }: {
  hotel: Hotel; days: string[]; from: string; to: string; today: string
  stays: Stay[]; hidden: Status[]
  onSelect: (s: Stay) => void; onPickNight: (date: string, hotelId: string) => void
}) {
  const shown = stays.filter(s => !hidden.includes(s.status))
  // Cancelled stays get their own rows at the bottom, out of the way of real ones
  const lanes = [
    ...packLanes(shown.filter(s => s.status !== 'CANCELLED')),
    ...packLanes(shown.filter(s => s.status === 'CANCELLED')),
  ]
  const n = days.length
  const columns = `repeat(${n}, 1fr)`

  return (
    <section aria-label={hotel.name} style={{ borderBottom: '1px solid #D1DDD4' }}>
      <div style={{ background: '#EAF0EC' }}>
        <div style={{ position: 'sticky', left: 0, width: 'fit-content', maxWidth: 'calc(100vw - 36px)', padding: '8px 12px 2px', fontSize: '12px', color: '#4A5568' }}>
          <strong style={{ color: '#1B3A2D', fontSize: '13px' }}>{hotel.name}</strong> · {hotel.location} · free rooms each night, of {hotel.totalRooms}
        </div>
        {/* Rooms free each night — always counts every active booking, whatever is filtered */}
        <div style={{ display: 'grid', gridTemplateColumns: columns }}>
          {days.map(d => {
            const free = hotel.totalRooms - roomsBookedOn(d, stays)
            const color = free <= 0 ? '#A52F22' : free <= 2 && free < hotel.totalRooms ? '#85560F' : '#17643D'
            return (
              <button
                key={d}
                onClick={() => onPickNight(d, hotel.id)}
                aria-label={`${formatDate(d, { day: 'numeric', month: 'long' })}: ${free < 0 ? `overbooked by ${-free}` : `${free} free`}. Check rooms`}
                title={free < 0 ? `Overbooked by ${-free}` : `${free} of ${hotel.totalRooms} rooms free`}
                style={{ height: '36px', border: 'none', background: free <= 0 ? '#FAD7D3' : 'transparent', color, fontSize: '13px', fontWeight: 700, cursor: 'pointer', fontFamily: 'Inter, sans-serif' }}
              >
                {free}
              </button>
            )
          })}
        </div>
      </div>

      <div style={{ position: 'relative', height: `${Math.max(1, lanes.length) * LANE_HEIGHT + 6}px` }}>
        <div aria-hidden style={{ position: 'absolute', inset: 0, display: 'grid', gridTemplateColumns: columns }}>
          {days.map(d => <div key={d} style={{ borderRight: '1px solid #EAF0EC', background: dayBg(d, today) }} />)}
        </div>
        {lanes.length === 0 && (
          <div style={{ position: 'sticky', left: 0, width: 'fit-content', padding: '11px 12px', fontSize: '12px', color: '#718096' }}>No bookings to show</div>
        )}
        {lanes.flatMap((lane, row) => lane.map(s => {
          // Bars run from midday to midday, so a check-out and a check-in share a day.
          // Stays continuing past the month run to its edge.
          const startsBefore = s.checkin < from
          const endsAfter = s.checkout >= to
          const start = startsBefore ? 0 : daysBetween(from, s.checkin) + 0.5
          const end = endsAfter ? n : daysBetween(from, s.checkout) + 0.5
          const st = STATUS[s.status]
          const left = startsBefore ? 0 : 6
          const right = endsAfter ? 0 : 6
          const label = `${s.guestName}, ${st.label}, ${formatDate(s.checkin, shortDate)} to ${formatDate(s.checkout, shortDate)}, ${s.rooms} room${s.rooms === 1 ? '' : 's'}`
          return (
            <button
              key={s.id}
              onClick={() => onSelect(s)}
              aria-label={label}
              title={label}
              style={{
                position: 'absolute', top: `${row * LANE_HEIGHT + 5}px`, height: `${LANE_HEIGHT - 4}px`,
                left: `calc(${(start / n) * 100}% + 1px)`, width: `calc(${((end - start) / n) * 100}% - 2px)`,
                background: st.bg, color: st.color, border: 'none',
                borderLeft: startsBefore ? 'none' : `4px solid ${st.color}`,
                borderRadius: `${left}px ${right}px ${right}px ${left}px`,
                padding: '0 4px', textAlign: 'left', cursor: 'pointer', overflow: 'clip',
                fontSize: '12px', fontWeight: 600, fontFamily: 'Inter, sans-serif', whiteSpace: 'nowrap',
              }}
            >
              {/* Sticky keeps the name readable when a long stay is scrolled partly out of view */}
              <span style={{ position: 'sticky', left: '6px', textDecoration: s.status === 'CANCELLED' ? 'line-through' : 'none' }}>
                {st.icon} {s.guestName}{s.rooms > 1 ? ` · ${s.rooms} rooms` : ''}
              </span>
            </button>
          )
        }))}
      </div>
    </section>
  )
}

function StayDetails({ stay: s, hotel, onClose }: { stay: Stay; hotel?: Hotel; onClose: () => void }) {
  const router = useRouter()
  const closeBtn = useRef<HTMLButtonElement>(null)
  const st = STATUS[s.status]
  const nights = daysBetween(s.checkin, s.checkout)
  const due = s.status === 'CANCELLED' ? 0 : Math.max(0, s.totalCost - s.paid)

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    closeBtn.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); opener?.focus() }
  }, [onClose])

  const rows: [string, React.ReactNode][] = [
    ['Phone', <a key="tel" href={`tel:${s.phone}`} style={{ color: '#1B3A2D', textDecoration: 'underline' }}>{s.phone}</a>],
    ['Check-in', formatDate(s.checkin, fullDate)],
    ['Check-out', formatDate(s.checkout, fullDate)],
    ['Stay', `${nights} night${nights === 1 ? '' : 's'} · ${s.rooms} room${s.rooms === 1 ? '' : 's'}${s.roomType ? ` (${s.roomType.toLowerCase()})` : ''}`],
    ['Guests', `${s.guests}${s.childGuests ? ` + ${s.childGuests} child${s.childGuests === 1 ? '' : 'ren'}` : ''}`],
    ['Plan', getPlanLabel(s.planType)],
    [s.stayCount > 1 ? `Total (${s.stayCount} stays)` : 'Total', fmtINR(s.totalCost)],
    ['Paid', fmtINR(s.paid)],
  ]
  if (due > 0) rows.push(['Due', <strong key="due" style={{ color: '#C0392B' }}>{fmtINR(due)}</strong>])
  if (s.bookedBy) rows.push(['Booked by', s.bookedBy])

  return (
    <div className="fade-in" onClick={e => e.target === e.currentTarget && onClose()} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 200, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
      <div role="dialog" aria-modal="true" aria-label={`Booking ${s.bookingRef}`} className="slide-up" style={{ background: '#fff', borderRadius: '20px 20px 0 0', width: '100%', maxWidth: '520px', maxHeight: '90dvh', overflowY: 'auto', padding: '20px 20px calc(20px + env(safe-area-inset-bottom))' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', marginBottom: '14px' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontFamily: 'Syne, sans-serif', fontSize: '18px', fontWeight: 800, color: '#1B3A2D', overflowWrap: 'anywhere' }}>{s.guestName}</div>
            <div style={{ fontSize: '12px', color: '#718096', marginTop: '2px' }}>{s.bookingRef}{hotel ? ` · ${hotel.name}, ${hotel.location}` : ''}</div>
          </div>
          <span style={{ padding: '4px 11px', borderRadius: '20px', fontSize: '12px', fontWeight: 600, background: st.bg, color: st.color, whiteSpace: 'nowrap' }}>{st.icon} {st.label}</span>
        </div>
        <dl style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '9px 16px', fontSize: '14px', marginBottom: '18px' }}>
          {rows.map(([label, value]) => (
            <div key={label} style={{ display: 'contents' }}>
              <dt style={{ color: '#718096' }}>{label}</dt>
              <dd style={{ textAlign: 'right', color: '#1A2E22' }}>{value}</dd>
            </div>
          ))}
        </dl>
        <div style={{ display: 'flex', gap: '10px' }}>
          <button ref={closeBtn} onClick={onClose} style={{ ...sheetBtn, background: '#fff', color: '#1B3A2D', border: '1.5px solid #D1DDD4' }}>Close</button>
          <button onClick={() => router.push(`/bookings?open=${s.bookingId}`)} style={{ ...sheetBtn, flex: 2, background: '#1B3A2D', color: '#fff', border: 'none' }}>Open full booking</button>
        </div>
      </div>
    </div>
  )
}

const shortDate: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }
const fullDate: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }

function dayBg(date: string, today: string): string {
  if (date === today) return '#FDF6E3'
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay()
  return weekday === 0 || weekday === 6 ? '#F4F7F5' : 'transparent'
}

const navBtn: React.CSSProperties = {
  width: '40px', height: '40px', borderRadius: '10px', border: '1.5px solid #D1DDD4', background: '#fff',
  color: '#1B3A2D', fontSize: '20px', fontWeight: 600, cursor: 'pointer', fontFamily: 'Inter, sans-serif',
}
const sheetBtn: React.CSSProperties = {
  flex: 1, padding: '13px', borderRadius: '10px', fontSize: '14px', fontWeight: 600, cursor: 'pointer', fontFamily: 'Inter, sans-serif',
}
const emptyBox: React.CSSProperties = {
  textAlign: 'center', color: '#718096', padding: '60px 20px', fontSize: '14px',
  background: '#fff', border: '1px solid #D1DDD4', borderRadius: '14px',
}
