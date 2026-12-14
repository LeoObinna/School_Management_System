# Phase 9 — Pilot Checklist

Use this list for the go/no-go review. Record evidence (screenshot,
exported file, batch/run id) next to each item. No item is "done" on a
verbal confirmation alone.

## A. Environment and access

- [ ] Production bindings confirmed: `DB`, `R2_BUCKET`, `EDGE_KV`,
      `SESSION_SECRET`, notification queue.
- [ ] Migrations applied through `0024_phase9_imports_backups.sql`.
- [ ] Seed completed; `backup.manage` present in the permission catalog.
- [ ] Admin, owner, accountant, teacher, exam officer, security, nurse,
      parent and student accounts can sign in.
- [ ] MFA enforced for admin/owner where required.

## B. Role acceptance matrix

- [ ] Admin: import, backup, CMS publish, student create all succeed.
- [ ] Owner: dashboards and exports succeed; import/backup actions 403.
- [ ] Accountant: payments/payroll succeed; grade entry 403.
- [ ] Teacher: attendance/results succeed; finance 403.
- [ ] Exam officer: result approve/publish succeeds.
- [ ] Nurse/counsellor: consent-gated document access behaves as
      designed.
- [ ] Security: gate/pickup only.
- [ ] Parent/student: own data only; no cross-student reads.
- [ ] Each denied action left an audit-log entry.

## C. Staged import (evidence: batch id + error report file)

- [ ] Happy path: 5-row CSV staged, 5 valid, commit creates 5 students.
- [ ] Error path: missing last name, bad gender, impossible date and
      duplicate admission number each appear on the right line.
- [ ] Error report downloads as CSV and XLSX and matches the screen.
- [ ] Duplicate against an existing admission number is rejected at
      staging.
- [ ] Commit race: pre-create one admission number after staging; commit
      is blocked and the row returns to the error list.
- [ ] Rollback removes exactly the batch's students.
- [ ] Rollback is refused once an imported student has an enrolment.
- [ ] `.xlsx` upload is rejected with the CSV guidance message.

## D. Backup and restore drill (evidence: run id + drill screen)

- [ ] Manual backup completes; object key and size are recorded.
- [ ] Object is unreadable as plain text in storage.
- [ ] Restore drill passes: ciphertext checksum, plaintext checksum and
      per-table row counts all match.
- [ ] Run row shows `verified` with a timestamp after the drill.
- [ ] Tamper drill (in a non-production environment): modifying one byte
      fails the drill 422 and marks the run `failed`; the failure is
      recorded in the run row and the audit log.
- [ ] Daily schedule: a second run on the same UTC day is skipped.

## E. Dashboards and exports

- [ ] Owner dashboard totals reconcile with the source data.
- [ ] `/reports` CSV and XLSX open correctly in Excel/Sheets.
- [ ] A role without `reports.export` is denied the export but keeps the
      JSON view.
- [ ] Finance exports require `finance.export` in addition.

## F. Training and handover

- [ ] Admin and owner attended the Phase 9 training walkthrough.
- [ ] Training notes (`phase-9-training-notes.md`) handed over.
- [ ] Named backup operator and escalation contact recorded.
- [ ] Import rollback authority agreed (who may press Roll back).
- [ ] Sign-off: name, role, date/time (UTC), and open risks listed.
