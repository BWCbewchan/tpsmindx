import nextEnv from '@next/env'
import pg from 'pg'
import { syncTeacherSheets } from '../lib/sync-teacher-sheets.ts'

nextEnv.loadEnvConfig(process.cwd(), true)
const env = process.env
const pool = new pg.Pool({
  connectionString: env.DATABASE_URL || undefined,
  host: env.DB_HOST,
  port: Number(env.DB_PORT || 5432),
  database: env.DB_NAME,
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  ssl: { rejectUnauthorized: env.DB_SSL_REJECT_UNAUTHORIZED === 'true' },
  connectionTimeoutMillis: 20000,
})
try {
  await syncTeacherSheets(pool)
} finally {
  await pool.end()
}
