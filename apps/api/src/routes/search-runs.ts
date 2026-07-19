import type { FastifyInstance } from "fastify";
import { requirePermission } from "@records-watch/auth";
import {
  authenticateRequest,
  type ApiDependencies,
} from "../app.js";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function registerSearchRunRoutes(
  app: FastifyInstance,
  dependencies: ApiDependencies,
): void {
  app.get("/api/search-runs", async (request) => {
    const principal = await authenticateRequest(request, dependencies.verifier);
    requirePermission(principal, "run:read");
    return dependencies.repository.listSearchRuns(principal);
  });

  app.get<{ Params: { id: string } }>(
    "/api/search-runs/:id",
    async (request, reply) => {
      const principal = await authenticateRequest(request, dependencies.verifier);
      requirePermission(principal, "run:read");
      if (!uuidPattern.test(request.params.id)) {
        return reply.status(404).send({ error: "search run not found" });
      }
      const run = await dependencies.repository.getSearchRun(
        principal,
        request.params.id,
      );
      return run ?? reply.status(404).send({ error: "search run not found" });
    },
  );
}
