import { z } from "zod";

export const CrawlPolicySchema = z.object({
  intervalMinutes: z.number().int().min(60),
  requestsPerMinute: z.number().int().min(1).max(30),
  timeoutMs: z.number().int().min(1_000).max(120_000),
});

export const SourceSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  name: z.string().min(1),
  agency: z.string().min(1),
  sourceType: z.enum(["agenda", "document_library"]),
  baseUrl: z.string().url(),
  feedUrl: z.string().url().nullable(),
  adapterId: z.literal("civicplus-agenda-rss"),
  adapterVersion: z.string().min(1),
  enabled: z.boolean(),
  accessLevel: z.enum(["public", "registration", "paid", "restricted"]),
  healthStatus: z.enum(["healthy", "degraded", "blocked", "disabled"]),
  crawlPolicy: CrawlPolicySchema,
  knownLimitations: z.array(z.string()),
});

export type CrawlPolicy = z.infer<typeof CrawlPolicySchema>;
export type Source = z.infer<typeof SourceSchema>;
