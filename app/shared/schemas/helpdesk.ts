/**
 * Helpdesk / complaint validation (Phase 4, spec §5.8).
 *
 * Requesters (parents, students, teachers) open a ticket with a subject
 * and first message; staff triage changes priority, status, assignee and
 * department. Internal notes are only settable by a caller holding
 * `helpdesk.manage` — the route enforces that, not this schema.
 */
import { z } from 'zod'
import { paginationQuerySchema, uuidSchema } from './common'

export const HELPDESK_KINDS = [
  'complaint',
  'support',
  'request',
  'enquiry',
] as const

export const HELPDESK_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const

export const HELPDESK_STATUSES = [
  'open',
  'in_progress',
  'awaiting_requester',
  'resolved',
  'closed',
] as const

export const helpdeskTicketCreateSchema = z.object({
  kind: z.enum(HELPDESK_KINDS).optional(),
  subject: z.string().trim().min(1).max(255),
  body: z.string().trim().min(1).max(20000),
  requesterStudentId: uuidSchema.nullable().optional(),
  departmentId: uuidSchema.nullable().optional(),
})

export type HelpdeskTicketCreate = z.infer<typeof helpdeskTicketCreateSchema>

export const helpdeskTicketListQuerySchema = paginationQuerySchema.extend({
  status: z.enum(HELPDESK_STATUSES).optional(),
  kind: z.enum(HELPDESK_KINDS).optional(),
  priority: z.enum(HELPDESK_PRIORITIES).optional(),
  assigneeUserId: uuidSchema.optional(),
})

export type HelpdeskTicketListQuery = z.infer<
  typeof helpdeskTicketListQuerySchema
>

export const helpdeskTicketUpdateSchema = z
  .object({
    priority: z.enum(HELPDESK_PRIORITIES).optional(),
    status: z.enum(HELPDESK_STATUSES).optional(),
    assigneeUserId: uuidSchema.nullable().optional(),
    departmentId: uuidSchema.nullable().optional(),
  })
  .refine((obj) => Object.values(obj).some((v) => v !== undefined), {
    message: 'At least one field is required.',
  })

export type HelpdeskTicketUpdate = z.infer<typeof helpdeskTicketUpdateSchema>

export const helpdeskMessageCreateSchema = z.object({
  body: z.string().trim().min(1).max(20000),
  isInternal: z.boolean().optional(),
})

export type HelpdeskMessageCreate = z.infer<
  typeof helpdeskMessageCreateSchema
>
