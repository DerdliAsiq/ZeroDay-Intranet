-- Supabase public şemadaki tabloları PostgREST (anon/authenticated) üzerinden dışarı açar.
-- RLS açık + politika yok => anon/authenticated hiçbir satıra erişemez.
-- Uygulama tablo sahibi (postgres) rolüyle bağlandığı için RLS'den etkilenmez.
ALTER TABLE "specialties" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "user_specialties" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tasks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "submissions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "lessons" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- Ek katman: Supabase rolleri varsa tablo yetkilerini de geri al (düz Postgres'te atlanır).
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON TABLE "specialties", "user_specialties", "users", "tasks", "submissions", "lessons" FROM %I', r);
    END IF;
  END LOOP;
END $$;
