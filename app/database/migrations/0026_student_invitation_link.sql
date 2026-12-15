-- Student login provisioning: link a student invitation to its student
-- record so acceptance can set students.user_id.
ALTER TABLE `user_invitations` ADD COLUMN `target_student_id` text;
