/**
 * Communication validation schemas (README §21, Phase 10).
 *
 * Announcements support draft/scheduled/published/archived and audience
 * targeting. When an announcement is published, notification rows are
 * created synchronously for every matching user (Queue-based async
 * email is deferred to Phase 12).
 *
 * Messages are internal user-to-user (senderId, recipientId).
 */
import { z } from 'zod'
import {
  booleanParamSchema,
  emailSchema,
  paginationQuerySchema,
  uuidSchema,
} from './common'
import { PUBLICATION_STATUSES } from './assignments'

export const AUDIENCES = [
  'all',
  'staff',
  'teachers',
  'students',
  'parents',
  'admins',
] as const

export const NOTIFICATION_STATUSES = ['unread', 'read'] as const

// ---------------------------------------------------------------------------
// Announcements
// ---------------------------------------------------------------------------
export const ANNOUNCEMENT_TARGET_TYPES = [
  'public',
  'all_parents',
  'class',
  'section',
  'department',
  'staff',
  'user',
] as const

/**
 * One typed target. `targetId` is required for class/section/department/
 * user and rejected for the three audience-wide target types (spec §5.8).
 */
export const announcementTargetSchema = z
  .object({
    targetType: z.enum(ANNOUNCEMENT_TARGET_TYPES),
    targetId: uuidSchema.nullable().optional(),
  })
  .refine(
    (obj) =>
      ['class', 'section', 'department', 'user'].includes(obj.targetType)
        ? Boolean(obj.targetId)
        : !obj.targetId,
    {
      message:
        'targetId is required for class/section/department/user targets and not allowed otherwise.',
      path: ['targetId'],
    },
  )

export const announcementCreateSchema = z
  .object({
    title: z.string().trim().min(1).max(255),
    body: z.string().trim().max(20000).nullable().optional(),
    audience: z.enum(AUDIENCES).optional(),
    classId: uuidSchema.nullable().optional(),
    status: z.enum(PUBLICATION_STATUSES).optional(),
    // Required when status='scheduled'; ignored (stored as null) for
    // other statuses. Future-instant check lives in the service.
    scheduledFor: z.string().datetime().nullable().optional(),
    targets: z.array(announcementTargetSchema).max(50).optional(),
  })
  .refine((obj) => obj.status !== 'scheduled' || Boolean(obj.scheduledFor), {
    message: 'scheduledFor is required when status is "scheduled".',
    path: ['scheduledFor'],
  })
  .refine(
    (obj) => obj.scheduledFor === undefined || obj.status === 'scheduled',
    {
      message: 'scheduledFor can only be set when status is "scheduled".',
      path: ['scheduledFor'],
    },
  )

export const announcementUpdateSchema = z
  .object({
    title: z.string().trim().min(1).max(255).optional(),
    body: z.string().trim().max(20000).nullable().optional(),
    audience: z.enum(AUDIENCES).optional(),
    classId: uuidSchema.nullable().optional(),
    status: z.enum(PUBLICATION_STATUSES).optional(),
    scheduledFor: z.string().datetime().nullable().optional(),
    targets: z.array(announcementTargetSchema).max(50).nullable().optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'At least one field is required',
  })
  .refine((obj) => obj.status !== 'scheduled' || obj.scheduledFor !== undefined, {
    // Switching to 'scheduled' must carry a timestamp in the same
    // request; the service also accepts a timestamp already stored.
    message: 'scheduledFor is required when status is "scheduled".',
    path: ['scheduledFor'],
  })

export const announcementListQuerySchema = paginationQuerySchema.extend({
  status: z.enum(PUBLICATION_STATUSES).optional(),
  audience: z.enum(AUDIENCES).optional(),
})

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------
export const notificationListQuerySchema = paginationQuerySchema.extend({
  status: z.enum(NOTIFICATION_STATUSES).optional(),
})

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------
export const messageCreateSchema = z.object({
  recipientId: uuidSchema.optional(),
  recipientEmail: emailSchema.optional(),
  subject: z.string().trim().max(255).optional(),
  body: z.string().trim().min(1).max(20000),
}).refine(
  (obj) => obj.recipientId || obj.recipientEmail,
  { message: 'Either recipientId or recipientEmail is required' },
)

export const messageListQuerySchema = paginationQuerySchema.extend({
  isRead: booleanParamSchema.optional(),
  direction: z.enum(['inbound', 'outbound']).optional(),
})

// ---------------------------------------------------------------------------
// Contact inbox (Phase 18C staff side — public create schema lives in
// ./public.ts)
// ---------------------------------------------------------------------------
export const CONTACT_MESSAGE_STATUSES = ['new', 'read', 'archived'] as const

export const contactMessageListQuerySchema = paginationQuerySchema.extend({
  status: z.enum(CONTACT_MESSAGE_STATUSES).optional(),
})

// Staff may mark a message read or archive it; 'new' is the initial
// state only and cannot be set back.
export const contactMessageStatusUpdateSchema = z.object({
  status: z.enum(['read', 'archived']),
})

// ---------------------------------------------------------------------------
// Inferred types
// ---------------------------------------------------------------------------
export type AnnouncementCreate = z.infer<typeof announcementCreateSchema>
export type AnnouncementTargetInput = z.infer<typeof announcementTargetSchema>
export type AnnouncementUpdate = z.infer<typeof announcementUpdateSchema>
export type AnnouncementListQuery = z.infer<
  typeof announcementListQuerySchema
>
export type NotificationListQuery = z.infer<
  typeof notificationListQuerySchema
>
export type MessageCreate = z.infer<typeof messageCreateSchema>
export type MessageListQuery = z.infer<typeof messageListQuerySchema>
export type ContactMessageListQuery = z.infer<
  typeof contactMessageListQuerySchema
>
export type ContactMessageStatusUpdate = z.infer<
  typeof contactMessageStatusUpdateSchema
>
