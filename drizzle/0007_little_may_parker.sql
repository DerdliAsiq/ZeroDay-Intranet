CREATE TABLE "specialties" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" varchar(120) NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "specialties_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "user_specialties" (
	"userId" integer NOT NULL,
	"specialtyId" integer NOT NULL,
	CONSTRAINT "user_specialties_userId_specialtyId_pk" PRIMARY KEY("userId","specialtyId")
);
--> statement-breakpoint
ALTER TABLE "lessons" ADD COLUMN "specialtyId" integer;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "specialtyId" integer;--> statement-breakpoint
ALTER TABLE "user_specialties" ADD CONSTRAINT "user_specialties_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_specialties" ADD CONSTRAINT "user_specialties_specialtyId_specialties_id_fk" FOREIGN KEY ("specialtyId") REFERENCES "public"."specialties"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_specialtyId_specialties_id_fk" FOREIGN KEY ("specialtyId") REFERENCES "public"."specialties"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_specialtyId_specialties_id_fk" FOREIGN KEY ("specialtyId") REFERENCES "public"."specialties"("id") ON DELETE set null ON UPDATE no action;