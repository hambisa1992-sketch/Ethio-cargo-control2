import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  // Real database commands use DATABASE_URL, or the separate SQL_* variables.
  dbCredentials: process.env.DATABASE_URL
    ? { url: process.env.DATABASE_URL }
    : {
        host: process.env.SQL_HOST ?? '',
        port: Number(process.env.SQL_PORT ?? 5432),
        user: process.env.SQL_USER ?? '',
        password: process.env.SQL_PASSWORD ?? '',
        database: process.env.SQL_DB_NAME ?? '',
      },
  strict: true,
  verbose: true,
});
