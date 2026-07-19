import type { FastifyInstance } from "fastify";
import { requirePermission } from "@records-watch/auth";
import {
  authenticateRequest,
  type ApiDependencies,
} from "../app.js";

export function registerSourceRoutes(
  app: FastifyInstance,
  dependencies: ApiDependencies,
): void {
  app.get("/api/sources", async (request) => {
    const principal = await authenticateRequest(request, dependencies.verifier);
    requirePermission(principal, "source:read");
    return dependencies.repository.listSources(principal);
  });
}
