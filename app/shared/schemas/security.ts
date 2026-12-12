/**
 * Security & safety validation (requirements §5.5 / §6.3 / §6.4 / §19).
 *
 * Shared by the browser forms and Nitro routes so both sides validate
 * identically. File bytes for pick-up photos / incident photos are
 * handled by the multipart routes, not these schemas.
 */
import { z } from 'zod'
import {
  dateStringSchema,
  paginationQuerySchema,
  phoneSchema,
  uuidSchema,
} from './common'

export const gateDirectionSchema = z.enum(['in', 'out'])
export type GateDirection = z.infer<typeof gateDirectionSchema>

export const gateMethodSchema = z.enum(['scan', 'manual'])
export type GateMethod = z.infer<typeof gateMethodSchema>

export const staffGatePersonTypeSchema = z.enum(['teacher', 'staff'])
export type StaffGatePersonType = z.infer<typeof staffGatePersonTypeSchema>

export const pickupAuthorizationStatusSchema = z.enum([
  'pending',
  'approved',
  'rejected',
  'revoked',
])
export type PickupAuthorizationStatus = z.infer<
  typeof pickupAuthorizationStatusSchema
>

export const visitorStatusSchema = z.enum(['on_site', 'departed'])
export type VisitorStatus = z.infer<typeof visitorStatusSchema>

export const incidentSeveritySchema = z.enum([
  'low',
  'medium',
  'high',
  'critical',
])
export type IncidentSeverity = z.infer<typeof incidentSeveritySchema>

export const incidentStatusSchema = z.enum([
  'open',
  'investigating',
  'resolved',
])
export type IncidentStatus = z.infer<typeof incidentStatusSchema>

export const emergencyTypeSchema = z.enum([
  'fire',
  'lockdown',
  'medical',
  'other',
])
export type EmergencyType = z.infer<typeof emergencyTypeSchema>

export const emergencyStatusSchema = z.enum(['active', 'resolved'])
export type EmergencyStatus = z.infer<typeof emergencyStatusSchema>

// ---------------------------------------------------------------------------
// Staff gate attendance
// ---------------------------------------------------------------------------

export const staffGateLogCreateSchema = z
  .object({
    personType: staffGatePersonTypeSchema,
    teacherId: uuidSchema.nullable().optional(),
    staffProfileId: uuidSchema.nullable().optional(),
    direction: gateDirectionSchema,
    method: gateMethodSchema.default('scan'),
    occurredAt: z.string().datetime().optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
  })
  .refine(
    (v) =>
      (v.personType === 'teacher' && !!v.teacherId && !v.staffProfileId) ||
      (v.personType === 'staff' && !!v.staffProfileId && !v.teacherId),
    {
      message:
        'Provide exactly one of teacherId or staffProfileId matching personType.',
      path: ['teacherId'],
    },
  )
export type StaffGateLogCreate = z.infer<typeof staffGateLogCreateSchema>

export const staffGateLogListQuerySchema = paginationQuerySchema.extend({
  date: dateStringSchema.optional(),
  direction: gateDirectionSchema.optional(),
  personType: staffGatePersonTypeSchema.optional(),
})
export type StaffGateLogListQuery = z.infer<typeof staffGateLogListQuerySchema>

// ---------------------------------------------------------------------------
// Student drop-off / pick-up
// ---------------------------------------------------------------------------

export const studentGateLogCreateSchema = z.object({
  studentId: uuidSchema,
  direction: gateDirectionSchema,
  method: gateMethodSchema.default('scan'),
  occurredAt: z.string().datetime().optional(),
  pickupAuthorizationId: uuidSchema.nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
})
export type StudentGateLogCreate = z.infer<typeof studentGateLogCreateSchema>

export const studentGateLogListQuerySchema = paginationQuerySchema.extend({
  date: dateStringSchema.optional(),
  direction: gateDirectionSchema.optional(),
  studentId: uuidSchema.optional(),
})
export type StudentGateLogListQuery = z.infer<
  typeof studentGateLogListQuerySchema
>

// ---------------------------------------------------------------------------
// Authorised pick-up persons
// ---------------------------------------------------------------------------

export const pickupAuthorizationCreateSchema = z.object({
  studentId: uuidSchema,
  name: z.string().trim().min(1).max(150),
  relationship: z.string().trim().min(1).max(80),
  phone: phoneSchema,
  isOneTime: z.coerce.boolean().optional().default(false),
  accessCode: z.string().trim().max(40).nullable().optional(),
  validFrom: z.string().datetime().nullable().optional(),
  validUntil: z.string().datetime().nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  photoObjectKey: z.string().max(500).nullable().optional(),
  idDocumentObjectKey: z.string().max(500).nullable().optional(),
})
export type PickupAuthorizationCreate = z.infer<
  typeof pickupAuthorizationCreateSchema
>

export const pickupAuthorizationUpdateSchema = pickupAuthorizationCreateSchema
  .omit({ studentId: true })
  .partial()
  .refine((v) => Object.keys(v).length > 0, {
    message: 'At least one field must be provided.',
  })
export type PickupAuthorizationUpdate = z.infer<
  typeof pickupAuthorizationUpdateSchema
>

export const pickupAuthorizationReviewSchema = z.object({
  status: z.enum(['approved', 'rejected', 'revoked']),
  notes: z.string().trim().max(1000).nullable().optional(),
})
export type PickupAuthorizationReview = z.infer<
  typeof pickupAuthorizationReviewSchema
>

export const pickupAuthorizationListQuerySchema = paginationQuerySchema.extend({
  status: pickupAuthorizationStatusSchema.optional(),
  studentId: uuidSchema.optional(),
})

/** Guard verifies a pick-up PIN / access code at the gate. */
export const pickupCodeVerifySchema = z.object({
  code: z.string().trim().min(4).max(40),
})
export type PickupCodeVerify = z.infer<typeof pickupCodeVerifySchema>

export const attendanceCrossCheckQuerySchema = z.object({
  date: dateStringSchema.optional(),
})
export type AttendanceCrossCheckQuery = z.infer<
  typeof attendanceCrossCheckQuerySchema
>
export type PickupAuthorizationListQuery = z.infer<
  typeof pickupAuthorizationListQuerySchema
>

// ---------------------------------------------------------------------------
// Visitors
// ---------------------------------------------------------------------------

export const visitorCreateSchema = z.object({
  visitorName: z.string().trim().min(1).max(150),
  phone: phoneSchema,
  organization: z.string().trim().max(150).nullable().optional(),
  purpose: z.string().trim().min(1).max(500),
  hostName: z.string().trim().max(150).nullable().optional(),
  badgeNumber: z.string().trim().max(50).nullable().optional(),
  checkInAt: z.string().datetime().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  photoObjectKey: z.string().max(500).nullable().optional(),
})
export type VisitorCreate = z.infer<typeof visitorCreateSchema>

export const visitorListQuerySchema = paginationQuerySchema.extend({
  status: visitorStatusSchema.optional(),
  date: dateStringSchema.optional(),
})
export type VisitorListQuery = z.infer<typeof visitorListQuerySchema>

// ---------------------------------------------------------------------------
// Incidents
// ---------------------------------------------------------------------------

export const incidentCreateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(5000),
  severity: incidentSeveritySchema.default('medium'),
  occurredAt: z.string().datetime().optional(),
  location: z.string().trim().max(200).nullable().optional(),
  studentId: uuidSchema.nullable().optional(),
  staffProfileId: uuidSchema.nullable().optional(),
  escalated: z.coerce.boolean().optional().default(false),
  notes: z.string().trim().max(1000).nullable().optional(),
  photoObjectKey: z.string().max(500).nullable().optional(),
})
export type IncidentCreate = z.infer<typeof incidentCreateSchema>

export const incidentUpdateSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().min(1).max(5000),
    severity: incidentSeveritySchema,
    status: incidentStatusSchema,
    location: z.string().trim().max(200).nullable(),
    escalated: z.coerce.boolean(),
    resolutionNotes: z.string().trim().max(5000).nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, {
    message: 'At least one field must be provided.',
  })
export type IncidentUpdate = z.infer<typeof incidentUpdateSchema>

export const incidentListQuerySchema = paginationQuerySchema.extend({
  status: incidentStatusSchema.optional(),
  severity: incidentSeveritySchema.optional(),
  date: dateStringSchema.optional(),
})
export type IncidentListQuery = z.infer<typeof incidentListQuerySchema>

// ---------------------------------------------------------------------------
// Emergency alerts + head-counts
// ---------------------------------------------------------------------------

export const emergencyCreateSchema = z.object({
  type: emergencyTypeSchema,
  message: z.string().trim().min(1).max(1000),
})
export type EmergencyCreate = z.infer<typeof emergencyCreateSchema>

export const emergencyHeadcountSchema = z.object({
  classId: uuidSchema,
  expectedCount: z.coerce.number().int().min(0).max(10000),
  presentCount: z.coerce.number().int().min(0).max(10000),
  notes: z.string().trim().max(1000).nullable().optional(),
})
export type EmergencyHeadcountInput = z.infer<typeof emergencyHeadcountSchema>

export const emergencyListQuerySchema = paginationQuerySchema.extend({
  status: emergencyStatusSchema.optional(),
})
export type EmergencyListQuery = z.infer<typeof emergencyListQuerySchema>

// ---------------------------------------------------------------------------
// Visitor pre-registration (requirements §5.5 / §6.3)
// ---------------------------------------------------------------------------

export const visitorPreRegistrationStatusSchema = z.enum([
  'expected',
  'checked_in',
  'cancelled',
  'no_show',
])
export type VisitorPreRegistrationStatus = z.infer<
  typeof visitorPreRegistrationStatusSchema
>

export const visitorPreRegistrationCreateSchema = z.object({
  visitorName: z.string().trim().min(1).max(150),
  phone: phoneSchema,
  organization: z.string().trim().max(150).nullable().optional(),
  purpose: z.string().trim().min(1).max(500),
  hostName: z.string().trim().min(1).max(150),
  expectedAt: z.string().datetime(),
  expectedUntil: z.string().datetime().nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
})
export type VisitorPreRegistrationCreate = z.infer<
  typeof visitorPreRegistrationCreateSchema
>

export const visitorPreRegistrationListQuerySchema =
  paginationQuerySchema.extend({
    status: visitorPreRegistrationStatusSchema.optional(),
    date: dateStringSchema.optional(),
    search: z.string().trim().max(255).optional(),
  })
export type VisitorPreRegistrationListQuery = z.infer<
  typeof visitorPreRegistrationListQuerySchema
>

/** Guard checks a pre-registered visitor in, creating the visitor log. */
export const visitorPreRegistrationCheckInSchema = z.object({
  badgeNumber: z.string().trim().max(50).nullable().optional(),
})
export type VisitorPreRegistrationCheckIn = z.infer<
  typeof visitorPreRegistrationCheckInSchema
>

export const visitorPreRegistrationCancelSchema = z.object({
  reason: z.string().trim().max(1000).nullable().optional(),
})
export type VisitorPreRegistrationCancel = z.infer<
  typeof visitorPreRegistrationCancelSchema
>

// ---------------------------------------------------------------------------
// Pick-up QR credential (requirements §5.5)
// ---------------------------------------------------------------------------

export const pickupQrIssueSchema = z.object({
  /** QR validity window; defaults to the authorisation's own validity. */
  expiresInMinutes: z.coerce.number().int().min(5).max(60 * 24 * 30).optional(),
})
export type PickupQrIssue = z.infer<typeof pickupQrIssueSchema>

/** Scanner accepts either the short PIN or the QR token. */
export const pickupScanSchema = z.object({
  code: z.string().trim().min(4).max(200),
})
export type PickupScan = z.infer<typeof pickupScanSchema>

// ---------------------------------------------------------------------------
// Emergency parent broadcast (requirements §6)
// ---------------------------------------------------------------------------

export const emergencyNotifyParentsSchema = z.object({
  /** Optional override appended to the alert message. */
  message: z.string().trim().max(1000).nullable().optional(),
})
export type EmergencyNotifyParents = z.infer<
  typeof emergencyNotifyParentsSchema
>
