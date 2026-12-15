/**
 * Year-end promotion / repetition / exit validation (Student lifecycle).
 *
 * A promotion run moves a cohort from one academic session to the next.
 * The target class may be explicit or derived from the class sequence;
 * a repeat keeps the current class; graduate/transfer reuse the existing
 * student-exit workflow so account deactivation stays consistent.
 */
import { z } from 'zod'
import { dateStringSchema, uuidSchema } from './common'

export const promotionOutcomeSchema = z.enum([
  'promote',
  'repeat',
  'graduate',
  'transfer',
  'skip',
])
export type PromotionOutcome = z.infer<typeof promotionOutcomeSchema>

export const promotionStudentSchema = z.object({
  studentId: uuidSchema,
  outcome: promotionOutcomeSchema,
  /** Optional target class; promote defaults to the next class by sequence. */
  toClassId: uuidSchema.nullable().optional(),
  /** Optional target section; defaults to the same section name in the target class. */
  toSectionId: uuidSchema.nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
})
export type PromotionStudent = z.infer<typeof promotionStudentSchema>

export const promotionRunSchema = z
  .object({
    fromSessionId: uuidSchema,
    toSessionId: uuidSchema,
    effectiveDate: dateStringSchema,
    students: z.array(promotionStudentSchema).min(1).max(500),
  })
  .refine((v) => v.fromSessionId !== v.toSessionId, {
    message: 'The target session must differ from the current session.',
    path: ['toSessionId'],
  })
  .refine(
    (v) => new Set(v.students.map((s) => s.studentId)).size === v.students.length,
    {
      message: 'A student may appear only once in a promotion run.',
      path: ['students'],
    },
  )
  .refine(
    (v) =>
      v.students.every(
        (s) =>
          s.outcome !== 'skip' ||
          (!s.toClassId && !s.toSectionId),
      ),
    {
      message: 'A skipped student cannot have a target class or section.',
      path: ['students'],
    },
  )
export type PromotionRun = z.infer<typeof promotionRunSchema>

export const promotionCandidatesQuerySchema = z.object({
  sessionId: uuidSchema,
})
export type PromotionCandidatesQuery = z.infer<
  typeof promotionCandidatesQuerySchema
>
