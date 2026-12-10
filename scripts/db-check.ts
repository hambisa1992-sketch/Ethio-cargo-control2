import { Pool } from 'pg';

const required = ['SQL_HOST', 'SQL_USER', 'SQL_PASSWORD', 'SQL_DB_NAME'] as const;
const missing = required.filter((key) => !process.env[key]);

if (missing.length > 0) {
  console.error('Database check not run. Missing environment variables:', missing.join(', '));
  process.exit(1);
}

const pool = new Pool({
  host: process.env.SQL_HOST,
  user: process.env.SQL_USER,
  password: process.env.SQL_PASSWORD,
  database: process.env.SQL_DB_NAME,
  port: Number(process.env.SQL_PORT ?? 5432),
  max: 1,
  connectionTimeoutMillis: 10000,
  idleTimeoutMillis: 1000,
});

try {
  // Read-only identity check: confirms authentication and the selected database.
  const identity = await pool.query(
    'SELECT current_database() AS database_name, current_user AS database_user'
  );

  // Read-only inventory: list existing public tables without inspecting row data.
  const inventory = await pool.query(
    `SELECT table_name
       FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_type = 'BASE TABLE'
      ORDER BY table_name`
  );

  const tableNames = inventory.rows.map((row) => String(row.table_name));
  const migrationTablePresent = tableNames.includes('__drizzle_migrations');

  console.log(JSON.stringify({
    status: 'connected',
    database: identity.rows[0]?.database_name,
    authenticated: true,
    publicTableCount: tableNames.length,
    publicTables: tableNames,
    drizzleMigrationTablePresent: migrationTablePresent,
    changesMade: false,
  }, null, 2));
} catch (error) {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? 'UNKNOWN')
      : 'UNKNOWN';
  console.error(JSON.stringify({
    status: 'connection_check_failed',
    errorCode: code,
    message: 'Read-only database check failed. No database changes were attempted.',
  }, null, 2));
  process.exitCode = 1;
} finally {
  await pool.end();
}
