-- Phone check before migrating the live database (workflow audit,
-- December 2026, go-live list). Read-only: these queries change nothing.
--
-- Run BEFORE applying migration 0029 (phone sign-in):
--   cd app
--   npx wrangler d1 execute DB -e production --remote --file ../docs/go-live/phone-check.sql
--
-- 1. Accounts sharing the same phone number. Migration 0029 makes a phone
--    number belong to one live account, so it fails while any row appears
--    here. Fix each pair on the Users page (give one account its own
--    number, or clear it) and run this again until query 1 is empty.
SELECT 'shared phone' AS problem, phone, COUNT(*) AS accounts,
       GROUP_CONCAT(COALESCE(email, name), ' | ') AS who
FROM users
WHERE phone IS NOT NULL AND phone <> '' AND deleted_at IS NULL
GROUP BY phone
HAVING COUNT(*) > 1;

-- 2. Accounts whose phone is not stored as +234XXXXXXXXXX. Phone sign-in
--    turns what the parent types into that form before looking it up, so
--    these accounts cannot sign in by phone until the number is re-saved
--    on the Users page (saving converts it).
SELECT 'phone not in +234 form' AS problem, phone, COALESCE(email, name) AS who
FROM users
WHERE phone IS NOT NULL AND phone <> '' AND deleted_at IS NULL
  AND NOT (phone LIKE '+234%' AND LENGTH(phone) = 14);

-- 3. Parents sharing a phone number. Not an error (two guardians may share
--    a family phone), but only one of them can sign in with it.
SELECT 'parents sharing a phone' AS problem, phone, COUNT(*) AS parents
FROM parents
WHERE phone IS NOT NULL AND phone <> '' AND deleted_at IS NULL
GROUP BY phone
HAVING COUNT(*) > 1;
