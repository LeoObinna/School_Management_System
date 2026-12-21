-- Account linking: an invitation can name the parent, teacher or staff
-- record it belongs to, so acceptance sets that record's user_id the
-- same way target_student_id already does for pupils.
ALTER TABLE `user_invitations` ADD COLUMN `target_parent_id` text;
ALTER TABLE `user_invitations` ADD COLUMN `target_teacher_id` text;
ALTER TABLE `user_invitations` ADD COLUMN `target_staff_profile_id` text;
