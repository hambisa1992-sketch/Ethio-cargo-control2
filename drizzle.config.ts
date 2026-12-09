import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    // Schema generation is offline. Real database commands must use Render env vars.
    host: process.env.SQL_HOST ?? '',
    port: Number(process.env.SQL_PORT ?? 5432),
    user: process.env.SQL_USER ?? '',
    password: process.env.SQL_PASSWORD ?? '',
    database: process.env.SQL_DB_NAME ?? '',
  },
  strict: true,
  verbose: true,
});
