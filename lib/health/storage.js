import { neon } from '@neondatabase/serverless';
import { readSession, normalizeUsername } from '../mayaviAuth.js';

export async function healthAccess(request) {
  const session = readSession(request);
  const owner = normalizeUsername(process.env.MAYAVI_HEALTH_OWNER || 'admin');
  if (!session || session.role !== 'admin' || session.username !== owner || session.branchScope) return null;
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.NEON_DATABASE_URL || process.env.DATABASE_URL_UNPOOLED;
  if (!url) throw new Error('Database unavailable');
  const sql = neon(url);
  const [user] = await sql`SELECT id, is_active, password_hash IS NOT NULL AS password_set, session_version, coalesce(branch_scope,'') AS scope, role
    FROM mayavi_users WHERE lower(username)=${owner} LIMIT 1`;
  if (!user?.is_active || !user.password_set || user.scope || user.role !== session.role ||
    Number(user.session_version) !== session.sessionVersion) return null;
  return { sql, owner: String(user.id) };
}

// Idempotent migration for the existing Mayavi database. Advisory lock serializes first use.
let migration;
export function migrateHealth(sql) {
  migration ||= sql.transaction([
    sql`SELECT pg_advisory_xact_lock(971432018)`,
    sql`CREATE TABLE IF NOT EXISTS mayavi_health_profiles (
      owner text PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
    )`,
    sql`CREATE TABLE IF NOT EXISTS mayavi_health_records (
      id uuid PRIMARY KEY, owner text NOT NULL, kind text NOT NULL
        CHECK (kind IN ('meal','water','walking','steps','yoga','exercise','weight','food','favourite')),
      entry_date date, data jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
      CHECK ((entry_date IS NULL) = (kind IN ('food','favourite')))
    )`,
    sql`ALTER TABLE mayavi_health_records ADD COLUMN IF NOT EXISTS photo text,
      ADD COLUMN IF NOT EXISTS photo_hash text`,
    sql`CREATE UNIQUE INDEX IF NOT EXISTS mayavi_health_unique_photo
      ON mayavi_health_records(owner, photo_hash) WHERE photo_hash IS NOT NULL`,
    sql`CREATE INDEX IF NOT EXISTS mayavi_health_owner_dates ON mayavi_health_records(owner, entry_date, kind)`,
    sql`CREATE UNIQUE INDEX IF NOT EXISTS mayavi_health_daily_weight ON mayavi_health_records(owner, entry_date) WHERE kind='weight'`,
  ]).catch(error => {
    migration = undefined;
    throw error;
  });
  return migration;
}
export const rowFields = 'id, kind, entry_date::text AS date, created_at AS "createdAt", photo_hash IS NOT NULL AS "hasPhoto", data';

export function readDays(sql, owner, start, end) {
  return sql.query(`SELECT ${rowFields} FROM mayavi_health_records
    WHERE owner=$1 AND entry_date BETWEEN $2::date AND $3::date ORDER BY entry_date, created_at, id`, [owner, start, end]);
}
