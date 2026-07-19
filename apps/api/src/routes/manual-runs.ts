import type { FastifyInstance } from "fastify";
import { requirePermission } from "@records-watch/auth";
import {
  authenticateRequest,
  type ApiDependencies,
} from "../app.js";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function hourlyOccurrence(now: Date): Date {
  const occurrence = new Date(now);
  occurrence.setUTCMinutes(0, 0, 0);
  return occurrence;
}

export function registerManualRunRoutes(
  app: FastifyInstance,
  dependencies: ApiDependencies,
): void {
  app.post<{ Params: { id: string } }>(
    "/api/sources/:id/run",
    async (request, reply) => {
      const principal = await authenticateRequest(request, dependencies.verifier);
      requirePermission(principal, "source:run");
      if (!uuidPattern.test(request.params.id)) {
        return reply.status(404).send({ error: "source not found" });
      }
      const queued = await dependencies.repository.enqueueManualRun(
        principal,
        request.params.id,
        hourlyOccurrence(dependencies.now()),
      );
      if (!queued) return reply.status(404).send({ error: "source not found" });
      return reply.status(202).send({
        jobId: queued.jobId,
        created: queued.created,
        status: "queued",
      });
    },
  );
}
