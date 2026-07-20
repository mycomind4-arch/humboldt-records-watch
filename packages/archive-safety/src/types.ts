export interface ArchiveLimits {
  maxArchiveBytes: number;
  maxExtractedBytes: number;
  maxEntries: number;
  maxEntryBytes: number;
}

export interface ZipEntryEvidence {
  name: string;
  compressedBytes: number;
  uncompressedBytes: number;
}

export interface ZipInspection {
  entries: ZipEntryEvidence[];
  selectedDbf: string;
  totalUncompressedBytes: number;
}

export interface ExtractedEntry {
  name: string;
  path: string;
  bytes: number;
}
