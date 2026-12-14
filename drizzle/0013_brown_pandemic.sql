CREATE TABLE "audit_log" (
	"id" serial PRIMARY KEY NOT NULL,
	"actorId" integer NOT NULL,
	"actorName" text NOT NULL,
	"action" varchar(80) NOT NULL,
	"target" text,
	"detail" jsonb NOT NULL,
	"ip" varchar(64),
	"createdAt" timestamp DEFAULT now() NOT NULL
);
ALTER TABLE "audit_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON TABLE "audit_log" FROM %I', r);
    END IF;
  END LOOP;
END $$;
