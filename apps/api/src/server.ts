import { OidcAccessTokenVerifier } from "@records-watch/auth";
import { loadEnv } from "@records-watch/config";
import { createPool, migrate } from "@records-watch/database";
import { buildApp, PostgresApiRepository } from "./app.js";

export async function startServer(): Promise<void> {
  const env = loadEnv(process.env);
  const pool = createPool(env.DATABASE_URL);
  await migrate(pool);
  const app = buildApp({
    verifier: new OidcAccessTokenVerifier(
      pool,
      env.OIDC_ISSUER,
      env.OIDC_AUDIENCE,
      env.OIDC_JWKS_URI,
    ),
    repository: new PostgresApiRepository(pool),
    now: () => new Date(),
  });

  const close = async (): Promise<void> => {
    await app.close();
    await pool.end();
  };
  process.once("SIGINT", () => {
    void close();
  });
  process.once("SIGTERM", () => {
    void close();
  });

  await app.listen({ host: "0.0.0.0", port: env.API_PORT });
}

if (
  process.argv[1]?.endsWith("server.js") ||
  process.argv[1]?.endsWith("server.ts")
) {
  await startServer();
}
