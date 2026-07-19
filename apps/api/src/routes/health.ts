import type { FastifyInstance } from "fastify";
import type { ApiDependencies } from "../app.js";

export function registerHealthRoutes(
  app: FastifyInstance,
  dependencies: ApiDependencies,
): void {
  app.get("/health/live", async () => ({ status: "ok" }));
  app.get("/health/ready", async (_request, reply) => {
    const ready = await dependencies.repository.isReady();
    return reply.status(ready ? 200 : 503).send({
      status: ready ? "ready" : "not_ready",
    });
  });
}
