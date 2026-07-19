import type { FastifyInstance } from "fastify";
import { requirePermission } from "@records-watch/auth";
import {
  authenticateRequest,
  type ApiDependencies,
} from "../app.js";

export function registerChangeRoutes(
  app: FastifyInstance,
  dependencies: ApiDependencies,
): void {
  app.get("/api/changes", async (request) => {
    const principal = await authenticateRequest(request, dependencies.verifier);
    requirePermission(principal, "change:read");
    return dependencies.repository.listChanges(principal);
  });
}
