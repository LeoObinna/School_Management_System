-- Workflow audit (December 2026), finding 10: the results page lists
-- sessions and terms so a pupil or parent can pick a term, but those two
-- reads were staff-only, so the page failed with a permission error.
-- Session and term names are school calendar facts, not personal data.
INSERT OR IGNORE INTO `role_permissions` (`role_id`, `permission_id`, `created_at`)
SELECT r.`id`, p.`id`, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM `roles` r
JOIN `permissions` p ON p.`slug` IN ('academic_sessions.view', 'terms.view')
WHERE r.`slug` IN ('student', 'parent');
