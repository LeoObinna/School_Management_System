/**
 * Drizzle schema barrel.
 *
 * Domain files follow the dependency-aware migration order in
 * README §40:
 *   core -> academics -> people -> enrollment -> attendance ->
 *   assignments -> exams -> finance -> admissions -> communication
 *   -> events (audit_logs lives in core).
 *
 * Import `schema` for Drizzle's relational client, or named tables.
 */
export * from './enums'
export * from './campus'
export * from './core'
export * from './approvals'
export * from './domain-events'
export * from './academics'
export * from './setup'
export * from './people'
export * from './enrollment'
export * from './attendance'
export * from './assignments'
export * from './lesson-notes'
export * from './exams'
export * from './finance'
export * from './finance-ops'
export * from './admissions'
export * from './student-lifecycle'
export * from './communication'
export * from './notifications'
export * from './helpdesk'
export * from './events'
export * from './cms'
export * from './documents'
export * from './inventory'
export * from './security'
export * from './hr'
export * from './substitutions'
export * from './gate-devices'
export * from './imports'
export * from './backups'

import * as campus from './campus'
import * as core from './core'
import * as approvals from './approvals'
import * as domainEvents from './domain-events'
import * as academics from './academics'
import * as setup from './setup'
import * as people from './people'
import * as enrollment from './enrollment'
import * as attendance from './attendance'
import * as assignments from './assignments'
import * as lessonNotes from './lesson-notes'
import * as exams from './exams'
import * as finance from './finance'
import * as financeOps from './finance-ops'
import * as admissions from './admissions'
import * as studentLifecycle from './student-lifecycle'
import * as communication from './communication'
import * as notifications from './notifications'
import * as helpdesk from './helpdesk'
import * as events from './events'
import * as cms from './cms'
import * as documents from './documents'
import * as inventory from './inventory'
import * as security from './security'
import * as hr from './hr'
import * as substitutions from './substitutions'
import * as gateDevices from './gate-devices'
import * as imports from './imports'
import * as backups from './backups'

export const schema = {
  ...campus,
  ...core,
  ...approvals,
  ...domainEvents,
  ...academics,
  ...setup,
  ...people,
  ...enrollment,
  ...attendance,
  ...assignments,
  ...lessonNotes,
  ...exams,
  ...finance,
  ...financeOps,
  ...admissions,
  ...studentLifecycle,
  ...communication,
  ...notifications,
  ...helpdesk,
  ...events,
  ...cms,
  ...documents,
  ...inventory,
  ...security,
  ...hr,
  ...substitutions,
  ...gateDevices,
  ...imports,
  ...backups,
}

export type Schema = typeof schema
