/**
 * Refund service with finance maker-checker (Phase 5, §5.4 / §19.5).
 *
 * A refund request is recorded first and, above the dual-approval
 * threshold, decided through the Phase 1 shared approval service. Only
 * the approval finaliser moves money: the payment, invoice, instalment
 * plan and ledger journal for a refund are written in one D1 batch.
 */
import { and, desc, eq, inArray, sql, type SQL } from 'drizzle-orm'
import {
  paymentRefunds,
  payments,
  studentInvoices,
  students,
} from '../../database/schema'
import {
  smsConflict,
  smsFieldError,
  smsForbidden,
  smsNotFound,
} from '../utils/http-errors'
import {
  reconcileInvoiceInstalments,
  invoicePaymentStatus,
} from './finance'
import { createApprovalRequest } from './approvals'
import { journalStatements } from './ledger'
import { refundJournal } from '../../shared/utils/ledger-policy'
import { runBatch, type D1BatchItem, type SmsDb } from '../utils/pagination'
import { toJsonModel } from '../utils/serialize'
import type {
  PaymentRefundRequest,
  RefundStatus,
} from '../../shared/types'
import type { RefundCreate, RefundListQuery } from '../../shared/schemas'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

/** Refunds above this require a second person (mirrors invoice policy). */
export const REFUND_APPROVAL_THRESHOLD_KOBO = 5_000_000

/**
 * Pure threshold rule used by the route/service: at or below the
 * threshold the maker's `payments.refund` permission is enough; above
 * it the owner must decide through the shared approval service.
 */
export function refundRequiresApproval(amountKobo: number): boolean {
  return amountKobo > REFUND_APPROVAL_THRESHOLD_KOBO
}

export interface RefundActor {
  userId: string
  canRefund: boolean
  canApprove: boolean
}

/** Remaining amount a payment can still refund (kobo). */
export async function refundableAmountKobo(
  client: SmsDb,
  paymentId: string,
  paymentAmountKobo: number,
): Promise<number> {
  const [row] = await client
    .select({
      refunded: sql<number>`cast(coalesce(sum(${paymentRefunds.amountKobo}), 0) as integer)`,
    })
    .from(paymentRefunds)
    .where(
      and(
        eq(paymentRefunds.paymentId, paymentId),
        eq(paymentRefunds.status, 'processed'),
      ),
    )
  return Math.max(0, paymentAmountKobo - Number(row?.refunded ?? 0))
}

async function loadRefund(
  client: SmsDb,
  refundId: string,
): Promise<typeof paymentRefunds.$inferSelect> {
  const [row] = await client
    .select()
    .from(paymentRefunds)
    .where(eq(paymentRefunds.id, refundId))
    .limit(1)
  if (!row) throw smsNotFound('Refund request not found.')
  return row
}

async function withPaymentLabels(
  client: SmsDb,
  rows: (typeof paymentRefunds.$inferSelect)[],
): Promise<PaymentRefundRequest[]> {
  if (rows.length === 0) return []
  const paymentIds = [...new Set(rows.map((row) => row.paymentId))]
  const labels = await client
    .select({
      paymentId: payments.id,
      paymentReference: payments.paymentReference,
      studentName: sql<string>`${students.firstName} || ' ' || ${students.lastName}`,
    })
    .from(payments)
    .innerJoin(students, eq(payments.studentId, students.id))
    .where(inArray(payments.id, paymentIds))
  const byPayment = new Map(labels.map((label) => [label.paymentId, label]))
  return rows.map((row) => ({
    ...toJsonModel<PaymentRefundRequest>(row),
    paymentReference: byPayment.get(row.paymentId)?.paymentReference ?? '',
    studentName: byPayment.get(row.paymentId)?.studentName ?? '',
  })) as PaymentRefundRequest[]
}

export async function listRefunds(
  query: RefundListQuery,
): Promise<{ data: PaymentRefundRequest[]; total: number }> {
  const client = await db()
  const where: SQL[] = []
  if (query.status) where.push(eq(paymentRefunds.status, query.status))
  if (query.paymentId) {
    where.push(eq(paymentRefunds.paymentId, query.paymentId))
  }
  const filter = where.length ? and(...where) : undefined
  const [countRow] = await client
    .select({ n: sql<number>`cast(count(*) as integer)` })
    .from(paymentRefunds)
    .where(filter)
  const rows = await client
    .select()
    .from(paymentRefunds)
    .where(filter)
    .orderBy(desc(paymentRefunds.requestedAt))
    .limit(500)
  const offset = (query.page - 1) * query.perPage
  const page = rows.slice(offset, offset + query.perPage)
  return {
    data: await withPaymentLabels(client, page),
    total: Number(countRow?.n ?? 0),
  }
}

export async function getRefund(
  refundId: string,
): Promise<PaymentRefundRequest> {
  const client = await db()
  const row = await loadRefund(client, refundId)
  const [withLabels] = await withPaymentLabels(client, [row])
  return withLabels!
}

/**
 * Records a refund request. Above the threshold it is queued for a
 * second person through the shared approval service (role `owner`);
 * at or below the threshold a holder of `payments.refund` applies it
 * immediately.
 */
export async function requestRefund(
  paymentId: string,
  input: RefundCreate,
  actor: RefundActor,
): Promise<{ requiresApproval: boolean; refund: PaymentRefundRequest }> {
  if (!actor.canRefund) throw smsForbidden()
  const client = await db()
  const [payment] = await client
    .select()
    .from(payments)
    .where(eq(payments.id, paymentId))
    .limit(1)
  if (!payment) throw smsNotFound('Payment not found.')
  if (payment.status === 'refunded') {
    throw smsConflict('Payment is already fully refunded.')
  }
  if (payment.status !== 'verified') {
    throw smsConflict(
      `Only verified payments can be refunded (current: ${payment.status}).`,
    )
  }

  const refundable = await refundableAmountKobo(
    client,
    paymentId,
    payment.amount,
  )
  if (refundable <= 0) {
    throw smsConflict('This payment has nothing left to refund.')
  }
  const amountKobo = input.amountKobo ?? refundable
  if (amountKobo > refundable) {
    throw smsFieldError(
      'amountKobo',
      'The refund exceeds the amount still refundable on this payment.',
    )
  }

  const [pending] = await client
    .select({ id: paymentRefunds.id })
    .from(paymentRefunds)
    .where(
      and(
        eq(paymentRefunds.paymentId, paymentId),
        eq(paymentRefunds.status, 'pending'),
      ),
    )
    .limit(1)
  if (pending) {
    throw smsConflict(
      'A refund request is already pending for this payment.',
    )
  }

  const now = new Date().toISOString()
  const refundId = crypto.randomUUID()
  const row = {
    id: refundId,
    paymentId,
    invoiceId: payment.invoiceId,
    amountKobo,
    reason: input.reason,
    status: 'pending' as RefundStatus,
    approvalRequestId: null as string | null,
    requestedById: actor.userId,
    requestedAt: now,
    decidedById: null,
    decidedAt: null,
    processedAt: null,
    decisionNotes: null,
    createdAt: now,
    updatedAt: now,
  }

  // Above the threshold the second person decides. Below it the maker's
  // own permission is enough, and the refund is applied immediately.
  const requiresApproval = refundRequiresApproval(amountKobo)
  if (requiresApproval) {
    const approval = await createApprovalRequest(
      {
        resourceType: 'payment_refund',
        resourceId: refundId,
        requestKind: 'payment_refund',
        payload: { refundId, paymentId, amountKobo },
        approverRoleSlugs: ['owner'],
      },
      actor.userId,
    )
    row.approvalRequestId = approval.id
  }
  await client.insert(paymentRefunds).values(row)

  if (requiresApproval) {
    return { requiresApproval: true, refund: await getRefund(refundId) }
  }

  const processed = await applyRefund(refundId, actor.userId, null)
  return { requiresApproval: false, refund: processed }
}

/**
 * Applies a refund: payment, invoice, refund row and ledger journal in
 * one batch. Idempotent — a previously processed refund is returned
 * unchanged instead of moving money twice.
 */
export async function applyRefund(
  refundId: string,
  decidedById: string | null,
  decisionNotes: string | null,
): Promise<PaymentRefundRequest> {
  const client = await db()
  const refund = await loadRefund(client, refundId)
  if (refund.status === 'processed') {
    return getRefund(refundId)
  }
  if (refund.status !== 'pending' && refund.status !== 'approved') {
    throw smsConflict(
      `Only pending or approved refunds can be processed (current: ${refund.status}).`,
    )
  }

  const [payment] = await client
    .select()
    .from(payments)
    .where(eq(payments.id, refund.paymentId))
    .limit(1)
  if (!payment) throw smsNotFound('Payment not found.')
  if (payment.status === 'refunded') {
    throw smsConflict('Payment is already fully refunded.')
  }
  if (payment.status !== 'verified') {
    throw smsConflict(
      `Only verified payments can be refunded (current: ${payment.status}).`,
    )
  }
  const refundable = await refundableAmountKobo(
    client,
    refund.paymentId,
    payment.amount,
  )
  if (refund.amountKobo > refundable) {
    throw smsConflict(
      'The refund no longer fits the remaining refundable amount.',
    )
  }

  const [invoice] = await client
    .select()
    .from(studentInvoices)
    .where(eq(studentInvoices.id, refund.invoiceId))
    .limit(1)
  if (!invoice) throw smsNotFound('Invoice not found.')

  const amountPaidKobo = invoice.amountPaid - refund.amountKobo
  const newBalanceKobo = invoice.total - amountPaidKobo
  const nextInvoiceStatus =
    invoice.status === 'void'
      ? 'void'
      : invoicePaymentStatus(newBalanceKobo, amountPaidKobo)
  const fullyRefunded = refund.amountKobo >= payment.amount
  const now = new Date().toISOString()

  const { statements } = journalStatements(client, {
    idempotencyKey: `refund:${refundId}`,
    sourceType: 'refund',
    sourceId: refundId,
    memo: `Refund ${refund.paymentId}`,
    postedById: decidedById,
    postedAt: now,
    lines: refundJournal(
      refund.amountKobo,
      payment.method,
      `Refund for ${payment.paymentReference}`,
    ),
  })

  const batch: D1BatchItem[] = [
    client
      .update(paymentRefunds)
      .set({
        status: 'processed',
        decidedById,
        decidedAt: now,
        processedAt: now,
        decisionNotes,
        updatedAt: now,
      })
      .where(eq(paymentRefunds.id, refundId)),
    client
      .update(payments)
      .set({
        status: fullyRefunded ? 'refunded' : payment.status,
        refundedAt: fullyRefunded ? now : payment.refundedAt,
        updatedAt: now,
      })
      .where(eq(payments.id, payment.id)),
    client
      .update(studentInvoices)
      .set({
        amountPaid: Math.max(0, amountPaidKobo),
        balance: Math.max(0, newBalanceKobo),
        status: nextInvoiceStatus,
        updatedAt: now,
      })
      .where(eq(studentInvoices.id, invoice.id)),
    ...statements,
  ]
  await runBatch(client, batch)
  await reconcileInvoiceInstalments(client, invoice.id)
  return getRefund(refundId)
}

/** Approval rejection: nothing moves, the request is closed. */
export async function rejectRefund(
  refundId: string,
  decidedById: string,
  reason: string | null,
): Promise<PaymentRefundRequest> {
  const client = await db()
  const refund = await loadRefund(client, refundId)
  if (refund.status !== 'pending') {
    throw smsConflict(
      `Only pending refunds can be rejected (current: ${refund.status}).`,
    )
  }
  const now = new Date().toISOString()
  await client
    .update(paymentRefunds)
    .set({
      status: 'rejected',
      decidedById,
      decidedAt: now,
      decisionNotes: reason,
      updatedAt: now,
    })
    .where(eq(paymentRefunds.id, refundId))
  return getRefund(refundId)
}
