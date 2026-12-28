import pg from "pg";

const { Pool } = pg;

export function createPool(
  databaseUrl =
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.POSTGRES_PRISMA_URL ||
    "postgres://localhost/lyubopytno",
) {
  const local = /localhost|127\.0\.0\.1/.test(databaseUrl);
  return new Pool({
    connectionString: databaseUrl,
    max: 5,
    ...(local ? {} : { ssl: { rejectUnauthorized: false } }),
  });
}

export async function initDb(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id bigserial PRIMARY KEY,
      email text UNIQUE NOT NULL,
      password_hash text NOT NULL,
      role text NOT NULL DEFAULT 'user',
      github_id bigint,
      github_login text,
      email_verified boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE users ADD COLUMN IF NOT EXISTS github_id bigint;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS github_login text;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT false;
    CREATE TABLE IF NOT EXISTS email_tokens (
      token_hash text PRIMARY KEY,
      user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type text NOT NULL,
      expires_at timestamptz NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE users ADD COLUMN IF NOT EXISTS oauth_provider text;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS oauth_subject text;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS oauth_name text;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS oauth_avatar text;
    CREATE UNIQUE INDEX IF NOT EXISTS users_github_id_idx ON users (github_id) WHERE github_id IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS users_oauth_idx ON users (oauth_provider, oauth_subject) WHERE oauth_provider IS NOT NULL AND oauth_subject IS NOT NULL;
    CREATE TABLE IF NOT EXISTS oauth_states (
      state_hash text PRIMARY KEY,
      provider text NOT NULL,
      redirect text NOT NULL,
      code_verifier text,
      expires_at timestamptz NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE oauth_states ADD COLUMN IF NOT EXISTS code_verifier text;
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash text PRIMARY KEY,
      user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at timestamptz NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS profiles (
      user_id bigint PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      data jsonb NOT NULL,
      revision integer NOT NULL DEFAULT 1,
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS cards (
      id text PRIMARY KEY,
      data jsonb NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now(),
      updated_by bigint REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE TABLE IF NOT EXISTS deleted_cards (
      id text PRIMARY KEY,
      deleted_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS feed_sources (
      id text PRIMARY KEY,
      data jsonb NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS ingest_runs (
      id bigserial PRIMARY KEY,
      started_at timestamptz NOT NULL DEFAULT now(),
      finished_at timestamptz,
      status text NOT NULL DEFAULT 'ok',
      added integer NOT NULL DEFAULT 0,
      pending integer NOT NULL DEFAULT 0,
      rejected integer NOT NULL DEFAULT 0,
      details jsonb
    );
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id bigserial PRIMARY KEY,
      endpoint text UNIQUE NOT NULL,
      subscription jsonb NOT NULL,
      user_id bigint REFERENCES users(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS client_errors (
      id bigserial PRIMARY KEY,
      message text NOT NULL,
      stack text,
      url text,
      user_agent text,
      context jsonb,
      user_id bigint REFERENCES users(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS settings (
      key text PRIMARY KEY,
      value text NOT NULL
    );
    CREATE TABLE IF NOT EXISTS rate_limits (
      key text PRIMARY KEY,
      window_start timestamptz NOT NULL DEFAULT now(),
      count integer NOT NULL DEFAULT 1
    );
  `);
}
