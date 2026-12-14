import { defineConfig } from "drizzle-kit";
import { withTls } from "./server/pgUrl";

export default defineConfig({
  schema: "./drizzle/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: withTls(
      process.env.DATABASE_URL ?? "postgresql://localhost:5432/zeroday"
    ),
  },
});
