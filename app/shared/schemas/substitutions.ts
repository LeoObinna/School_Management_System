/**
 * Staff substitution validation (Student safety & operations).
 */
import { z } from 'zod'
import {
  dateStringSchema,
  paginationQuerySchema,
  uuidSchema,
} from './common'

export const substitutionStatusSchema = z.enum([
  'planned',
  'confirmed',
  'completed',
  'cancelled',
])
export type SubstitutionStatus = z.infer<typeof substitutionStatusSchema>

export const substitutionCreateSchema = z
  .object({
    personType: z.enum(['teacher', 'staff']),
    teacherId: uuidSchema.nullable().optional(),
    staffProfileId: uuidSchema.nullable().optional(),
    substituteTeacherId: uuidSchema,
    date: dateStringSchema,
    classId: uuidSchema.nullable().optional(),
    reason: z.string().trim().max(500).nullable().optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
  })
  .refine(
    (v) =>
      (v.personType === 'teacher' && !!v.teacherId && !v.staffProfileId) ||
      (v.personType === 'staff' && !!v.staffProfileId && !v.teacherId),
    {
      message: 'Specify exactly one absent teacher or staff member.',
      path: ['teacherId'],
    },
  )
  .refine(
    (v) => v.personType !== 'teacher' || v.teacherId !== v.substituteTeacherId,
    {
      message: 'A teacher cannot substitute for themselves.',
      path: ['substituteTeacherId'],
    },
  )
export type SubstitutionCreate = z.infer<typeof substitutionCreateSchema>

export const substitutionUpdateSchema = z.object({
  status: substitutionStatusSchema.optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
})
export type SubstitutionUpdate = z.infer<typeof substitutionUpdateSchema>

export const substitutionListQuerySchema = paginationQuerySchema.extend({
  date: dateStringSchema.optional(),
  status: substitutionStatusSchema.optional(),
  substituteTeacherId: uuidSchema.optional(),
})
export type SubstitutionListQuery = z.infer<
  typeof substitutionListQuerySchema
>
