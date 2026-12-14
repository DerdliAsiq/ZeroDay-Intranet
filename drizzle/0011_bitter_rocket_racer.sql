ALTER TABLE "submissions" ADD COLUMN "rubricScores" jsonb;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "rubric" jsonb;