/**
 * Gate device registry and offline sync validation (Phase 6).
 *
 * Registration returns a device token exactly once. The sync envelope is
 * intentionally lenient per event: an offline queue is untrusted input,
 * so a malformed or unsafe event must be recorded as `rejected` or
 * `conflict` per row instead of failing the whole batch. The service
 * policy decides each outcome.
 */
import { z } from 'zod'
import { paginationQuerySchema } from './common'

export const gateDeviceStatusSchema = z.enum(['active', 'revoked'])
export type GateDeviceStatus = z.infer<typeof gateDeviceStatusSchema>

export const gateDeviceCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  location: z.string().trim().max(160).nullable().optional(),
  serialNumber: z.string().trim().max(120).nullable().optional(),
})
export type GateDeviceCreate = z.infer<typeof gateDeviceCreateSchema>

export const gateDeviceUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  location: z.string().trim().max(160).nullable().optional(),
  serialNumber: z.string().trim().max(120).nullable().optional(),
  status: gateDeviceStatusSchema.optional(),
})
export type GateDeviceUpdate = z.infer<typeof gateDeviceUpdateSchema>

export const gateDeviceListQuerySchema = paginationQuerySchema.extend({
  status: gateDeviceStatusSchema.optional(),
})
export type GateDeviceListQuery = z.infer<typeof gateDeviceListQuerySchema>

/**
 * One queued movement. Fields are strings because the device may send an
 * unknown event type, a bad timestamp or a mismatched person reference;
 * {@link evaluateOfflineEvent} classifies those as rejected.
 */
export const gateSyncEventSchema = z.object({
  clientEventId: z.string().trim().min(1).max(200),
  eventType: z.string().trim().min(1).max(40),
  direction: z.string().trim().min(1).max(20),
  method: z.string().trim().max(20).nullable().optional(),
  occurredAt: z.string().trim().min(1).max(40),
  studentId: z.string().trim().max(64).nullable().optional(),
  personType: z.string().trim().max(20).nullable().optional(),
  teacherId: z.string().trim().max(64).nullable().optional(),
  staffProfileId: z.string().trim().max(64).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
})
export type GateSyncEventInput = z.infer<typeof gateSyncEventSchema>

export const gateSyncBatchSchema = z.object({
  events: z.array(gateSyncEventSchema).min(1).max(100),
})
export type GateSyncBatch = z.infer<typeof gateSyncBatchSchema>

export const gateSyncEventListQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['accepted', 'conflict', 'rejected', 'duplicate']).optional(),
})
export type GateSyncEventListQuery = z.infer<
  typeof gateSyncEventListQuerySchema
>
