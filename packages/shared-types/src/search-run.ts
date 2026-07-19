import { z } from "zod";

export const SearchRunStatusSchema = z.enum([
  "completed",
  "completed_with_gaps",
  "no_results",
  "blocked",
  "rate_limited",
  "authentication_required",
  "payment_required",
  "source_changed",
  "parser_failed",
  "network_failed",
  "cancelled",
]);

export const CoverageClassificationSchema = z.enum([
  "complete",
  "complete_with_limitations",
  "partial",
  "unknown",
  "failed",
]);

export const SearchLimitationSchema = z.object({
  code: z.string().min(1),
  description: z.string().min(1),
  material: z.boolean(),
});

export const SearchRunSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  sourceId: z.string().uuid(),
  adapterVersion: z.string().min(1),
  startedAt: z.string().datetime({ offset: true }),
  completedAt: z.string().datetime({ offset: true }).nullable(),
  status: SearchRunStatusSchema,
  requestedParameters: z.record(z.string(), z.unknown()),
  resultCountReported: z.number().int().nonnegative().nullable(),
  resultCountCaptured: z.number().int().nonnegative(),
  pagesExpected: z.number().int().positive().nullable(),
  pagesRetrieved: z.number().int().nonnegative(),
  documentsDiscovered: z.number().int().nonnegative(),
  documentsCaptured: z.number().int().nonnegative(),
  coverage: CoverageClassificationSchema,
  limitations: z.array(SearchLimitationSchema),
  responseHashes: z.array(z.string().regex(/^[a-f0-9]{64}$/)),
  failureEvidence: z.record(z.string(), z.unknown()).nullable(),
});

export type SearchRunStatus = z.infer<typeof SearchRunStatusSchema>;
export type CoverageClassification = z.infer<typeof CoverageClassificationSchema>;
export type SearchLimitation = z.infer<typeof SearchLimitationSchema>;
export type SearchRun = z.infer<typeof SearchRunSchema>;
