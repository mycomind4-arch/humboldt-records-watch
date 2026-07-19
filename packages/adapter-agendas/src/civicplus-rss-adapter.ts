import { createHash } from "node:crypto";
import { XMLParser } from "fast-xml-parser";
import type { RawObservation } from "@records-watch/shared-types";
import type {
  AcquisitionContext,
  CapturedObject,
  CoverageAssessment,
  DiscoveredAgendaItem,
  DiscoveryIssue,
  DiscoveryResult,
  DocumentReference,
  NormalizedRecordInput,
  SearchInput,
  SearchRunEvidence,
  SourceAdapter,
  StructureValidation,
} from "@records-watch/source-contracts";
import { assertAllowedSourceUrl, parseCivicPlusDescription } from "./civicplus-html-parser.js";

export const CIVICPLUS_ADAPTER_VERSION = "1.0.0";

interface RssItem {
  guid?: string | { "#text"?: string };
  link?: string;
  title?: string;
  description?: string;
  pubDate?: string;
}

interface ParsedFeed {
  rss?: {
    channel?: {
      title?: string;
      item?: RssItem | RssItem[];
    };
  };
}

const parser = new XMLParser({
  ignoreAttributes: false,
  processEntities: false,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  isArray: (_name, jpath) => jpath === "rss.channel.item",
});

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`)
      .join(",")}}`;
  }
  if (typeof value === "number" && !Number.isFinite(value)) throw new Error("non-finite value in normalized record");
  return JSON.stringify(value);
}

function sha256(value: unknown): string {
  return createHash("sha256").update(stableStringify(value), "utf8").digest("hex");
}

function guidText(value: RssItem["guid"]): string | null {
  if (typeof value === "string") return value.trim() || null;
  if (value && typeof value === "object" && typeof value["#text"] === "string") {
    return value["#text"].trim() || null;
  }
  return null;
}

function parseFeed(rawBody: string): ParsedFeed {
  return parser.parse(rawBody) as ParsedFeed;
}

function structureFromBody(rawBody: string): StructureValidation {
  let feed: ParsedFeed;
  try {
    feed = parseFeed(rawBody);
  } catch (error) {
    return { valid: false, status: "source_changed", reason: error instanceof Error ? error.message : "Invalid XML" };
  }
  if (!feed.rss?.channel || typeof feed.rss.channel.title !== "string") {
    return { valid: false, status: "source_changed", reason: "RSS channel title is missing" };
  }
  if (!("item" in feed.rss.channel)) {
    return { valid: false, status: "source_changed", reason: "RSS channel item collection is missing" };
  }
  if (!Array.isArray(feed.rss.channel.item)) {
    return { valid: false, status: "source_changed", reason: "RSS item collection is not an array" };
  }
  return { valid: true, status: "valid", reason: null };
}

function meetingDateFrom(item: RssItem, publishedAt: string): string {
  const combined = `${item.title ?? ""} ${item.description ?? ""}`;
  const iso = combined.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const written = combined.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),\s+(20\d{2})\b/i);
  if (written) {
    const parsed = new Date(`${written[1]} ${written[2]}, ${written[3]} 12:00:00 UTC`);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  }
  return publishedAt.slice(0, 10);
}

function statusFromTitle(title: string): DiscoveredAgendaItem["status"] {
  const normalized = title.toLowerCase();
  if (normalized.includes("cancel")) return "cancelled";
  if (normalized.includes("amend")) return "amended";
  if (normalized.includes("minute")) return "completed";
  return "scheduled";
}

function parseItems(feed: ParsedFeed): { items: DiscoveredAgendaItem[]; issues: DiscoveryIssue[] } {
  const channel = feed.rss!.channel!;
  const rawItems = channel.item as RssItem[];
  const items = new Map<string, DiscoveredAgendaItem>();
  const issues: DiscoveryIssue[] = [];

  rawItems.forEach((item, itemIndex) => {
    const guid = guidText(item.guid);
    let sourceUrl: URL | null = null;
    if (typeof item.link === "string" && item.link.trim()) {
      try {
        sourceUrl = assertAllowedSourceUrl(item.link.trim());
      } catch (error) {
        issues.push({ code: "malformed_item", message: error instanceof Error ? error.message : "Invalid item link", itemIndex });
        return;
      }
    }
    if (!guid && !sourceUrl) {
      issues.push({ code: "malformed_item", message: "RSS item has neither a GUID nor a stable link", itemIndex });
      return;
    }
    const title = typeof item.title === "string" ? item.title.trim() : "";
    const publishedText = typeof item.pubDate === "string" ? item.pubDate.trim() : "";
    const publishedDate = new Date(publishedText);
    if (!title || !publishedText || Number.isNaN(publishedDate.getTime())) {
      issues.push({
        code: !publishedText || Number.isNaN(publishedDate.getTime()) ? "invalid_timestamp" : "malformed_item",
        message: !title ? "RSS item title is missing" : "RSS item publication timestamp is invalid",
        itemIndex,
      });
      return;
    }
    const publishedAt = publishedDate.toISOString();
    const parsedDescription = parseCivicPlusDescription(typeof item.description === "string" ? item.description : "", itemIndex);
    issues.push(...parsedDescription.issues);
    const externalId = guid ?? sourceUrl!.href;
    const naturalKey = guid ? `civicplus:guid:${guid}` : `civicplus:url:${sourceUrl!.href}`;
    const record: DiscoveredAgendaItem = {
      externalId,
      naturalKey,
      sourceUrl: sourceUrl?.href ?? assertAllowedSourceUrl(externalId).href,
      title,
      descriptionText: parsedDescription.text,
      publishedAt,
      publishedText,
      meetingBody: channel.title!.trim(),
      meetingDate: meetingDateFrom(item, publishedAt),
      datePrecision: "day",
      status: statusFromTitle(title),
      documents: parsedDescription.documents,
    };
    if (!items.has(naturalKey)) items.set(naturalKey, record);
  });

  return { items: [...items.values()], issues };
}

function metadataItems(observation: RawObservation): DiscoveredAgendaItem[] {
  const value = observation.responseMetadata.discoveryItems;
  if (!Array.isArray(value)) throw new Error("observation metadata does not contain discoveryItems");
  return value as DiscoveredAgendaItem[];
}

export class CivicPlusRssAdapter implements SourceAdapter {
  describeCoverage(run: SearchRunEvidence): CoverageAssessment {
    if (!run.structureValid) {
      return {
        status: "source_changed",
        coverage: "failed",
        limitations: [{ code: "source_structure_changed", description: "Required CivicPlus RSS structure was not present.", material: true }],
      };
    }
    if (run.issues.length > 0) {
      return {
        status: "completed_with_gaps",
        coverage: "partial",
        limitations: run.issues.map((issue) => ({ code: issue.code, description: issue.message, material: true })),
      };
    }
    if (run.resultCountCaptured === 0) {
      return { status: "no_results", coverage: "complete", limitations: [] };
    }
    return { status: "completed", coverage: "complete", limitations: [] };
  }

  validateStructure(sample: RawObservation): StructureValidation {
    const rawBody = sample.responseMetadata.rawBody;
    if (typeof rawBody !== "string") {
      return { valid: false, status: "source_changed", reason: "Observation metadata is missing rawBody" };
    }
    return structureFromBody(rawBody);
  }

  async discover(input: SearchInput, context: AcquisitionContext): Promise<DiscoveryResult> {
    const feedUrl = assertAllowedSourceUrl(input.feedUrl);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), context.timeoutMs);
    let response: Response;
    try {
      response = await context.fetch(feedUrl, {
        method: "GET",
        headers: { accept: "application/rss+xml, application/xml;q=0.9, text/xml;q=0.8" },
        signal: controller.signal,
        redirect: "error",
      });
    } finally {
      clearTimeout(timeout);
    }
    if (!response.ok) throw new Error(`Agenda feed returned HTTP ${response.status}`);
    const rawBody = await response.text();
    const structure = structureFromBody(rawBody);
    if (!structure.valid) {
      const evidence: SearchRunEvidence = {
        structureValid: false,
        resultCountReported: null,
        resultCountCaptured: 0,
        pagesExpected: 1,
        pagesRetrieved: 1,
        documentsDiscovered: 0,
        documentsCaptured: 0,
        issues: [],
      };
      return {
        rawBody,
        contentType: response.headers.get("content-type"),
        items: [],
        issues: [],
        evidence,
        assessment: this.describeCoverage(evidence),
      };
    }
    const parsed = parseItems(parseFeed(rawBody));
    const evidence: SearchRunEvidence = {
      structureValid: true,
      resultCountReported: null,
      resultCountCaptured: parsed.items.length,
      pagesExpected: 1,
      pagesRetrieved: 1,
      documentsDiscovered: parsed.items.reduce((count, item) => count + item.documents.length, 0),
      documentsCaptured: 0,
      issues: parsed.issues,
    };
    return {
      rawBody,
      contentType: response.headers.get("content-type"),
      items: parsed.items,
      issues: parsed.issues,
      evidence,
      assessment: this.describeCoverage(evidence),
    };
  }

  async fetchDocument(ref: DocumentReference, context: AcquisitionContext): Promise<CapturedObject> {
    const url = assertAllowedSourceUrl(ref.url);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), context.timeoutMs);
    let response: Response;
    try {
      response = await context.fetch(url, { method: "GET", signal: controller.signal, redirect: "error" });
    } finally {
      clearTimeout(timeout);
    }
    if (!response.ok) throw new Error(`Agenda document returned HTTP ${response.status}`);
    return {
      sourceUrl: url.href,
      sourceFilename: url.pathname.split("/").filter(Boolean).at(-1) ?? null,
      contentType: response.headers.get("content-type"),
      body: new Uint8Array(await response.arrayBuffer()),
    };
  }

  async normalize(observation: RawObservation): Promise<NormalizedRecordInput[]> {
    return metadataItems(observation).map((item) => {
      const normalizedData: NormalizedRecordInput["normalizedData"] = {
        title: item.title,
        descriptionText: item.descriptionText,
        publishedAt: item.publishedAt,
        publishedText: item.publishedText,
        meetingBody: item.meetingBody,
        meetingDate: item.meetingDate,
        datePrecision: item.datePrecision,
        status: item.status,
        documentUrls: item.documents.map((document) => document.url).sort(),
        documents: [...item.documents].sort((left, right) => left.url.localeCompare(right.url)),
      };
      return {
        recordType: "agenda_item",
        externalId: item.externalId,
        naturalKey: item.naturalKey,
        sourceUrl: item.sourceUrl,
        parserVersion: observation.parserVersion,
        normalizedData,
        normalizedHash: sha256(normalizedData),
      };
    });
  }
}
