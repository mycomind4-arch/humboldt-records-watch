import type {
  CoverageClassification,
  RawObservation,
  SearchLimitation,
  SearchRunStatus,
} from "@records-watch/shared-types";

export interface SearchInput {
  sourceId: string;
  feedUrl: string;
  requestedParameters: Record<string, unknown>;
}

export interface AcquisitionContext {
  fetch: typeof globalThis.fetch;
  now: () => Date;
  timeoutMs: number;
}

export type DocumentKind = "agenda" | "packet" | "minutes" | "staff_report" | "attachment";

export interface DocumentReference {
  url: string;
  kind: DocumentKind;
  label: string;
}

export interface CapturedObject {
  sourceUrl: string;
  sourceFilename: string | null;
  contentType: string | null;
  body: Uint8Array;
}

export type AgendaRecordStatus = "scheduled" | "amended" | "completed" | "cancelled" | "unknown";

export interface DiscoveredAgendaItem {
  externalId: string;
  naturalKey: string;
  sourceUrl: string;
  title: string;
  descriptionText: string;
  publishedAt: string;
  publishedText: string;
  meetingBody: string;
  meetingDate: string;
  datePrecision: "day";
  status: AgendaRecordStatus;
  documents: DocumentReference[];
}

export interface DiscoveryIssue {
  code: "malformed_item" | "blocked_external_link" | "invalid_timestamp";
  message: string;
  itemIndex: number | null;
}

export interface SearchRunEvidence {
  structureValid: boolean;
  resultCountReported: number | null;
  resultCountCaptured: number;
  pagesExpected: number | null;
  pagesRetrieved: number;
  documentsDiscovered: number;
  documentsCaptured: number;
  issues: DiscoveryIssue[];
}

export interface CoverageAssessment {
  status: SearchRunStatus;
  coverage: CoverageClassification;
  limitations: SearchLimitation[];
}

export interface DiscoveryResult {
  rawBody: string;
  contentType: string | null;
  items: DiscoveredAgendaItem[];
  issues: DiscoveryIssue[];
  evidence: SearchRunEvidence;
  assessment: CoverageAssessment;
}

export interface StructureValidation {
  valid: boolean;
  status: "valid" | "source_changed";
  reason: string | null;
}

export interface NormalizedRecordInput {
  recordType: "agenda_item";
  externalId: string;
  naturalKey: string;
  sourceUrl: string;
  parserVersion: string;
  normalizedData: {
    title: string;
    descriptionText: string;
    publishedAt: string;
    publishedText: string;
    meetingBody: string;
    meetingDate: string;
    datePrecision: "day";
    status: AgendaRecordStatus;
    documentUrls: string[];
    documents: DocumentReference[];
  };
  normalizedHash: string;
}

export interface SourceAdapter {
  discover(input: SearchInput, context: AcquisitionContext): Promise<DiscoveryResult>;
  fetchDocument(ref: DocumentReference, context: AcquisitionContext): Promise<CapturedObject>;
  normalize(observation: RawObservation): Promise<NormalizedRecordInput[]>;
  describeCoverage(run: SearchRunEvidence): CoverageAssessment;
  validateStructure(sample: RawObservation): StructureValidation;
}
