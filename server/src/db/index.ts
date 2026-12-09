import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import pg from 'pg';
import { PGlite } from '@electric-sql/pglite';
import { config, ROOT_DIR } from '../config.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface QueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount?: number | null;
}

export interface DbClient {
  driver: 'postgres' | 'pglite';
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
  close(): Promise<void>;
}

let dbInstance: DbClient | null = null;

async function applySchema(client: DbClient): Promise<void> {
  const distSchema = path.resolve(__dirname, 'schema.sql');
  const srcSchema = path.resolve(ROOT_DIR, 'server/src/db/schema.sql');
  const schemaPath = fs.existsSync(distSchema) ? distSchema : srcSchema;
  const schemaSql = fs.readFileSync(schemaPath, 'utf-8');
  const statements = schemaSql
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);

  for (const stmt of statements) {
    await client.query(stmt);
  }
}

export async function getDb(): Promise<DbClient> {
  if (dbInstance) {
    return dbInstance;
  }

  if (config.databaseUrl) {
    const useSsl =
      config.databaseUrl.includes('sslmode=require') ||
      config.databaseUrl.includes('neon.tech') ||
      config.databaseUrl.includes('supabase.co') ||
      config.databaseUrl.includes('render.com');

    const pool = new pg.Pool({
      connectionString: config.databaseUrl,
      ssl: useSsl ? { rejectUnauthorized: false } : undefined,
    });

    await pool.query('SELECT 1');

    const client: DbClient = {
      driver: 'postgres',
      async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
        const res = await pool.query(sql, params);
        return { rows: res.rows as T[], rowCount: res.rowCount };
      },
      async close() {
        await pool.end();
        dbInstance = null;
      },
    };

    await applySchema(client);
    dbInstance = client;
    console.log('[DB] Connected to PostgreSQL via DATABASE_URL');
    return dbInstance;
  }

  fs.mkdirSync(config.pgliteDataDir, { recursive: true });
  const pglite = new PGlite(config.pgliteDataDir);
  await pglite.waitReady;

  const client: DbClient = {
    driver: 'pglite',
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
      const res = await pglite.query<T>(sql, params);
      return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
    },
    async close() {
      await pglite.close();
      dbInstance = null;
    },
  };

  await applySchema(client);
  dbInstance = client;
  console.log(`[DB] Connected to embedded PostgreSQL (PGlite) at ${config.pgliteDataDir}`);
  return dbInstance;
}
