import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

export function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return salt + ":" + hash;
}

export function verifyPassword(password, stored) {
  const [salt, hash] = String(stored).split(":");
  if (!salt || !hash) return false;
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

export function createToken() {
  return randomBytes(32).toString("hex");
}

export function hashToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

const SESSION_DAYS = 30;

export async function createSession(pool, userId) {
  const token = createToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await pool.query(
    "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)",
    [hashToken(token), userId, expires],
  );
  return token;
}

export async function userFromRequest(pool, request) {
  const header = request.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return null;
  const result = await pool.query(
    `SELECT u.id, u.email, u.role, u.oauth_provider, u.oauth_name, s.token_hash
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [hashToken(token)],
  );
  return result.rows[0] ?? null;
}

export function requireAuth(pool, role) {
  return async (req, res, next) => {
    try {
      const user = await userFromRequest(pool, req);
      if (!user) return res.status(401).json({ error: "Требуется вход" });
      if (role && user.role !== role)
        return res.status(403).json({ error: "Недостаточно прав" });
      req.user = user;
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function optionalAuth(pool) {
  return async (req, _res, next) => {
    try {
      req.user = await userFromRequest(pool, req);
    } catch {
      req.user = null;
    }
    next();
  };
}
