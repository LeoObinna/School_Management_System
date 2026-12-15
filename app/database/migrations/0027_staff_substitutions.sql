-- Staff substitution workflow.
CREATE TABLE `staff_substitutions` (
	`id` text PRIMARY KEY NOT NULL,
	`person_type` text NOT NULL CHECK (`person_type` IN ('teacher', 'staff')),
	`teacher_id` text,
	`staff_profile_id` text,
	`substitute_teacher_id` text NOT NULL,
	`date` text NOT NULL,
	`class_id` text,
	`reason` text,
	`status` text DEFAULT 'planned' NOT NULL CHECK (`status` IN ('planned', 'confirmed', 'completed', 'cancelled')),
	`notes` text,
	`created_by_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`teacher_id`) REFERENCES `teachers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`staff_profile_id`) REFERENCES `staff_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`substitute_teacher_id`) REFERENCES `teachers`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`class_id`) REFERENCES `classes`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `staff_substitutions_date_idx` ON `staff_substitutions` (`date`, `status`);
--> statement-breakpoint
CREATE INDEX `staff_substitutions_substitute_idx` ON `staff_substitutions` (`substitute_teacher_id`, `date`);
--> statement-breakpoint
CREATE INDEX `staff_substitutions_absent_idx` ON `staff_substitutions` (`person_type`, `teacher_id`, `staff_profile_id`);
