-- Parent portal: linked parents can read published assignments for their
-- children. Idempotent so it is safe on databases seeded before this phase.
INSERT OR IGNORE INTO role_permissions (role_id, permission_id, created_at)
SELECT r.id, p.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM roles r
JOIN permissions p
WHERE r.slug = 'parent' AND p.slug = 'assignments.view';
