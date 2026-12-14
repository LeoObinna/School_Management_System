/**
 * HR contract validation (requirements §6 / §17 / Phase 6).
 *
 * HR drafts, edits and submits a contract; a separate holder of
 * `staff.contracts.approve` decides it. Only a draft/rejected contract
 * is editable, which the service enforces on top of these shapes.
 */
import { z } from 'zod'
import {
  dateStringSchema,
  paginationQuerySchema,
  uuidSchema,
} from './common'

export const staffContractTypeSchema = z.enum([
  'permanent',
  'fixed_term',
  'part_time',
  'probation',
  'internship',
  'volunteer',
])
export type StaffContractType = z.infer<typeof staffContractTypeSchema>

export const staffContractStatusSchema = z.enum([
  'draft',
  'pending_approval',
  'active',
  'rejected',
  'terminated',
  'expired',
])
export type StaffContractStatus = z.infer<typeof staffContractStatusSchema>

const contractNumberSchema = z.string().trim().min(1).max(60)
const jobTitleSchema = z.string().trim().min(1).max(160)

export const staffContractCreateSchema = z
  .object({
    personType: z.enum(['teacher', 'staff']),
    teacherId: uuidSchema.nullable().optional(),
    staffProfileId: uuidSchema.nullable().optional(),
    contractNumber: contractNumberSchema,
    contractType: staffContractTypeSchema.default('permanent'),
    jobTitle: jobTitleSchema,
    department: z.string().trim().max(120).nullable().optional(),
    startDate: dateStringSchema,
    endDate: dateStringSchema.nullable().optional(),
    salaryAmount: z.number().int().min(0).default(0),
    currency: z.string().trim().length(3).default('NGN'),
    terms: z.string().trim().max(8000).nullable().optional(),
    signedAt: dateStringSchema.nullable().optional(),
  })
  .refine(
    (v) =>
      (v.personType === 'teacher' && !!v.teacherId && !v.staffProfileId) ||
      (v.personType === 'staff' && !!v.staffProfileId && !v.teacherId),
    {
      message: 'Specify exactly one teacher or staff member for the contract.',
      path: ['teacherId'],
    },
  )
  .refine((v) => !v.endDate || v.endDate >= v.startDate, {
    message: 'End date must not be before the start date.',
    path: ['endDate'],
  })
export type StaffContractCreate = z.infer<typeof staffContractCreateSchema>

export const staffContractUpdateSchema = z
  .object({
    contractNumber: contractNumberSchema.optional(),
    contractType: staffContractTypeSchema.optional(),
    jobTitle: jobTitleSchema.optional(),
    department: z.string().trim().max(120).nullable().optional(),
    startDate: dateStringSchema.optional(),
    endDate: dateStringSchema.nullable().optional(),
    salaryAmount: z.number().int().min(0).optional(),
    currency: z.string().trim().length(3).optional(),
    terms: z.string().trim().max(8000).nullable().optional(),
    signedAt: dateStringSchema.nullable().optional(),
  })
  .refine((v) => !v.startDate || !v.endDate || v.endDate >= v.startDate, {
    message: 'End date must not be before the start date.',
    path: ['endDate'],
  })
export type StaffContractUpdate = z.infer<typeof staffContractUpdateSchema>

export const staffContractDecisionSchema = z
  .object({
    decision: z.enum(['approved', 'rejected']),
    reason: z.string().trim().max(2000).nullable().optional(),
    signedAt: dateStringSchema.nullable().optional(),
  })
  .refine((v) => v.decision !== 'rejected' || !!v.reason?.trim(), {
    message: 'A rejection reason is required.',
    path: ['reason'],
  })
export type StaffContractDecision = z.infer<typeof staffContractDecisionSchema>

export const staffContractTerminateSchema = z.object({
  terminatedAt: dateStringSchema.optional(),
  reason: z.string().trim().min(1).max(2000),
})
export type StaffContractTerminate = z.infer<
  typeof staffContractTerminateSchema
>

export const staffContractListQuerySchema = paginationQuerySchema.extend({
  status: staffContractStatusSchema.optional(),
  personType: z.enum(['teacher', 'staff']).optional(),
  personId: uuidSchema.optional(),
  search: z.string().trim().max(120).optional(),
})
export type StaffContractListQuery = z.infer<
  typeof staffContractListQuerySchema
>
