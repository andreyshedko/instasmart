let appPromise = null;

async function getApp() {
  if (!appPromise) {
    appPromise = (async () => {
      const { createPool, initDb } = await import("../server/db.mjs");
      const { createApp, ensureAdmin, ensureVapid } = await import("../server/index.mjs");
      const pool = createPool();
      await initDb(pool);
      await ensureAdmin(
        pool,
        process.env.ADMIN_EMAIL || "admin@lyubopytno.local",
        process.env.ADMIN_PASSWORD || "admin12345",
      );
      const vapid = await ensureVapid(pool);
      return createApp({ pool, vapid });
    })().catch((error) => {
      appPromise = null;
      throw error;
    });
  }
  return appPromise;
}

/** Vercel Serverless Function: all /api/* requests (see vercel.json rewrites). */
export default async function handler(req, res) {
  try {
    const app = await getApp();
    return app(req, res);
  } catch (error) {
    console.error(error);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          error: "Ошибка инициализации сервера",
          ...(process.env.DEBUG_API === "true"
            ? { detail: error instanceof Error ? error.message : String(error) }
            : {}),
        }),
      );
    }
  }
}
