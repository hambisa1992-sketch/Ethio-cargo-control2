import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { apiRouter } from './src/routes/api.ts';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), camera=(), microphone=()');
    next();
  });

  app.use(express.json({ limit: '2mb' }));
  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      return res.status(400).json({ error: 'Malformed JSON request payload.' });
    }
    next(err);
  });

  app.use('/api', apiRouter);

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ETHIO CARGO CONTROL server running on port ${PORT}`);

    // Temporary, read-only production diagnostic. Logs table names only.
    void (async () => {
      let client: import('pg').PoolClient | undefined;
      try {
        const { createPool } = await import('./src/db/index.ts');
        client = await createPool().connect();
        const result = await client.query(
          "SELECT table_name FROM information_schema.tables WHERE table_schema = $1 ORDER BY table_name",
          ['public'],
        );
        console.log('[DB INVENTORY] public tables:', JSON.stringify(result.rows.map((row: { table_name: string }) => row.table_name)));
      } catch (error) {
        const code = (error as { code?: string })?.code ?? 'unknown';
        console.error('[DB INVENTORY] read-only inspection failed; error code:', code);
      } finally {
        client?.release();
      }
    })();
  });
}

startServer().catch((err) => {
  console.error('Server startup error:', err);
  process.exit(1);
});
