/**
 * Staff leave validation (requirements §6 / §17).
 *
 * Leave is requested by the staff member themselves (teacher or
 * non-teaching staff) and decided by an administrator holding
 * `staff.leave.manage` where the role does not self-approve.
 */
import { z } from 'zod'
import {
  dateStringSchema,
  paginationQuerySchema,
  uuidSchema,
} from './common'

export const staffLeaveTypeSchema = z.enum([
  'annual',
  'sick',
  'maternity',
  'compassionate',
  'unpaid',
  'other',
])
export type StaffLeaveType = z.infer<typeof staffLeaveTypeSchema>

export const staffLeaveStatusSchema = z.enum([
  'pending',
  'approved',
  'rejected',
  'cancelled',
])
export type StaffLeaveStatus = z.infer<typeof staffLeaveStatusSchema>

export const staffLeaveCreateSchema = z
  .object({
    leaveType: staffLeaveTypeSchema.default('annual'),
    startDate: dateStringSchema,
    endDate: dateStringSchema,
    reason: z.string().trim().min(1).max(2000),
    // Admins may file on behalf of a person; ordinary staff omit these and
    // the service resolves their own teacher/staff profile.
    teacherId: uuidSchema.nullable().optional(),
    staffProfileId: uuidSchema.nullable().optional(),
  })
  .refine((v) => v.endDate >= v.startDate, {
    message: 'End date must not be before the start date.',
    path: ['endDate'],
  })
export type StaffLeaveCreate = z.infer<typeof staffLeaveCreateSchema>

export const staffLeaveDecisionSchema = z.object({
  status: z.enum(['approved', 'rejected', 'cancelled']),
  decisionNotes: z.string().trim().max(2000).nullable().optional(),
})
export type StaffLeaveDecision = z.infer<typeof staffLeaveDecisionSchema>

export const staffLeaveListQuerySchema = paginationQuerySchema.extend({
  status: staffLeaveStatusSchema.optional(),
  personType: z.enum(['teacher', 'staff']).optional(),
  from: dateStringSchema.optional(),
  to: dateStringSchema.optional(),
})
export type StaffLeaveListQuery = z.infer<typeof staffLeaveListQuerySchema>

/** Gate-derived hours reconciliation window. */
export const staffHoursQuerySchema = z.object({
  from: dateStringSchema.optional(),
  to: dateStringSchema.optional(),
})
export type StaffHoursQuery = z.infer<typeof staffHoursQuerySchema>
