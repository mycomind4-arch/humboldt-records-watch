import type { PoolClient } from "pg";
import type { Source } from "@records-watch/shared-types";
import { getSourceByName, upsertSource } from "./repository.js";

export const HUMBOLDT_ZONING_SOURCE_NAME = "Humboldt Zoning Administrator Agenda Center";

export const humboldtZoningAgendaSource = {
  name: HUMBOLDT_ZONING_SOURCE_NAME,
  agency: "Humboldt County Planning and Building Department",
  sourceType: "agenda",
  baseUrl: "https://humboldtgov.org/AgendaCenter",
  feedUrl: "https://humboldtgov.org/RSSFeed.aspx?CID=Zoning-Administrator-22&ModID=65",
  adapterId: "civicplus-agenda-rss",
  adapterVersion: "1.0.0",
  accessLevel: "public",
  healthStatus: "healthy",
  enabled: true,
  crawlPolicy: {
    intervalMinutes: 60,
    requestsPerMinute: 2,
    timeoutMs: 30000,
  },
  knownLimitations: [
    "The feed may expose agenda metadata before every linked attachment is available.",
    "A completed feed check does not prove that no county record exists outside this source.",
  ],
} satisfies Omit<Source, "id" | "tenantId">;

export async function seedHumboldtAgendaSource(client: PoolClient, tenantId: string): Promise<Source> {
  const existing = await getSourceByName(client, tenantId, HUMBOLDT_ZONING_SOURCE_NAME);
  if (existing) return existing;
  return upsertSource(client, { tenantId, ...humboldtZoningAgendaSource });
}
