import assert from 'node:assert/strict'
import test from 'node:test'
import { summarizeMonthlyOrders } from './dashboard'

test('uses the API reporting period across a year boundary, including a quiet current month', () => {
  const summary = summarizeMonthlyOrders([
    { month: '2025-06', count: 1 },
    { month: '2025-07', count: 4 },
    { month: '2025-08', count: 2 },
    { month: '2025-09', count: 3 },
    { month: '2025-10', count: 0 },
    { month: '2025-11', count: 2 },
    { month: '2025-12', count: 12 },
    { month: '2026-01', count: 0 },
  ])

  assert.deepEqual(summary, {
    period: 'Jun 2025 – Jan 2026',
    thisMonth: 0,
    lastMonth: 12,
    total: 24,
  })
})

test('counts the current month in the period total even when last month had no orders', () => {
  const summary = summarizeMonthlyOrders([
    { month: '2026-01', count: 0 },
    { month: '2026-02', count: 7 },
  ])

  assert.equal(summary?.thisMonth, 7)
  assert.equal(summary?.lastMonth, 0)
  assert.equal(summary?.total, 7)
})

test('missing monthly data cannot be reported as zero orders', () => {
  assert.equal(summarizeMonthlyOrders([]), null)
})
