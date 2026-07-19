import * as cheerio from "cheerio";
import type { DiscoveryIssue, DocumentKind, DocumentReference } from "@records-watch/source-contracts";

const allowedHostnames = new Set(["humboldtgov.org", "www.humboldtgov.org"]);

export class SourceBoundaryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SourceBoundaryError";
  }
}

export function assertAllowedSourceUrl(value: string): URL {
  const url = new URL(value, "https://humboldtgov.org");
  if (url.protocol !== "https:" || !allowedHostnames.has(url.hostname)) {
    throw new SourceBoundaryError(`Blocked source URL: ${url.href}`);
  }
  url.hash = "";
  return url;
}

function documentKind(label: string, pathname: string): DocumentKind {
  const value = `${label} ${pathname}`.toLowerCase();
  if (value.includes("packet")) return "packet";
  if (value.includes("minute")) return "minutes";
  if (value.includes("staff") || value.includes("report")) return "staff_report";
  if (value.includes("agenda")) return "agenda";
  return "attachment";
}

export interface ParsedDescription {
  text: string;
  documents: DocumentReference[];
  issues: DiscoveryIssue[];
}

export function parseCivicPlusDescription(html: string, itemIndex: number): ParsedDescription {
  const $ = cheerio.load(html, null, false);
  $("script,style,iframe,object,embed").remove();
  const documents = new Map<string, DocumentReference>();
  const issues: DiscoveryIssue[] = [];

  $("a[href]").each((_, element) => {
    const href = $(element).attr("href");
    if (!href) return;
    const label = $(element).text().replace(/\s+/g, " ").trim() || "Attachment";
    try {
      const url = assertAllowedSourceUrl(href);
      documents.set(url.href, {
        url: url.href,
        kind: documentKind(label, url.pathname),
        label,
      });
    } catch (error) {
      issues.push({
        code: "blocked_external_link",
        message: error instanceof Error ? error.message : "Blocked external link",
        itemIndex,
      });
    }
  });

  return {
    text: $.root().text().replace(/\s+/g, " ").trim(),
    documents: [...documents.values()].sort((left, right) => left.url.localeCompare(right.url)),
    issues,
  };
}
