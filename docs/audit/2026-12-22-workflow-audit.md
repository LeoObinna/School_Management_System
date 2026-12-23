# Workflow audit: owner to pupil

**Date:** 22 December 2026
**System:** Victorious Children School management system, branch `fix/quick-ui-bugs` at commit `d470f98`
**Tested on:** local development copy (localhost), local test accounts only

> **Update, 22 December 2026:** findings 1, 2 and 3 are fixed and were checked against the running app. The bursar and security accounts also need two-factor, and the owner role now holds the user-management permissions it was always meant to have.
>
> **Second update, 22 December 2026:** the high findings, 4 to 9, are also fixed. What changed is noted under each finding. Two parts are still open: the results checker still needs a PIN or phone check (finding 4), and the privacy policy is a draft the school must review (finding 9).
>
> **Third update, 22 December 2026:** the medium findings, 10 to 18, are fixed too. Notes under each finding say what changed and what is still for the school to decide.
>
> **Fourth update, 23 December 2026:** the low findings, 20 to 23, are fixed, and so are most of the loose ends left by earlier fixes: class-targeted notices, the results checker phone check, the owner's daily cash report and a books correction for old records. A phone check for the live database is in `docs/go-live/phone-check.sql`. What is still open is listed under "Still open" at the end.

## How it was tested

- **Access:** signed in as six roles (owner, admin, bursar/accountant, teacher, parent, pupil) and tried to reach records that belong to other people, by direct link and through the API.
- **Code scan:** checked all 550 API routes for missing access checks.
- **Screens:** walked through the main screens for each role at desktop and phone width (375 px).
- **Money and security:** read the code behind money controls, sign-in, rate limits, uploads and the online payment webhook.
- **Restored afterwards:** one test changed data (a role grant). It was reverted at once.

**Severity scale**

| Level | Meaning |
|---|---|
| 🔴 Critical | Must be fixed before going live. Someone could take over the system or misuse money. |
| 🟠 High | Should be fixed before going live. Data shown to the wrong people, or a control that can be bypassed. |
| 🟡 Medium | Fix soon after launch. Broken or misleading screens, or weak spots. |
| 🔵 Low | Polish and smaller improvements. |

## Summary

| # | Finding | Severity | Area |
|---|---|---|---|
| 1 | ✅ Fixed. Admin can grant anyone super admin or owner, including themselves | 🔴 | Accounts |
| 2 | ✅ Fixed. Admin can set the owner's password and take over the owner account | 🔴 | Accounts |
| 3 | ✅ Fixed. Seeded owner, admin and bursar accounts sign in without two-factor | 🔴 | Sign-in |
| 4 | ✅ Fixed. Rate limits trust a header the caller controls, so they can be bypassed | 🟠 | Security |
| 5 | ✅ Fixed. Pupils and parents see staff-only announcements | 🟠 | Privacy |
| 6 | ✅ Fixed. Bursar can void any unpaid bill with no approval | 🟠 | Money |
| 7 | ✅ Fixed. The same person can record and confirm a cash payment | 🟠 | Money |
| 8 | ✅ Fixed. Payroll books record take-home pay, not the full salary cost | 🟠 | Money |
| 9 | ✅ Fixed. No privacy policy, although the system holds children's data | 🟠 | Legal |
| 10 | ✅ Fixed. Pupil's "View results" link opens the staff portal and shows a permission error | 🟡 | Pupil portal |
| 11 | ✅ Fixed. Parents with no bank details or online payment set up see no way to pay | 🟡 | Parent portal |
| 12 | ✅ Fixed. Phone layout cuts off the Balance and Status columns on the parent fees page | 🟡 | Design |
| 13 | ✅ Fixed. Parent portal tabs run off the screen at desktop width; the current tab is hidden on phones | 🟡 | Design |
| 14 | ✅ Fixed. "Portal managed by the parent" is only a label and does nothing | 🟡 | Pupil logins |
| 15 | ✅ Fixed. Staff who are parents have no way to switch to the parent portal | 🟡 | Navigation |
| 16 | ✅ Fixed. Payment totals show ₦0.00 while loading | 🟡 | Finance screens |
| 17 | ✅ Fixed. Term bills have no due date by default, so nothing ever becomes overdue | 🟡 | Billing |
| 18 | ✅ Fixed. No error monitoring or automatic test runs | 🟡 | Operations |
| 19 | ✅ Fixed. Seed script falls back to a well-known password | 🔵 | Setup |
| 20 | ✅ Fixed. Logo request fails on every page when no logo is uploaded | 🔵 | Polish |
| 21 | ✅ Fixed. Out-of-date wording on the staff dashboard | 🔵 | Polish |
| 22 | ✅ Fixed. Dates are typed in US order (mm/dd/yyyy) | 🔵 | Polish |
| 23 | ✅ Fixed. Invoice screen polish: rows don't look clickable, "Tax ₦0.00" line, bank transfer note without an account number | 🔵 | Parent portal |
| 24 | Steps left before going live (carried over) | — | Go-live |

## What works well

These were tested and held up:

- **Parents and pupils only see their own children.**
  - Pupil, invoice and payment lists are filtered correctly.
  - Opening another family's invoice, receipt, receipt PDF, family bill or child record by direct link is refused, for both parents and pupils.
- **Parents and pupils can't open staff areas.** Users, staff, families, payroll and audit logs all return "forbidden".
- **Teachers stay within their classes.**
  - They only see pupils in classes they teach.
  - Score entry checks the teacher is assigned to that class and subject.
  - They can't open finance, payroll, user or settings areas.
- **Results are hidden until published.** Parent and pupil views only show published results and report cards.
- **Money controls mostly hold.**
  - Issued bills can't be edited.
  - Refunds need their own permission, which the bursar doesn't have.
  - Adjustments over ₦50,000 need approval.
- **Online payments are protected.** The Paystack webhook checks Paystack's signature and re-confirms each payment with Paystack before marking a bill paid.
- **Public pages are protected.**
  - Results checker, admission status and admission uploads are rate limited.
  - They give the same answer for every wrong guess, so they can't be used to fish for names.
  - Uploads are checked before storing.
- **Sessions are protected.** Cookies are httpOnly, there's protection against forged requests from other sites, and the site can't be embedded in another site.
- **Reset tokens stay off unless deliberately enabled.** The development-only option to show password reset tokens is off unless set exactly to `true`.

---

## Findings

### 1. 🔴 Admin can grant anyone super admin or owner, including themselves

- **What happens:** the "change roles" action accepts any role from anyone with the user-management permission.
- **Test:** signed in as admin, I gave the IT Officer account the Super Admin role. It succeeded. I then restored the IT Officer role.
- **Risk:**
  - Any admin, or anyone who steals an admin's password, can make themselves owner.
  - As owner, they can approve their own refunds, payroll and fee changes.
  - That removes every money control the owner approval is meant to provide.
- **Where:** `server/api/v1/users/[id]/roles.put.ts`, `server/services/users.ts` (`setUserRoles`)
- **Fix:**
  - Only the owner or super admin may grant or remove the owner, super admin or admin roles.
  - Nobody may change their own roles.
  - Send the owner a notification whenever an admin-level role changes.

### 2. 🔴 Admin can set the owner's password and take over the owner account

- **What happens:** an admin can set a new password for any user, including the owner.
  - The owner is told to change it at the next sign-in.
  - But whoever signs in first makes that change, so the admin can sign in as the owner and lock them out.
- **Where:** `server/api/v1/users/[id]/reset-password.post.ts`
- **Fix:**
  - Admins can't reset passwords for owner, super admin or other admin accounts.
  - Those accounts recover through "forgot password" to their own email or phone.
  - Prefer sending a reset link over letting an admin type a password for anyone.

### 3. 🔴 Seeded owner, admin and bursar accounts sign in without two-factor

- **What happens:**
  - Two-factor sign-in is required for owner, admin, super admin and bursar accounts when they're created or changed in the app.
  - The accounts created by the seed script have it switched off.
  - In testing, owner and admin signed in with just a password.
- **Risk:** a guessed or phished password gives full control of money approvals.
- **Fix:**
  - Set the two-factor flag for these roles in the seed and in a migration for existing accounts.
  - Check the live database for any privileged account without it before launch.

### 4. 🟠 Rate limits trust a header the caller controls, so they can be bypassed

- **What happens:** 14 rate-limited routes use the first `X-Forwarded-For` value as the caller's address. These include password sign-in, phone code requests, the public results checker and admission uploads.
  - On Cloudflare, a caller can put any address there.
  - Cloudflare adds the real address after it.
- **Risk:**
  - Unlimited password and phone-code guessing.
  - Unlimited SMS sends, which cost money.
  - Brute-forcing the results checker (admission number plus surname is guessable, because admission numbers run in order).
- **Fix:**
  - Read Cloudflare's `CF-Connecting-IP` header instead.
  - For the results checker, also add a scratch-card PIN or the parent's phone number.

- **Fixed:** every rate limit now uses Cloudflare's `CF-Connecting-IP`, through one helper (`server/utils/client-ip.ts`). The header a caller sets is no longer used. The audit log records the same address. **Also fixed (23 Dec):** the results checker now also asks for a parent's or guardian's phone number, which must match one the school holds for that pupil. A mismatch gets the same "not found" answer as any other wrong detail.

### 5. 🟠 Pupils and parents see staff-only announcements

- **What happens:** the pupil and parent dashboards show every published announcement, whoever it was addressed to.
- **Test:** a pupil's dashboard showed "Staff meeting — Friday 3 PM" (addressed to staff) and a parents-only notice.
- **Where:** `server/services/students-self.ts` (around line 220) and `server/services/parents-self.ts` (around line 252) filter by status only.
- **Fix:** filter by audience: "all" plus "students" for pupils, "all" plus "parents" for parents, and class-targeted notices only for that class.

- **Fixed:** the pupil dashboard shows notices for everyone and for pupils; the parent hub shows notices for everyone and for parents. Checked in the running app: the staff-only notice no longer appears for either. **Also fixed (23 Dec):** a notice aimed at a class, section or person now shows only to that class's pupils and their parents, or to that person, on the dashboards, the Announcements list and the notice itself.

### 6. 🟠 Bursar can void any unpaid bill with no approval

- **What happens:**
  - Adjusting a bill by more than ₦50,000 needs the owner's approval.
  - Voiding an unpaid bill of any size needs nothing beyond the bursar's normal permission.
- **Risk:** a ₦300,000 bill can be cancelled, quietly writing off the debt, or cancelled and re-issued smaller. That gets around the adjustment limit.
- **Where:** `server/api/v1/invoices/[id]/void.post.ts` (permission `invoices.update`)
- **Fix:**
  - Voiding an issued bill over the same ₦50,000 limit goes to the owner for approval.
  - Every void needs a reason and appears in the owner's daily summary.

- **Fixed:** every void now needs a reason, which is kept in the audit log. Voiding an issued bill that owes more than ₦50,000 goes to the owner's approval queue on the Invoices page, like a large adjustment. The bill is checked again when the request is approved: a payment made since then blocks the void. Drafts and smaller bills are voided at once.

### 7. 🟠 The same person can record and confirm a cash payment

- **What happens:** the bursar records a cash payment and can confirm it straight away. No second person ever sees the cash.
- **Note:** this follows your decision to merge the bursar and accountant roles. It's still the most common way school cash goes missing.
- **Fix, choose one or both:**
  - A daily cash report the owner reviews: payments recorded, confirmed and voided, by person.
  - Cash over a set amount needs a second person to confirm.

- **Fixed:** cash over ₦200,000, recorded by someone without approval rights (the bursar), stays pending even when "verify now" is ticked. Someone else must confirm it. A family payment split across several bills is judged on its total, so splitting does not avoid the rule. The owner and admin are exempt. Bank transfers are not affected; they are checked against the bank statement. New database change: `0035_payment_second_person.sql`. **Also fixed (23 Dec):** the owner's dashboard has a Daily cash section (owner and admin only). For any day it shows, per staff member, what they recorded, what they confirmed, how many of their own entries they confirmed, and bills voided, plus totals by method, refunds and cash still waiting to be confirmed.

### 8. 🟠 Payroll books record take-home pay, not the full salary cost

- **What happens:**
  - When a payroll run is paid, the books record only the take-home total as salary expense.
  - Any deductions (loans, cooperative, tax) disappear from the books.
- **Risk:** salary cost is understated, and money held for third parties isn't tracked.
- **Where:** `shared/utils/ledger-policy.ts` (`payrollJournal`), `server/services/payroll.ts` (`payPayrollRun`)
- **Fix:** record the full salary as expense, take-home pay as paid out, and each deduction against its own account. This is part of the phase 5 payroll plan.

- **Fixed:** a paid payroll run now records the full salary (gross) as expense, take-home pay as paid from bank or cash, and deductions as owed (accounts payable, 2000). Separate accounts for each kind of deduction (PAYE, pension, loans) come with the phase 5 payroll work. Runs paid before this fix keep their old entries.

### 9. 🟠 No privacy policy, although the system holds children's data

- **What happens:** the public site has no privacy policy or terms page.
  - The system holds children's health, NIN, photos, family and guardian details.
  - Online applications and contact forms collect data from the public.
- **Risk:** Nigeria's Data Protection Act 2023 expects organisations that handle personal data to publish a privacy notice and handle children's data with care.
- **Fix:**
  - Add a privacy policy page and link it from the footer and every public form.
  - Record consent on the admission form.
  - Decide how long records of pupils who have left are kept.

- **Fixed (draft):** a privacy policy page is now at `/privacy`, written for the Nigeria Data Protection Act 2023. It is linked from the footer, the contact form and the last step of the admission form, which says that submitting means agreeing. **The school must review it before launch:** how long records are kept, and the photo consent wording.

### 10. 🟡 Pupil's "View results" link opens the staff portal and shows a permission error

- **What happens:**
  - On the pupil dashboard, "View results →" goes to `/my-results`, a staff-layout page.
  - The pupil sees the staff portal frame and "You do not have permission to perform this action".
- **Also:** the pupil menu (Dashboard, Profile, Resources, Enrollment, Helpdesk) has no Results, Report cards, Assignments or Timetable entry, although the dashboard shows previews of each.
- **Fix:** add pupil portal pages for results and report cards, assignments and timetable, and point the dashboard links there.

- **Fixed:** pupils now have Results and Assignments in their menu. Those pages, and "View results", open inside the pupil portal (parents get the parent portal), not the staff portal. The permission error came from the term list, which pupils and parents could not read; they now can (migration `0036_family_term_names.sql`). Checked in the running app.

### 11. 🟡 Parents with no bank details or online payment set up see no way to pay

- **What happens:**
  - With no school bank account saved and no Paystack key, the fees page has no payment option.
  - The invoice detail says "Pay by bank transfer" but shows no account number.
- **Risk:** this is how live will look until both are set up, and parents will call the office.
- **Fix:**
  - Before launch, enter the school bank details in Settings and add the Paystack keys.
  - Hide the "Pay by bank transfer" note when no account is saved, and show the office contact instead.

- **Fixed:** with no bank account and no online payment saved, parents see "How to pay: pay at the school office" with the office contact, and the bill shows "Pay at the school office" instead of a bank-transfer note with no account number. **Still for the school:** enter the bank details and Paystack keys before launch.

### 12. 🟡 Phone layout cuts off the Balance and Status columns on the parent fees page

- **What happens:** at phone width the invoice table shows Invoice, Term, Due and Total. Balance and Status, the two columns parents need most, are off-screen.
- **Fix:** on phones, show each invoice as a card (number, term, balance, status) instead of a table.

- **Fixed:** on phones each bill is a card showing number, term, due date, status, total and balance. Checked at 375 px.

### 13. 🟡 Parent portal tabs run off the screen at desktop width; the current tab is hidden on phones

- **What happens:**
  - The parent portal has 11 tabs. At a normal laptop width the last one ("Messages") is cut off.
  - On phones the tab strip scrolls sideways but doesn't scroll to the page you're on. On the Fees page you see "Dashboard" first and can't tell where you are.
  - The Account link isn't visible on phones, and the school name is cut short ("VICTORIOUS CHILDREN SCH…").
- **Fix:**
  - Group the tabs: put Events, Announcements, Notifications and Messages under one "Updates" tab, or use a menu button on phones.
  - Scroll the current tab into view.

- **Fixed:** the parent portal keeps six tabs (Dashboard, Children, Fees, Report cards, Assignments, Attendance). The rest sit under a "More" button, which also holds Account on phones. The current tab scrolls into view, and the school name wraps instead of being cut off. Checked at 375 px and 1280 px.

### 14. 🟡 "Portal managed by the parent" is only a label and does nothing

- **What happens:**
  - The pupil record has a "Portal managed by the parent (crèche to Primary 3)" checkbox, which you confirmed is the rule.
  - It only changes a label. Parents can't create, reset or sign in to their young child's login, and the child can still sign in alone.
- **Fix:** decide what "managed" means. Suggested:
  - The parent sees the child's portal from their own account.
  - The parent can reset the child's password.
  - The child's login is optional for crèche to Primary 3.

- **Fixed:** for a child marked parent-managed, the parent's Children page shows the child's sign-in name and lets the parent set a new password. The child is not asked to change it, and their open sessions are signed out. It is refused for a child who is not linked to that parent, for a child not marked parent-managed, and for any login that is not a pupil's alone. Each change is logged, without the password. The parent portal already shows each child's assignments, results, report cards and timetable. A child's login stays optional. Also fixed: a child with two guardians appeared twice on the Children page. Checked in the running app.

### 15. 🟡 Staff who are parents have no way to switch to the parent portal

- **What happens:** you confirmed some staff are also parents. An account with both roles lands in the teacher or staff portal, and no screen links to the parent portal.
- **Fix:** add a "Switch to parent view" link in the account menu for accounts with both roles.

- **Fixed:** accounts with both a staff role and the parent role get "Switch to parent view" in the menu, and "Switch to staff view" back. A teacher who is a parent moves between the teacher and parent portals the same way.

### 16. 🟡 Payment totals show ₦0.00 while loading

- **What happens:** on the Payments page the totals show "₦0.00" for several seconds before the real figure (₦55,000 in testing) appears. A busy bursar may believe nothing was paid.
- **Fix:** show a loading placeholder instead of ₦0.00 until the figures arrive. Check the other dashboards for the same pattern.

- **Fixed:** stat tiles show a grey placeholder until their figures arrive. That applies to the Payments page totals and the parent's Paid and Balance totals. The other dashboards already waited for their data.

### 17. 🟡 Term bills have no due date by default, so nothing ever becomes overdue

- **What happens:** billing a term leaves the due date empty unless someone fills it in. Bills without a due date never show as overdue, so reminders and debt reports miss them.
- **Fix:** default the due date to the term's fee deadline (a school setting, such as two weeks after resumption), and allow it to be changed per run.

- **Fixed:** a term billing run with no due date now uses two weeks after the term starts, or a week from today if billing runs late in the term. The billing window explains this and the result shows the date used. A date entered by the bursar still wins. **Still for the school:** this is a fixed two weeks; it can become a school setting if the deadline varies.

### 18. 🟡 No error monitoring or automatic test runs

- **What happens:**
  - There's no error tracking on the live site, so failures are only known when a parent complains.
  - There's no automatic test run before changes go live, although the project has about 1,380 tests.
- **Fix:**
  - Turn on Cloudflare Workers logs, or add an error tracker.
  - Add a GitHub Actions workflow that runs the typecheck and tests on every push.

- **Fixed:** Cloudflare Workers logs are turned on in `app/wrangler.toml` (they take effect on the next deploy). A GitHub Actions workflow, `.github/workflows/checks.yml`, runs the typecheck and all tests on every push and pull request. It only checks, and deploys stay manual. **Still to do:** an error tracker that alerts by email, if dashboard logs are not enough.

### 19. 🔵 Seed script falls back to a well-known password

- **What happens:** if `SEED_PASSWORD` isn't set, every seeded account gets a well-known default password.
- **Risk:** the seed is local-only, so low risk, unless a seeded database is ever copied to live.
- **Fix:** refuse to run without `SEED_PASSWORD`, and never copy a seeded database to live.

### 20. 🔵 Logo request fails on every page when no logo is uploaded

- **What happens:** every page asks for the school logo. With none stored, the request fails (shown as a 503 error), filling the browser log and slowing pages slightly.
- **Fix:** return "not found" once and cache it, or fall back to the built-in crest without asking the server.

- **Fixed:** the cause was a logo saved in settings whose file the local dev server cannot reach (it has no file storage connected), so every staff page asked for it and got a 503. The live site has the storage. The header already fell back to the built-in crest; it now remembers a failed logo for the browser session, so it asks once instead of on every page. A newly uploaded logo is tried again.

### 21. 🔵 Out-of-date wording on the staff dashboard

- **What happens:**
  - "View the 5 system roles": there are 18.
  - Staff is described as "Non-teaching staff", but it's now one register for everyone.
- **Fix:** update the wording.

- **Fixed:** the dashboard now says "Everyone on staff: payroll, leave and contracts" and "The school's roles and what each one can do".

### 22. 🔵 Dates are typed in US order (mm/dd/yyyy)

- **What happens:** date fields show mm/dd/yyyy, while Nigerian users write day first.
- **Fix:** set the page language to `en-NG`, and show the expected format next to date fields.

- **Fixed:** the page language is now Nigerian English (`en-NG`), and every date shown on screen (33 places) is formatted day first. Typed-in date boxes use the browser's own date picker, which follows the computer's language setting and can't be changed by the page.

### 23. 🔵 Invoice screen polish

- **Rows don't look clickable:** invoice rows open the detail, but nothing shows they can be clicked. Add a "View" button.
- **Unused tax line:** "Tax ₦0.00" appears on every invoice. School fees carry no VAT, so hide it when zero.
- **No account number:** "Pay by bank transfer" appears without account details (see finding 11).

- **Fixed:** bill rows on the bursar's Invoices page and the parent's fees page now have a "View" button. The tax line shows only when a bill actually has tax. The bank-transfer note was fixed with finding 11.

### 24. Steps left before going live (carried over)

- Apply migrations 0028 to 0036 to the live database. 0034 turns on two-factor for privileged accounts and gives the owner every permission; 0035 adds the second-person check for cash; 0036 lets pupils and parents read term names.
- Set the Termii SMS settings; phone sign-in won't work without them.
- Before migrating, run the read-only phone check: `npx wrangler d1 execute DB -e production --remote --file ../docs/go-live/phone-check.sql` (from `app/`). Fix any account sharing a phone, or migration 0029 will fail. Accounts saved from now on store phones in the +234 form automatically, so phone sign-in finds them.
- After migrating, open the owner dashboard, press **Preview** under "Books correction", check the figures, then **Record missing entries**. It records bills issued before the books existed, payments recorded with "record and verify now", and voided bills still on the books. It is safe to run more than once. (The local copy has 7 such bills and 1 such payment of ₦30,000, counted directly in the database; the correction itself has not been run yet, because it needs an owner sign-in with an authenticator.)
- Add the school bank details and Paystack keys (finding 11).
- Turn on two-factor sign-in for privileged accounts (finding 3).
- Push the branch and open a pull request, with a clearer branch name than `fix/quick-ui-bugs`.

## Suggested order of work

1. **Before anything goes live:** findings 1, 2, 3, 4 and 5. These are small, contained code changes.
2. **Money controls:** findings 6 and 7, and finding 8 inside phase 5 payroll.
3. **Portal fixes:** findings 10 to 16, mainly the pupil portal pages and the parent portal on phones.
4. **Launch checklist:** findings 9, 11, 17, 18 and 24.
5. **Polish:** findings 19 to 23.

## Not covered by this audit

- **Paystack in test mode:** online payment wasn't run end to end, because no test keys are set locally.
- **SMS and email delivery:** not checked (no Termii or Resend keys locally).
- **Roles not walked through:** security, nurse, librarian, transport, HR, counsellor, exam officer and receptionist screens. Their access rules were covered by the route scan, but not their workflows.
- **Speed:** load times weren't measured on the live Cloudflare setup.
- **Live database:** not checked; everything here was tested on the local copy.

## Still open (23 December 2026)

- **Phase 5, payroll:** waiting on the owner's answers to the six payroll questions. Separate accounts for each kind of deduction (finding 8) come with it.
- **Phase 6:** the school bus module.
- **For the school:** review the draft privacy policy; decide whether the two-week fee deadline should be a school setting; enter the bank details and Paystack keys; set up Termii.
- **Optional:** an error tracker that alerts by email, if Cloudflare's dashboard logs are not enough.
- **Not yet tested:** online payment end to end, SMS and email delivery, the specialist staff roles' screens, live-site speed.

