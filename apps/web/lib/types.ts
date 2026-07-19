export interface SourceViewModel {
  id: string;
  name: string;
  agency: string;
  sourceType: string;
  adapterVersion: string;
  healthStatus: string;
  enabled: boolean;
  crawlPolicy: {
    intervalMinutes: number;
    requestsPerMinute: number;
    timeoutMs: number;
  };
  knownLimitations: string[];
  lastSuccessfulRunAt: string | null;
}

export interface RunLimitation {
  code: string;
  description: string;
  material: boolean;
}

export interface SearchRunViewModel {
  id: string;
  sourceId: string;
  sourceName: string;
  adapterVersion: string;
  startedAt: string;
  completedAt: string | null;
  status: string;
  resultCountCaptured: number;
  documentsDiscovered: number;
  documentsCaptured: number;
  coverage: string;
  limitations: RunLimitation[];
  failureEvidence: Record<string, unknown> | null;
}

export interface FieldDifferenceViewModel {
  field: string;
  previousValue: unknown;
  currentValue: unknown;
}

export interface ChangeViewModel {
  id: string;
  recordId: string;
  naturalKey: string;
  recordType: string;
  previousObservationId: string | null;
  currentObservationId: string;
  changeType: string;
  materiality: string;
  differences: FieldDifferenceViewModel[];
  detectedAt: string;
  provenanceUrl: string;
}

export interface SessionUser {
  displayName: string | null;
  role: string;
}
