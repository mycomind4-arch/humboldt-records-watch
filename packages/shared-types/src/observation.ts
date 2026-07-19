import { z } from "zod";

const Sha256Schema = z.string().regex(/^[a-f0-9]{64}$/);

export const RawObservationSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  sourceId: z.string().uuid(),
  searchRunId: z.string().uuid(),
  externalId: z.string().min(1).nullable(),
  sourceUrl: z.string().url(),
  retrievedAt: z.string().datetime({ offset: true }),
  rawStorageKey: z.string().min(1),
  rawSha256: Sha256Schema,
  responseMetadata: z.record(z.string(), z.unknown()),
  parserVersion: z.string().min(1),
});

export const NormalizedAgendaRecordSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  sourceId: z.string().uuid(),
  naturalKey: z.string().min(1),
  currentObservationId: z.string().uuid(),
  title: z.string().min(1),
  meetingBody: z.string().min(1),
  meetingDate: z.string().date(),
  datePrecision: z.literal("day"),
  status: z.enum(["scheduled", "amended", "completed", "cancelled", "unknown"]),
  sourceUrl: z.string().url(),
  documentUrls: z.array(z.string().url()),
  normalizedHash: Sha256Schema,
  firstObservedAt: z.string().datetime({ offset: true }),
  lastObservedAt: z.string().datetime({ offset: true }),
});

export type RawObservation = z.infer<typeof RawObservationSchema>;
export type NormalizedAgendaRecord = z.infer<typeof NormalizedAgendaRecordSchema>;
