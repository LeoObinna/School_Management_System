/**
 * Admission offer and acceptance service (Phase 2).
 *
 * Issuing an offer atomically:
 *   - resolves/creates the `admitted` student (so the acceptance invoice
 *     keeps a real student foreign key),
 *   - synchronises guardians into `parents` / `student_parents`,
 *   - creates the acceptance invoice when a fee is supplied,
 *   - writes the offer row, the lifecycle event and the outbox event.
 *
 * No portal login is created here; accounts are provisioned at enrolment.
 */
import { and, eq, sql } from 'drizzle-orm'
import {
  academicSessions,
  admissionApplications,
  admissionOffers,
  documents,
  invoiceItems,
  studentInvoices,
  studentLifecycleEvents,
  students,
} from '../../database/schema'
import {
  isUniqueViolation,
  smsConflict,
  smsFieldError,
  smsNotFound,
} from '../utils/http-errors'
import { buildDomainEvent } from '../utils/events'
import { offerIsLapsed } from '../utils/enrolment-policy'
import {
  runBatch,
  type D1BatchItem,
  type SmsDb,
} from '../utils/pagination'
import { allocateAdmissionNumber, resolveCampusId } from './student-identifiers'
import { allocateDocumentNumber } from './finance'
import { buildGuardianSync } from './admission-guardians'
import type { AdmissionOfferInput } from '../../shared/schemas'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

export interface OffersActor {
  userId: string
}

const OFFER_HANDLERS = ['notifications.enrolment'] as const

type ApplicationRow = typeof admissionApplications.$inferSelect
type OfferRow = typeof admissionOffers.$inferSelect

async function applicationOrThrow(
  client: SmsDb,
  applicationId: string,
): Promise<ApplicationRow> {
  const [row] = await client
    .select()
    .from(admissionApplications)
    .where(eq(admissionApplications.id, applicationId))
    .limit(1)
  if (!row) throw smsNotFound('Application not found.')
  return row
}

export async function getOffer(
  client: SmsDb,
  applicationId: string,
): Promise<OfferRow | null> {
  const [row] = await client
    .select()
    .from(admissionOffers)
    .where(eq(admissionOffers.applicationId, applicationId))
    .limit(1)
  return row ?? null
}

/** Marks a lapsed offer expired. Called before reads and responses. */
export async function expireOfferIfDue(applicationId: string): Promise<void> {
  const client = await db()
  const offer = await getOffer(client, applicationId)
  if (!offer || !offerIsLapsed(offer.status, offer.expiresAt)) return
  const now = new Date().toISOString()
  await runBatch(client, [
    client
      .update(admissionOffers)
      .set({ status: 'expired', updatedAt: now })
      .where(eq(admissionOffers.id, offer.id)),
    client
      .update(admissionApplications)
      .set({
        workflowVersion: sql`${admissionApplications.workflowVersion} + 1`,
        updatedAt: now,
      })
      .where(eq(admissionApplications.id, applicationId)),
  ])
}

/**
 * Issues (or re-issues) the single offer for an application. Re-issuing
 * after expiry resets the row to `issued` with a new expiry; a declined
 * offer closes the application and cannot be re-issued.
 */
export async function issueOffer(
  applicationId: string,
  input: AdmissionOfferInput,
  actor: OffersActor,
): Promise<void> {
  const client = await db()
  const app = await applicationOrThrow(client, applicationId)

  if (app.status !== 'accepted' && app.status !== 'waitlisted') {
    throw smsConflict(
      'An offer can only be issued for an accepted or waitlisted application.',
    )
  }
  if (new Date(input.expiresAt).getTime() <= Date.now()) {
    throw smsFieldError('expiresAt', 'The offer expiry must be in the future.')
  }

  const sessionId = input.sessionId ?? app.sessionId
  if (input.acceptanceFeeKobo > 0) {
    if (!sessionId) {
      throw smsFieldError(
        'sessionId',
        'A session is required to raise the acceptance invoice.',
      )
    }
    const [session] = await client
      .select({ id: academicSessions.id })
      .from(academicSessions)
      .where(eq(academicSessions.id, sessionId))
      .limit(1)
    if (!session) throw smsFieldError('sessionId', 'Session not found.')
  }

  if (input.offerDocumentId) {
    const [doc] = await client
      .select({ id: documents.id })
      .from(documents)
      .where(eq(documents.id, input.offerDocumentId))
      .limit(1)
    if (!doc) throw smsFieldError('offerDocumentId', 'Document not found.')
  }

  const existingOffer = await getOffer(client, applicationId)
  if (existingOffer?.status === 'accepted') {
    throw smsConflict('This offer has already been accepted.')
  }

  const campusId = await resolveCampusId(client, app.campusId)
  const now = new Date().toISOString()
  const offerId = existingOffer?.id ?? crypto.randomUUID()

  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const statements: D1BatchItem[] = []
      let studentId = app.admittedStudentId ?? existingOffer?.studentId ?? null

      if (!studentId) {
        const allocated = await allocateAdmissionNumber(client, campusId)
        studentId = crypto.randomUUID()
        statements.push(
          client.insert(students).values({
            id: studentId,
            campusId,
            admissionNumber: allocated.number,
            firstName: app.firstName,
            lastName: app.lastName,
            otherNames: app.otherNames,
            gender: app.gender,
            dateOfBirth: app.dateOfBirth,
            nationality: app.nationality,
            address: app.address,
            status: 'admitted',
            admittedAt: now,
          }),
        )
        statements.push(
          client.insert(studentLifecycleEvents).values({
            studentId,
            fromStatus: 'applicant',
            toStatus: 'admitted',
            reason: 'admission_offer',
            effectiveDate: now.slice(0, 10),
            requestedById: actor.userId,
            notes: `Offer issued for application ${app.applicationNumber}.`,
          }),
        )
      }

      const guardians = await buildGuardianSync(
        client,
        app,
        studentId,
        campusId,
      )
      statements.push(...guardians.statements)

      let acceptanceInvoiceId = existingOffer?.acceptanceInvoiceId ?? null
      if (input.acceptanceFeeKobo > 0) {
        if (!acceptanceInvoiceId) {
          acceptanceInvoiceId = crypto.randomUUID()
          const invoiceNumber = await allocateDocumentNumber(client, 'INV')
          statements.push(
            client.insert(studentInvoices).values({
              id: acceptanceInvoiceId,
              invoiceNumber,
              studentId,
              sessionId: sessionId!,
              issueDate: now.slice(0, 10),
              dueDate: input.expiresAt.slice(0, 10),
              subtotal: input.acceptanceFeeKobo,
              discount: 0,
              tax: 0,
              total: input.acceptanceFeeKobo,
              amountPaid: 0,
              balance: input.acceptanceFeeKobo,
              status: 'draft',
              notes: `Acceptance fee for application ${app.applicationNumber}.`,
              createdById: actor.userId,
            }),
          )
          statements.push(
            client.insert(invoiceItems).values({
              invoiceId: acceptanceInvoiceId,
              description: 'Acceptance fee',
              quantity: 1,
              unitAmount: input.acceptanceFeeKobo,
              lineTotal: input.acceptanceFeeKobo,
            }),
          )
        } else {
          // A re-issue may revise the fee while the invoice is still a draft.
          const [invoice] = await client
            .select({
              status: studentInvoices.status,
              amountPaid: studentInvoices.amountPaid,
            })
            .from(studentInvoices)
            .where(eq(studentInvoices.id, acceptanceInvoiceId))
            .limit(1)
          if (invoice && invoice.status === 'draft' && invoice.amountPaid === 0) {
            statements.push(
              client
                .update(studentInvoices)
                .set({
                  subtotal: input.acceptanceFeeKobo,
                  total: input.acceptanceFeeKobo,
                  balance: input.acceptanceFeeKobo,
                  dueDate: input.expiresAt.slice(0, 10),
                })
                .where(eq(studentInvoices.id, acceptanceInvoiceId)),
            )
            statements.push(
              client
                .update(invoiceItems)
                .set({
                  unitAmount: input.acceptanceFeeKobo,
                  lineTotal: input.acceptanceFeeKobo,
                })
                .where(eq(invoiceItems.invoiceId, acceptanceInvoiceId)),
            )
          }
        }
      }

      statements.push(
        client
          .insert(admissionOffers)
          .values({
            id: offerId,
            applicationId,
            studentId,
            status: 'issued',
            offerDocumentId: input.offerDocumentId ?? null,
            acceptanceInvoiceId,
            acceptanceFeeKobo: input.acceptanceFeeKobo,
            offeredAt: now,
            expiresAt: input.expiresAt,
            respondedAt: null,
            notes: input.notes ?? null,
            issuedById: actor.userId,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: admissionOffers.applicationId,
            set: {
              studentId,
              status: 'issued',
              offerDocumentId: input.offerDocumentId ?? null,
              acceptanceInvoiceId,
              acceptanceFeeKobo: input.acceptanceFeeKobo,
              offeredAt: now,
              expiresAt: input.expiresAt,
              respondedAt: null,
              respondedById: null,
              notes: input.notes ?? null,
              issuedById: actor.userId,
              updatedAt: now,
            },
          }),
      )

      statements.push(
        client
          .update(admissionApplications)
          .set({
            campusId,
            status: app.status,
            admittedStudentId: studentId,
            offerIssuedAt: now,
            decidedById: app.decidedById ?? actor.userId,
            decidedAt: app.decidedAt ?? now,
            workflowVersion: sql`${admissionApplications.workflowVersion} + 1`,
            updatedAt: now,
          })
          .where(eq(admissionApplications.id, applicationId)),
      )

      const event = buildDomainEvent(
        client,
        {
          eventType: 'admission.offer.issued',
          aggregateType: 'admission_application',
          aggregateId: applicationId,
          campusId,
          payload: {
            applicationNumber: app.applicationNumber,
            offerId,
            studentId,
            expiresAt: input.expiresAt,
          },
        },
        OFFER_HANDLERS,
      )
      statements.push(...event.statements)

      await runBatch(client, statements)
      return
    } catch (error) {
      if (isUniqueViolation(error) && attempt < 4) continue
      throw error
    }
  }
  throw smsConflict('Could not allocate a unique student or invoice number.')
}

/**
 * Records the applicant's answer. Repeating the same answer is
 * idempotent; opposite answers conflict.
 */
export async function respondToOffer(
  applicationId: string,
  decision: 'accept' | 'decline',
  notes: string | undefined,
  actor: OffersActor,
): Promise<void> {
  const client = await db()
  const app = await applicationOrThrow(client, applicationId)
  const offer = await getOffer(client, applicationId)
  if (!offer) throw smsNotFound('No offer has been issued for this application.')

  await expireOfferIfDue(applicationId)
  const current = await getOffer(client, applicationId)
  if (!current) throw smsNotFound('No offer has been issued for this application.')
  if (current.status === 'expired') {
    throw smsConflict('This offer has expired and must be re-issued.')
  }

  const now = new Date().toISOString()
  const mergedNotes = notes ?? current.notes ?? null

  if (decision === 'accept') {
    if (current.status === 'accepted') return
    if (current.status !== 'issued') {
      throw smsConflict('Only an issued offer can be accepted.')
    }
    const statements: D1BatchItem[] = [
      client
        .update(admissionOffers)
        .set({
          status: 'accepted',
          respondedAt: now,
          respondedById: actor.userId,
          notes: mergedNotes,
          updatedAt: now,
        })
        .where(eq(admissionOffers.id, current.id)),
      client
        .update(admissionApplications)
        .set({
          offerRespondedAt: now,
          workflowVersion: sql`${admissionApplications.workflowVersion} + 1`,
          updatedAt: now,
        })
        .where(eq(admissionApplications.id, applicationId)),
    ]
    if (current.acceptanceInvoiceId) {
      statements.push(
        client
          .update(studentInvoices)
          .set({ status: 'issued' })
          .where(
            and(
              eq(studentInvoices.id, current.acceptanceInvoiceId),
              eq(studentInvoices.status, 'draft'),
            ),
          ),
      )
    }
    const event = buildDomainEvent(
      client,
      {
        eventType: 'admission.offer.accepted',
        aggregateType: 'admission_application',
        aggregateId: applicationId,
        campusId: app.campusId,
        payload: {
          applicationNumber: app.applicationNumber,
          offerId: current.id,
          studentId: current.studentId,
        },
      },
      OFFER_HANDLERS,
    )
    statements.push(...event.statements)
    await runBatch(client, statements)
    return
  }

  if (current.status === 'declined') return
  if (current.status !== 'issued') {
    throw smsConflict('Only an issued offer can be declined.')
  }
  const statements: D1BatchItem[] = [
    client
      .update(admissionOffers)
      .set({
        status: 'declined',
        respondedAt: now,
        respondedById: actor.userId,
        notes: mergedNotes,
        updatedAt: now,
      })
      .where(eq(admissionOffers.id, current.id)),
    client
      .update(admissionApplications)
      .set({
        status: 'withdrawn',
        decisionNotes: notes ?? app.decisionNotes,
        offerRespondedAt: now,
        workflowVersion: sql`${admissionApplications.workflowVersion} + 1`,
        updatedAt: now,
      })
      .where(eq(admissionApplications.id, applicationId)),
  ]
  // A declined offer ends the admitted-but-not-enrolled lifecycle.
  if (current.studentId) {
    statements.push(
      client
        .update(students)
        .set({ status: 'withdrawn', updatedAt: now })
        .where(
          and(
            eq(students.id, current.studentId),
            eq(students.status, 'admitted'),
          ),
        ),
      client.insert(studentLifecycleEvents).values({
        studentId: current.studentId,
        fromStatus: 'admitted',
        toStatus: 'withdrawn',
        reason: 'offer_declined',
        effectiveDate: now.slice(0, 10),
        requestedById: actor.userId,
        notes: `Offer declined for application ${app.applicationNumber}.`,
      }),
    )
  }
  await runBatch(client, statements)
}
