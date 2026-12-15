# Production Account Operations

Last verified: 2026-12-15

## Production access and status

The account and admin UI workflows were verified against:

- Login: `https://sms-production.victoriouschildrenschool1.workers.dev/auth/login`
- Worker: `sms-production`
- Deployed version: `219665f0-ab10-4691-9a29-2217626d5d55`
- Database: production Cloudflare D1 binding `DB`

| Account | Role | Effective grants | Landing page | Final state |
| --- | --- | ---: | --- | --- |
| `owner@victoriouschildren.school` | `owner` | 182 | `/reports/owner` | Active; MFA required and enrolled |
| `accountant@victoriouschildren.school` | `accountant` | 10 | `/finance/invoices` | Active; MFA required and enrolled |
| `security@victoriouschildren.school` | `security` | 10 | `/users` | Active; MFA required and enrolled |

All three accounts have exactly one assigned role. Their forced initial password changes and TOTP enrollments were completed during production verification. The current database state is `must_change_password = false`, `mfa_required = true`, and `mfa_enabled = true` for each account.

## Authorization scopes

### Owner

`owner` receives every permission in the current permission catalog: 182 grants at verification time. This includes account and role administration, school operations, finance, academics, reports, and audit logs. New catalog permissions must be deliberately reviewed and assigned when the catalog changes; do not assume an unrelated seed update is safe to run against production.

### Accountant

The accountant is read-only for finance and has these exact grants:

- `dashboard.view`
- `fees.view`
- `invoices.view`
- `payments.view`
- `receipts.view`
- `finance.export`
- `expenses.view`
- `budgets.view`
- `payroll.view`
- `reconciliation.view`

`finance.export` permits financial export, not record mutation. The role cannot administer users, view audit logs, record payments, approve transactions, issue refunds, or perform other finance writes.

### Security

The security account is an identity/access administrator with these exact grants:

- `dashboard.view`
- `users.view`
- `users.create`
- `users.update`
- `users.delete`
- `users.invite`
- `roles.view`
- `roles.manage`
- `audit_logs.view`
- `mfa.manage`

It cannot read financial transactions or perform finance writes. This role is distinct from `head_of_security`, which owns physical gate, visitor, incident, and emergency operations.

## Credential and MFA handoff

The current credential handoff material is held locally in `/tmp/sms-rbac-provision-GIGrSh/credentials.json` with mode `0600`. It contains each account's current password, TOTP enrollment material, and recovery codes. The pre-change production database backup is `/tmp/sms-rbac-backup-Lc4wzu/sms-production.sql`, also mode `0600`.

Operations must:

1. Transfer the handoff material and backup to the school's approved secret/backup storage. Do not attach them to tickets, chat, email, documentation, or Git.
2. Provide each account only to its designated recipient through an approved secure channel.
3. Have the recipient add the TOTP enrollment to their authenticator and store the recovery codes separately. Each recovery code is single-use.
4. Rotate the account password at handoff according to the school's credential policy. Never use a shared demonstration password.
5. Remove the temporary local handoff copies after secure transfer is confirmed. The `/tmp` directory is not durable storage.

Passwords, TOTP secrets, QR/enrollment URIs, session cookies, and recovery codes must never be logged or pasted into this runbook.

## Admin UI workflows

Sign in as `owner` or `security`, then open **User accounts** at `/users`.

### Find an account

1. Use **Search** to filter by name or email. The search runs when the field changes/loses focus.
2. Use **Role** to select `owner`, `accountant`, `security`, or another role.
3. Enable **Show inactive** to include deactivated accounts.

The three provisioned accounts were verified to appear exactly once under their respective role and email filters, with **Edit**, **Deactivate**, and **Delete** actions available.

### Create an account

1. Select **New user**.
2. Enter the name, unique email, and a strong temporary password; phone and gender are optional.
3. Select at least one role. Duplicate role IDs are rejected by the API.
4. Leave **Active (can log in)** enabled unless the account should be created in a disabled state.
5. Select **Save**.

The API atomically creates the account and role assignments. New accounts must replace the temporary password. `owner`, `accountant`, `security`, `admin`, and `super_admin` assignments also require MFA enrollment before portal access.

### Edit an account or its roles

- **Edit** changes name, email, phone, gender, activation state, or password. Leave password blank to preserve it.
- **Roles** replaces the complete role set; at least one role is required. Role changes recalculate role-based MFA requirements and revoke the target user's sessions so they must authenticate again.
- **Reset password** revokes existing sessions and forces the user to choose a new password.

### Deactivate and reactivate

- **Deactivate** sets the account inactive and blocks authentication while inactive. It is reversible with **Reactivate**.
- Enable **Show inactive** to find and reactivate the account.

### Delete

**Delete** performs a soft delete: the account is removed from the normal user list, cannot authenticate, and its historical/audit records are retained. This is distinct from deactivation. The current UI does not provide a self-service restore action for a soft-deleted row; use deactivation when routine reactivation is expected.

## Verification record

Completed verification included:

- Full local quality gates: 107 test files / 1,285 passing tests, type-check, and production build.
- Production password login, forced password change, mandatory TOTP enrollment, second-factor login, and logout for all three accounts.
- Exact effective grant counts and sets: owner 182, accountant 10, security 10.
- Representative full-access owner endpoints.
- Accountant finance reads allowed; user administration, audit-log access, and payment writes denied.
- Security user/role/audit access allowed; finance reads and writes denied.
- Rendered Chrome UI login and role-specific landing pages for all three accounts.
- Admin API and rendered UI create, search, role filter, edit, deactivate, reactivate, role reassignment, and soft-delete workflows.
- Temporary test accounts were soft-deleted; the final production query confirmed zero active temporary test accounts.

## Current domain limitation

The Worker URL above passed API and rendered UI verification. `https://victoriouschildren.school` did not load during verification: the browser returned `ERR_CONNECTION_CLOSED`, and the proxied TLS request also failed. This requires separate DNS/TLS/network investigation. It is not an account or RBAC failure; use the verified Worker URL for operations until the custom domain is restored.
