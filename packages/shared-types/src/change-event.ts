import { z } from "zod";

export const FieldDifferenceSchema = z.object({
  field: z.string().min(1),
  previousValue: z.unknown(),
  currentValue: z.unknown(),
});

export const ChangeEventSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  recordId: z.string().uuid(),
  previousObservationId: z.string().uuid().nullable(),
  currentObservationId: z.string().uuid(),
  changeType: z.enum([
    "new_record",
    "field_changed",
    "status_changed",
    "attachment_added",
    "document_replaced",
    "not_returned",
    "coverage_reduced",
  ]),
  materiality: z.enum(["informational", "notable", "high"]),
  differences: z.array(FieldDifferenceSchema),
  detectedAt: z.string().datetime({ offset: true }),
});

export type FieldDifference = z.infer<typeof FieldDifferenceSchema>;
export type ChangeEvent = z.infer<typeof ChangeEventSchema>;
