-- Phase 4: pupil records import.
--
-- A batch now places pupils in a class for a chosen session and term, so
-- the job remembers both. result_json lists every record the commit
-- created (families, guardians, enrolments, opening-balance invoices) so
-- an untouched batch can be undone exactly.
ALTER TABLE `import_jobs` ADD COLUMN `session_id` text REFERENCES `academic_sessions`(`id`) ON DELETE SET NULL;
ALTER TABLE `import_jobs` ADD COLUMN `term_id` text REFERENCES `terms`(`id`) ON DELETE SET NULL;
ALTER TABLE `import_jobs` ADD COLUMN `result_json` text;
