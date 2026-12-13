'use client'
import { useState } from 'react'
import dynamic from 'next/dynamic'
import RoomAvailability from '@/components/RoomAvailability'
import { localToday } from '@/lib/calendar'

// Browser only: this page is prerendered at build time, when "today" is the deploy date
const BookingCalendar = dynamic(() => import('@/components/BookingCalendar'), { ssr: false })

type View = 'calendar' | 'rooms'

const VIEWS: { key: View; label: string }[] = [
  { key: 'calendar', label: 'Calendar' },
  { key: 'rooms', label: 'Room availability' },
]

// The calendar gets more than the page column on large screens so the whole month fits
const WIDE = 'min(100vw - 32px, 1400px)'
const wideStyle: React.CSSProperties = { width: WIDE, position: 'relative', left: '50%', marginLeft: `calc(${WIDE} / -2)` }

export default function AvailabilityPage() {
  const [view, setView] = useState<View>('calendar')
  // Kept here so the calendar stays on the same month and hotel after visiting the other view
  const [month, setMonth] = useState(() => localToday().slice(0, 7))
  const [hotelId, setHotelId] = useState('all')
  const [picked, setPicked] = useState<{ date: string; hotelId: string } | null>(null)

  return (
    <div style={view === 'calendar' ? wideStyle : undefined}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px', marginBottom: '16px' }}>
        <div>
          <h1 style={{ fontFamily: 'Syne, sans-serif', fontSize: '22px', color: '#1B3A2D', fontWeight: 800 }}>Rooms</h1>
          <div style={{ fontSize: '12px', color: '#718096' }}>
            {view === 'calendar' ? 'Tap a booking, or a number to check that night' : 'Select dates and hotel to see available rooms'}
          </div>
        </div>
        <div role="group" aria-label="View" style={{ display: 'flex', background: '#EAF0EC', borderRadius: '10px', padding: '4px' }}>
          {VIEWS.map(v => (
            <button
              key={v.key}
              aria-pressed={view === v.key}
              onClick={() => { setView(v.key); setPicked(null) }}
              style={{
                padding: '9px 14px', borderRadius: '8px', border: 'none', cursor: 'pointer',
                fontSize: '13px', fontWeight: 600, fontFamily: 'Inter, sans-serif',
                background: view === v.key ? '#1B3A2D' : 'transparent',
                color: view === v.key ? '#fff' : '#4A5568',
              }}
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>

      {view === 'calendar' ? (
        <BookingCalendar
          month={month}
          onMonthChange={setMonth}
          hotelId={hotelId}
          onHotelChange={setHotelId}
          onPickNight={(date, hotel) => { setPicked({ date, hotelId: hotel }); setView('rooms') }}
        />
      ) : (
        <RoomAvailability key={picked ? `${picked.hotelId}-${picked.date}` : 'manual'} initial={picked} />
      )}
    </div>
  )
}
