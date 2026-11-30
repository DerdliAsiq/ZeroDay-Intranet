CREATE TYPE "public"."exam_attempt_status" AS ENUM('in_progress', 'finished');--> statement-breakpoint
CREATE TYPE "public"."exam_question_type" AS ENUM('single', 'multiple', 'true_false');--> statement-breakpoint
CREATE TYPE "public"."exam_results_mode" AS ENUM('immediate', 'manual');--> statement-breakpoint
CREATE TYPE "public"."exam_status" AS ENUM('draft', 'active', 'closed');--> statement-breakpoint
CREATE TABLE "exam_answers" (
	"id" serial PRIMARY KEY NOT NULL,
	"attemptId" integer NOT NULL,
	"questionId" integer NOT NULL,
	"answer" jsonb NOT NULL,
	"isCorrect" boolean,
	"points" integer,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "exam_attempts" (
	"id" serial PRIMARY KEY NOT NULL,
	"examId" integer NOT NULL,
	"studentId" integer NOT NULL,
	"startedAt" timestamp DEFAULT now() NOT NULL,
	"deadlineAt" timestamp NOT NULL,
	"submittedAt" timestamp,
	"score" integer,
	"status" "exam_attempt_status" DEFAULT 'in_progress' NOT NULL,
	"questionOrder" jsonb NOT NULL,
	"optionOrder" jsonb NOT NULL,
	"ip" varchar(64)
);
--> statement-breakpoint
CREATE TABLE "exam_questions" (
	"id" serial PRIMARY KEY NOT NULL,
	"examId" integer NOT NULL,
	"position" integer NOT NULL,
	"type" "exam_question_type" NOT NULL,
	"text" text NOT NULL,
	"options" jsonb NOT NULL,
	"correct" jsonb NOT NULL,
	"points" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "exams" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" varchar(240) NOT NULL,
	"description" text,
	"specialtyId" integer,
	"durationMin" integer NOT NULL,
	"opensAt" timestamp,
	"closesAt" timestamp,
	"accessCodeHash" text,
	"status" "exam_status" DEFAULT 'draft' NOT NULL,
	"passPercent" integer NOT NULL,
	"resultsMode" "exam_results_mode" DEFAULT 'manual' NOT NULL,
	"resultsVisible" boolean DEFAULT false NOT NULL,
	"shuffle" boolean DEFAULT true NOT NULL,
	"allowedIps" text[],
	"createdBy" integer NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "exam_answers" ADD CONSTRAINT "exam_answers_attemptId_exam_attempts_id_fk" FOREIGN KEY ("attemptId") REFERENCES "public"."exam_attempts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_answers" ADD CONSTRAINT "exam_answers_questionId_exam_questions_id_fk" FOREIGN KEY ("questionId") REFERENCES "public"."exam_questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_attempts" ADD CONSTRAINT "exam_attempts_examId_exams_id_fk" FOREIGN KEY ("examId") REFERENCES "public"."exams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_attempts" ADD CONSTRAINT "exam_attempts_studentId_users_id_fk" FOREIGN KEY ("studentId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_questions" ADD CONSTRAINT "exam_questions_examId_exams_id_fk" FOREIGN KEY ("examId") REFERENCES "public"."exams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exams" ADD CONSTRAINT "exams_specialtyId_specialties_id_fk" FOREIGN KEY ("specialtyId") REFERENCES "public"."specialties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exams" ADD CONSTRAINT "exams_createdBy_users_id_fk" FOREIGN KEY ("createdBy") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "exam_answers_attempt_question_unique" ON "exam_answers" USING btree ("attemptId","questionId");--> statement-breakpoint
CREATE UNIQUE INDEX "exam_attempts_exam_student_unique" ON "exam_attempts" USING btree ("examId","studentId");--> statement-breakpoint
CREATE INDEX "exam_questions_exam_idx" ON "exam_questions" USING btree ("examId");--> statement-breakpoint
-- Yeni cədvəllər də PostgREST (anon/authenticated) üçün bağlı olsun (bax 0008_enable_rls).
ALTER TABLE "exams" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "exam_questions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "exam_attempts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "exam_answers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON TABLE "exams", "exam_questions", "exam_attempts", "exam_answers" FROM %I', r);
    END IF;
  END LOOP;
END $$;
