import type { Pool } from "pg";
import Fastify, {
  type FastifyInstance,
  type FastifyRequest,
} from "fastify";
import {
  AuthenticationRequiredError,
  AuthorizationDeniedError,
  PrincipalNotProvisionedError,
  type AccessTokenVerifier,
  type AuthenticatedPrincipal,
} from "@records-watch/auth";
import { appendAuditEvent } from "@records-watch/audit-log";
import { withTenantTransaction } from "@records-watch/database";
import { enqueueJob } from "@records-watch/job-queue";
import { registerChangeRoutes } from "./routes/changes.js";
import { registerHealthRoutes } from "./routes/health.js";
import { registerManualRunRoutes } from "./routes/manual-runs.js";
import { registerSearchRunRoutes } from "./routes/search-runs.js";
import { registerSessionRoutes } from "./routes/session.js";
import { registerSourceRoutes } from "./routes/sources.js";

export interface ApiRepository {
  isReady(): Promise<boolean>;
  listSources(principal: AuthenticatedPrincipal): Promise<unknown[]>;
  listSearchRuns(principal: AuthenticatedPrincipal): Promise<unknown[]>;
  getSearchRun(
    principal: AuthenticatedPrincipal,
    runId: string,
  ): Promise<unknown | null>;
  listChanges(principal: AuthenticatedPrincipal): Promise<unknown[]>;
  enqueueManualRun(
    principal: AuthenticatedPrincipal,
    sourceId: string,
    occurrence: Date,
  ): Promise<{ jobId: string; created: boolean } | null>;
}

export interface ApiDependencies {
  verifier: AccessTokenVerifier;
  repository: ApiRepository;
  now: () => Date;
}

export async function authenticateRequest(
  request: FastifyRequest,
  verifier: AccessTokenVerifier,
): Promise<AuthenticatedPrincipal> {
  const header = request.headers.authorization;
  const match = typeof header === "string" ? /^Bearer\s+(.+)$/i.exec(header) : null;
  const token = match?.[1]?.trim();
  if (!token) throw new AuthenticationRequiredError();
  return verifier.verify(token);
}

export function buildApp(dependencies: ApiDependencies): FastifyInstance {
  const app = Fastify({ logger: false });

  app.setErrorHandler((error, _request, reply) => {
    if (
      error instanceof AuthenticationRequiredError ||
      error instanceof PrincipalNotProvisionedError ||
      error instanceof AuthorizationDeniedError
    ) {
      void reply.status(error.statusCode).send({ error: error.message });
      return;
    }
    void reply.status(500).send({ error: "internal server error" });
  });

  registerHealthRoutes(app, dependencies);
  registerSessionRoutes(app, dependencies);
  registerSourceRoutes(app, dependencies);
  registerSearchRunRoutes(app, dependencies);
  registerChangeRoutes(app, dependencies);
  registerManualRunRoutes(app, dependencies);
  return app;
}

export class PostgresApiRepository implements ApiRepository {
  constructor(private readonly pool: Pool) {}

  async isReady(): Promise<boolean> {
    try {
      await this.pool.query("select 1");
      return true;
    } catch {
      return false;
    }
  }

  listSources(principal: AuthenticatedPrincipal): Promise<unknown[]> {
    return withTenantTransaction(this.pool, principal.tenantId, async (client) => {
      const result = await client.query(
        `select id, name, agency, source_type as "sourceType",
                base_url as "baseUrl", feed_url as "feedUrl",
                adapter_id as "adapterId", adapter_version as "adapterVersion",
                access_level as "accessLevel", health_status as "healthStatus",
                enabled, crawl_policy as "crawlPolicy",
                known_limitations as "knownLimitations",
                last_successful_run_at as "lastSuccessfulRunAt"
           from sources
          order by name`,
      );
      return result.rows;
    });
  }

  listSearchRuns(principal: AuthenticatedPrincipal): Promise<unknown[]> {
    return withTenantTransaction(this.pool, principal.tenantId, async (client) => {
      const result = await client.query(
        `select sr.id, sr.source_id as "sourceId", s.name as "sourceName",
                sr.adapter_version as "adapterVersion", sr.started_at as "startedAt",
                sr.completed_at as "completedAt", sr.status,
                sr.result_count_reported as "resultCountReported",
                sr.result_count_captured as "resultCountCaptured",
                sr.documents_discovered as "documentsDiscovered",
                sr.documents_captured as "documentsCaptured",
                sr.coverage, sr.limitations,
                sr.failure_evidence as "failureEvidence"
           from search_runs sr
           join sources s on s.id = sr.source_id
          order by sr.started_at desc
          limit 250`,
      );
      return result.rows;
    });
  }

  getSearchRun(
    principal: AuthenticatedPrincipal,
    runId: string,
  ): Promise<unknown | null> {
    return withTenantTransaction(this.pool, principal.tenantId, async (client) => {
      const result = await client.query(
        `select sr.*, s.name as source_name
           from search_runs sr
           join sources s on s.id = sr.source_id
          where sr.id = $1`,
        [runId],
      );
      return result.rows[0] ?? null;
    });
  }

  listChanges(principal: AuthenticatedPrincipal): Promise<unknown[]> {
    return withTenantTransaction(this.pool, principal.tenantId, async (client) => {
      const result = await client.query(
        `select ce.id, ce.normalized_record_id as "recordId",
                nr.natural_key as "naturalKey", nr.record_type as "recordType",
                ce.previous_observation_id as "previousObservationId",
                ce.current_observation_id as "currentObservationId",
                ce.change_type as "changeType", ce.materiality,
                ce.differences, ce.detected_at as "detectedAt",
                ro.source_url as "provenanceUrl"
           from change_events ce
           join normalized_records nr on nr.id = ce.normalized_record_id
           join raw_observations ro on ro.id = ce.current_observation_id
          order by ce.detected_at desc
          limit 250`,
      );
      return result.rows;
    });
  }

  enqueueManualRun(
    principal: AuthenticatedPrincipal,
    sourceId: string,
    occurrence: Date,
  ): Promise<{ jobId: string; created: boolean } | null> {
    return withTenantTransaction(this.pool, principal.tenantId, async (client) => {
      const source = await client.query<{ id: string }>(
        "select id from sources where id = $1 and enabled = true",
        [sourceId],
      );
      if (!source.rows[0]) return null;

      const queued = await enqueueJob(client, {
        tenantId: principal.tenantId,
        sourceId,
        queueName: "source-discovery",
        normalizedQuery: { trigger: "manual" },
        intendedFrom: null,
        intendedTo: null,
        scheduleOccurrence: occurrence.toISOString(),
      });
      if (queued.created) {
        await appendAuditEvent(client, {
          tenantId: principal.tenantId,
          actorId: principal.userId,
          action: "source_search_scheduled",
          targetType: "search_job",
          targetId: queued.jobId,
          metadata: { sourceId, trigger: "manual" },
          occurredAt: occurrence,
        });
      }
      return queued;
    });
  }
}
