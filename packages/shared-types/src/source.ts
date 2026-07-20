import { z } from "zod";

export const CrawlPolicySchema = z.object({
  intervalMinutes: z.number().int().min(60),
  requestsPerMinute: z.number().int().min(1).max(30),
  timeoutMs: z.number().int().min(1_000).max(120_000),
}).strict();

const CommonSourceFields = {
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  name: z.string().min(1),
  agency: z.string().min(1),
  baseUrl: z.string().url(),
  adapterVersion: z.string().min(1),
  enabled: z.boolean(),
  accessLevel: z.enum(["public", "registration", "paid", "restricted"]),
  healthStatus: z.enum(["healthy", "degraded", "blocked", "disabled"]),
  crawlPolicy: CrawlPolicySchema,
  knownLimitations: z.array(z.string()),
};

const CivicPlusSourceFields = {
  ...CommonSourceFields,
  feedUrl: z.string().url().nullable(),
  adapterId: z.literal("civicplus-agenda-rss"),
};

export const AgendaSourceSchema = z.object({
  ...CivicPlusSourceFields,
  sourceType: z.literal("agenda"),
}).strict();

export const DocumentLibrarySourceSchema = z.object({
  ...CivicPlusSourceFields,
  sourceType: z.literal("document_library"),
}).strict();

export const ParcelExportSourceSchema = z.object({
  ...CommonSourceFields,
  sourceType: z.literal("parcel_export"),
  feedUrl: z.null(),
  metadataUrl: z.string().url(),
  adapterId: z.literal("humboldt-lis-dbf"),
}).strict();

export const SourceSchema = z.discriminatedUnion("sourceType", [
  AgendaSourceSchema,
  DocumentLibrarySourceSchema,
  ParcelExportSourceSchema,
]);

export type CrawlPolicy = z.infer<typeof CrawlPolicySchema>;
export type AgendaSource = z.infer<typeof AgendaSourceSchema>;
export type DocumentLibrarySource = z.infer<typeof DocumentLibrarySourceSchema>;
export type ParcelExportSource = z.infer<typeof ParcelExportSourceSchema>;
export type Source = z.infer<typeof SourceSchema>;