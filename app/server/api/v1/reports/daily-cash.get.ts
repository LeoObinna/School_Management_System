/**
 * GET /api/v1/reports/daily-cash?date=YYYY-MM-DD
 *
 * The owner's daily cash report: who recorded, confirmed and voided what
 * on one school day (Lagos time). Owner and admin only (`payments.approve`),
 * since it is the check on the bursar.
 */
import { defineEventHandler, getQuery } from 'h3'
import { z } from 'zod'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { dailyCashReport, todayInLagos } from '~/server/services/cash-report'

const querySchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2027-01-15.')
    .optional(),
})

export default defineEventHandler(async (event) => {
  requirePermission(event, 'payments.approve')
  const { date } = parseQueryData(querySchema, getQuery(event))
  return dailyCashReport(date ?? todayInLagos())
})
