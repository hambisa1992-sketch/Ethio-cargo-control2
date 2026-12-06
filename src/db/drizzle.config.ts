import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';

dotenv.config();

const databaseUrl = process.env.DATABASE_URL;
const sqlHost = process.env.SQL_HOST;
const sqlDbName = process.env.SQL_DB_NAME;
const user = process.env.SQL_ADMIN_USER;
const password = process.env.SQL_ADMIN_PASSWORD;

if (!databaseUrl) {
  if (!sqlHost) throw new Error('Set DATABASE_URL or SQL_HOST.');
  if (!sqlDbName) throw new Error('SQL_DB_NAME must be set when DATABASE_URL is not set.');
  if (!user) throw new Error('SQL_ADMIN_USER must be set when DATABASE_URL is not set.');
  if (!password) throw new Error('SQL_ADMIN_PASSWORD must be set when DATABASE_URL is not set.');
}

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  schemaFilter: ['public'],
  dbCredentials: databaseUrl
    ? { url: databaseUrl, ssl: false }
    : {
        host: sqlHost!,
        user: user!,
        password: password!,
        database: sqlDbName!,
        ssl: false,
      },
  verbose: true,
});
