import type { FastifyInstance } from "fastify";
import {
  authenticateRequest,
  type ApiDependencies,
} from "../app.js";

export function registerSessionRoutes(
  app: FastifyInstance,
  dependencies: ApiDependencies,
): void {
  app.get("/api/session", async (request) => {
    const principal = await authenticateRequest(request, dependencies.verifier);
    return {
      subject: principal.subject,
      tenantId: principal.tenantId,
      role: principal.role,
      email: principal.email,
      displayName: principal.displayName,
    };
  });
}
