import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getSession } from '@/lib/auth'

export async function GET(req: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (session.role === 'STAFF') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const { searchParams } = new URL(req.url)

  const fromParam = searchParams.get('from')
  const toParam = searchParams.get('to')
  const hotelId = searchParams.get('hotelId') || undefined

  let fromDate: Date
  let toDate: Date

  if (fromParam && toParam) {
    fromDate = new Date(fromParam)
    fromDate.setHours(0, 0, 0, 0)
    toDate = new Date(toParam)
    toDate.setHours(23, 59, 59, 999)
  } else {
    // default: 3 months
    toDate = new Date()
    toDate.setHours(23, 59, 59, 999)
    fromDate = new Date()
    fromDate.setMonth(fromDate.getMonth() - 2)
    fromDate.setDate(1)
    fromDate.setHours(0, 0, 0, 0)
  }

  const [stays, expenses, hotels] = await Promise.all([
    // Guests staying in the period — the same rule as the booking calendar. One row per
    // hotel stay, so a stay crossing two periods is counted in full in both.
    prisma.bookingLeg.findMany({
      where: { hotelId, checkin: { lte: toDate }, checkout: { gte: fromDate } },
      include: {
        hotel: { select: { id: true, location: true, name: true } },
        booking: {
          include: {
            createdBy: { select: { name: true } },
            payments: { select: { amount: true } },
            _count: { select: { legs: true } },
          },
        },
      },
      orderBy: [{ checkin: 'asc' }, { bookingId: 'asc' }, { order: 'asc' }],
    }),
    prisma.expense.findMany({
      where: { date: { gte: fromDate, lte: toDate }, hotelId },
      include: {
        hotel: { select: { id: true, name: true, location: true } },
        booking: { select: { bookingRef: true } },
      },
      orderBy: { date: 'asc' },
    }),
    prisma.hotel.findMany({
      // Deactivated hotels stay out of the summary
      where: hotelId ? { id: hotelId } : { active: true },
      select: { id: true, name: true, location: true },
      orderBy: { name: 'asc' },
    }),
  ])

  const paidOf = (b: { advance: number; payments: { amount: number }[] }) =>
    b.advance + b.payments.reduce((s, p) => s + p.amount, 0)

  // Payments belong to the whole booking, which may span several hotels; each stay gets
  // its share in proportion to its cost.
  const collectedFor = (l: (typeof stays)[number]) => {
    const share = l.booking.totalCost > 0 ? l.totalCost / l.booking.totalCost : 1 / l.booking._count.legs
    return paidOf(l.booking) * share
  }
  const sum = <T,>(rows: T[], value: (row: T) => number) => rows.reduce((s, r) => s + value(r), 0)

  // Monthly buckets between fromDate and toDate
  const monthMap: Record<string, { revenue: number; bookings: number; collected: number; expenses: number }> = {}
  const cursor = new Date(fromDate.getFullYear(), fromDate.getMonth(), 1)
  const endMonth = new Date(toDate.getFullYear(), toDate.getMonth(), 1)
  while (cursor <= endMonth) {
    const key = cursor.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' })
    monthMap[key] = { revenue: 0, bookings: 0, collected: 0, expenses: 0 }
    cursor.setMonth(cursor.getMonth() + 1)
  }

  const activeStays = stays.filter(l => !l.booking.cancelled)
  const cancelledStays = stays.filter(l => l.booking.cancelled)

  activeStays.forEach(l => {
    // A stay that began before the period goes in the first month shown
    const start = l.checkin < fromDate ? fromDate : l.checkin
    const key = start.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' })
    if (monthMap[key]) {
      monthMap[key].revenue += l.totalCost
      monthMap[key].bookings += 1
      monthMap[key].collected += collectedFor(l)
    }
  })

  expenses.forEach(e => {
    const key = new Date(e.date).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' })
    if (monthMap[key]) monthMap[key].expenses += e.amount
  })

  const locationMap: Record<string, number> = {}
  activeStays.forEach(l => {
    const loc = l.hotel.location
    locationMap[loc] = (locationMap[loc] ?? 0) + l.totalCost
  })

  const partnerMap: Record<string, number> = {}
  activeStays.forEach(l => {
    const name = l.booking.createdBy.name
    partnerMap[name] = (partnerMap[name] ?? 0) + 1
  })

  // Income includes money collected on cancelled stays; refunds are recorded as expenses,
  // so net stays right. Expenses count on the day they were spent.
  const totalCollected = sum(stays, collectedFor)
  const totalExpenses = sum(expenses, e => e.amount)
  const refunds = expenses.filter(e => e.category === 'Refund')

  // Per-hotel breakdown
  const hotelSummary = hotels.map(h => {
    const atHotel = (l: { hotelId: string }) => l.hotelId === h.id
    const income = sum(stays.filter(atHotel), collectedFor)
    const exp = sum(expenses.filter(atHotel), e => e.amount)
    return {
      hotelId: h.id,
      name: h.name,
      location: h.location,
      bookings: activeStays.filter(atHotel).length,
      revenue: sum(activeStays.filter(atHotel), l => l.totalCost),
      income,
      expenses: exp,
      net: income - exp,
      cancelledCount: cancelledStays.filter(atHotel).length,
      refundTotal: sum(refunds.filter(atHotel), e => e.amount),
    }
  })

  return NextResponse.json({
    months: Object.entries(monthMap).map(([label, data]) => ({ label, ...data })),
    locations: Object.entries(locationMap).map(([name, revenue]) => ({ name, revenue })),
    partners: Object.entries(partnerMap).map(([name, count]) => ({ name, count })),
    totals: {
      revenue: sum(activeStays, l => l.totalCost),
      bookings: activeStays.length,
      collected: totalCollected,
      outstanding: sum(activeStays, l => Math.max(0, l.totalCost - collectedFor(l))),
      expenses: totalExpenses,
      net: totalCollected - totalExpenses,
      cancelledBookings: cancelledStays.length,
      refunds: sum(refunds, e => e.amount),
    },
    hotelSummary,
    rawBookings: stays.map(({ booking: b, ...l }) => ({
      bookingRef: b.bookingRef,
      bookedOn: b.createdAt,
      guestName: b.guestName,
      phone: b.phone,
      legNo: l.order + 1,
      totalLegs: b._count.legs,
      location: l.hotel.location,
      hotel: l.hotel.name,
      legTotalCost: l.totalCost,
      bookingTotalCost: b.totalCost,
      advance: b.advance,
      paid: paidOf(b),
      pending: b.cancelled ? 0 : Math.max(0, b.totalCost - paidOf(b)),
      status: b.cancelled ? 'CANCELLED' : b.status,
      checkin: l.checkin,
      checkout: l.checkout,
      rooms: l.rooms,
      guests: l.guests,
      childGuests: l.childGuests,
      createdBy: b.bookedBy ?? b.createdBy.name,
      planType: l.planType,
    })),
    rawExpenses: expenses.map(e => ({
      date: e.date,
      hotel: e.hotel.name,
      location: e.hotel.location,
      category: e.category,
      description: e.description ?? '',
      amount: e.amount,
      spentBy: e.spentBy,
      paymentMode: e.paymentMode,
      bookingRef: e.booking?.bookingRef ?? '',
    })),
  })
}
