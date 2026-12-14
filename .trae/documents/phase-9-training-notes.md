# Phase 9 — Training Notes (Admin & Owner)

Audience: school administrators and the proprietor/owner account.
Scope: dashboards and exports, staged CSV import, encrypted backups and
the restore drill, plus the role/workflow expectations the pilot signs
off on.

---

## 1. Dashboards and exports

- `/dashboard` is role-aware: tiles appear only when the account holds
  the matching permission.
- `/reports` covers overview counts, attendance and enrollment reports.
  `/reports/owner` is the owner oversight view (enrolment, finance,
  academic performance, staff).
- Every tabular report supports `?format=csv` and `?format=xlsx`
  (workbook). The base `reports.view` permission opens the JSON view;
  exporting additionally requires `reports.export` (finance exports also
  require `finance.export`).
- Exports never include data the role cannot already read. If a column
  matters but is missing, fix the permission policy — do not widen the
  export endpoint.

## 2. Staged CSV import (`/manage/imports`)

**Rule: nothing is written until you press Commit.**

1. Prepare the spreadsheet with these headers:
   `admission_number, first_name, last_name, other_names, gender,
   date_of_birth, status`.
   - Required: admission number, first name, last name.
   - `gender`: `male`, `female`, `other` (optional).
   - `date_of_birth`: `YYYY-MM-DD`, not in the future (optional).
   - `status`: one of `applicant`, `admitted`, `enrolled`, `active`,
     `graduated`, `transferred`, `withdrawn`, `archived`; defaults to
     `applicant`.
2. In Excel/Sheets choose **Save as → CSV UTF-8**. The importer reads
   CSV only; an `.xlsx` upload is rejected on purpose.
3. Upload the file. The review screen shows every row with its errors.
   Limits: 500 rows and 1 MB per batch.
4. Fix the errors in the file and re-upload, or commit the valid rows.
   Rows with errors are never written.
5. **Download the error report** (CSV/XLSX) and keep it with the pilot
   evidence.
6. Commit. Admission numbers are re-checked at commit; if one was taken
   after validation the commit is blocked and those rows return to the
   error list.
7. **Roll back** if the batch should not stand. Rollback deletes only
   the students that batch created. It refuses when any of them already
   has an enrolment — placement history is never rewritten, so remove or
   reassign the enrolment first (this is intentional).

Common rejections and their meaning:

| Message | Fix |
| --- | --- |
| `Missing required column "…"` | Rename the header exactly as listed. |
| `Unknown column "…"` | Remove extra columns; only the listed headers are accepted. |
| `Duplicate admission_number in this file (first seen on line N)` | Keep one row per admission number. |
| `Admission number already exists.` | Use the existing student record; do not import a duplicate. |
| `Line N has M columns…` | A stray comma/quote; check the row in a text editor. |
| `Unterminated quoted field…` | A quote is opened but never closed. |

## 3. Backups (`/manage/backups`)

- A backup is a JSON snapshot of the manifest tables (identity/RBAC,
  school setup, rosters, placements, finance, CMS pages and audit logs),
  checksummed, AES-GCM encrypted with a key derived from
  `SESSION_SECRET`, then stored in R2 under `backups/YYYY/MM/DD/`.
- The daily cron runs one backup per UTC day; the 5-minute schedule
  self-gates so it does not run 288 times. "Run backup now" is manual.
- **Restore drill** reads the object back, decrypts it, verifies both
  checksums and compares per-table row counts. The screen shows the
  evidence; the run is marked `verified`, or `failed` with the reason.
- Run a drill after every maintenance window and before sign-off. A
  backup without a recent drill is not evidence.
- If `SESSION_SECRET` is rotated, older backups cannot be decrypted.
  Re-run a backup and a drill immediately after rotation.
- Backups require the `R2_BUCKET` binding. In plain `nuxt dev` the
  backup screen returns a storage-unavailable error by design; use
  `wrangler dev` or a deployed environment.

## 4. Roles and workflows to demonstrate

| Actor | Demonstrate |
| --- | --- |
| Admin | Stage/commit/rollback an import, run a backup and drill, publish a CMS page, add a student. |
| Owner | Read dashboards and exports, approve a fee structure/payroll/refund, confirm no import/backup buttons. |
| Accountant | Record and verify a payment, prepare payroll, confirm no grade entry. |
| Teacher | Mark attendance, enter and submit results, confirm no finance access. |
| Exam officer | Approve and publish results. |
| Nurse / counsellor | Document access with consent gate; no grades or finance. |
| Security | Gate/pickup actions only. |
| Parent / student | Own children/self data only. |

Denied actions must return 403 and leave an audit entry. If a role sees
a button it cannot use, treat it as a defect.

## 5. Escalation

1. Capture the screen, timestamp (UTC) and the batch/run id.
2. Check `/audit-logs` (super admin / IT officer) for the action.
3. For a failed backup, do **not** delete the run row — it is the
   evidence trail. Record the error text in the pilot log and rerun the
   drill after fixing storage/secret configuration.
4. For a bad import, roll back the batch before editing individual
   students; then correct the CSV and re-import.
