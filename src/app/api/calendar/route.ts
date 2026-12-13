import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getSession } from '@/lib/auth'
import { totalPaid } from '@/lib/utils'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const MAX_DAYS = 100

// Hotels plus every stay touching [from, to) — feeds the booking calendar.
// Cancelled stays are included (flagged) so the calendar can show them.
export async function GET(req: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { searchParams } = new URL(req.url)
  const from = searchParams.get('from') ?? ''
  const to = searchParams.get('to') ?? ''
  const fromDate = new Date(from)
  const toDate = new Date(to)
  const days = (toDate.getTime() - fromDate.getTime()) / 86400000
  if (!DATE_RE.test(from) || !DATE_RE.test(to) || !(days > 0 && days <= MAX_DAYS)) {
    return NextResponse.json({ error: 'Invalid date range' }, { status: 400 })
  }

  // Staff only see their own hotel
  const hotelWhere = {
    active: true,
    ...(session.role === 'STAFF' ? { id: session.hotelId ?? '' } : {}),
  }

  const [hotels, legs] = await Promise.all([
    prisma.hotel.findMany({
      where: hotelWhere,
      select: { id: true, name: true, location: true, totalRooms: true },
      orderBy: { name: 'asc' },
    }),
    prisma.bookingLeg.findMany({
      // gte: a guest checking out on the first day still shows on that day
      where: { hotel: hotelWhere, checkin: { lt: toDate }, checkout: { gte: fromDate } },
      select: {
        id: true, hotelId: true, checkin: true, checkout: true,
        rooms: true, guests: true, childGuests: true, planType: true, roomType: true,
        booking: {
          select: {
            id: true, bookingRef: true, guestName: true, phone: true, status: true,
            cancelled: true, totalCost: true, advance: true, bookedBy: true,
            payments: { select: { amount: true } },
            _count: { select: { legs: true } },
          },
        },
      },
      orderBy: [{ checkin: 'asc' }, { checkout: 'desc' }, { id: 'asc' }],
    }),
  ])

  return NextResponse.json({
    hotels,
    stays: legs.map(({ booking: b, checkin, checkout, ...leg }) => ({
      ...leg,
      checkin: checkin.toISOString().slice(0, 10),
      checkout: checkout.toISOString().slice(0, 10),
      bookingId: b.id,
      bookingRef: b.bookingRef,
      guestName: b.guestName,
      phone: b.phone,
      status: b.cancelled ? 'CANCELLED' : b.status,
      totalCost: b.totalCost,
      paid: totalPaid(b.advance, b.payments),
      bookedBy: b.bookedBy,
      stayCount: b._count.legs,
    })),
  })
}
