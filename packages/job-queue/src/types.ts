export type JobStatus = "queued" | "running" | "retrying" | "completed" | "dead_letter" | "cancelled";

export interface ClaimedJob {
  id: string;
  tenantId: string;
  sourceId: string;
  queueName: string;
  normalizedQuery: unknown;
  intendedFrom: Date | null;
  intendedTo: Date | null;
  scheduleOccurrence: Date;
  idempotencyKey: string;
  status: JobStatus;
  attemptCount: number;
  maxAttempts: number;
  availableAt: Date;
  leaseOwner: string | null;
  leaseExpiresAt: Date | null;
  result: unknown;
  failure: unknown;
}

export interface JobState {
  jobId: string;
  status: JobStatus;
  attemptCount: number;
  availableAt: Date;
  leaseOwner: string | null;
  leaseExpiresAt: Date | null;
}
