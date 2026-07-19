import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  ChangeFeed,
  DashboardView,
  SearchRunsTable,
  SourcesTable,
} from "../components/views.js";
import { AppShell } from "../components/app-shell.js";

const source = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Humboldt Zoning Administrator Agenda Center",
  agency: "Humboldt County Planning and Building Department",
  sourceType: "agenda",
  adapterVersion: "1.0.0",
  healthStatus: "degraded",
  enabled: true,
  crawlPolicy: { intervalMinutes: 60, requestsPerMinute: 2, timeoutMs: 30000 },
  knownLimitations: ["Feed metadata may precede linked attachments."],
  lastSuccessfulRunAt: "2026-07-19T14:00:00.000Z",
};

const run = {
  id: "22222222-2222-4222-8222-222222222222",
  sourceId: source.id,
  sourceName: source.name,
  adapterVersion: "1.0.0",
  startedAt: "2026-07-19T15:00:00.000Z",
  completedAt: "2026-07-19T15:00:04.000Z",
  status: "completed_with_gaps",
  resultCountCaptured: 4,
  documentsDiscovered: 3,
  documentsCaptured: 2,
  coverage: "partial",
  limitations: [{ code: "document_capture_failed", description: "One packet was unavailable.", material: true }],
  failureEvidence: null,
};

const change = {
  id: "33333333-3333-4333-8333-333333333333",
  recordId: "44444444-4444-4444-8444-444444444444",
  naturalKey: "civicplus:guid:za-2026-07-16",
  recordType: "agenda_item",
  previousObservationId: "55555555-5555-4555-8555-555555555555",
  currentObservationId: "66666666-6666-4666-8666-666666666666",
  changeType: "field_changed",
  materiality: "notable",
  differences: [{ field: "title", previousValue: "Hearing", currentValue: "Hearing — amended" }],
  detectedAt: "2026-07-19T15:01:00.000Z",
  provenanceUrl: "https://humboldtgov.org/AgendaCenter/ViewFile/Agenda/_07162026-1",
};

describe("analyst interface rendering", () => {
  it("renders live dashboard counts and material monitoring state", () => {
    const html = renderToStaticMarkup(
      <DashboardView sources={[source]} runs={[run]} changes={[change]} now={new Date("2026-07-19T16:00:00.000Z")} />,
    );

    expect(html).toContain("Healthy sources");
    expect(html).toContain("Degraded sources");
    expect(html).toContain("Runs in 24 hours");
    expect(html).toContain("Completed with gaps");
    expect(html).toContain("Material changes");
    expect(html).toContain("1");
  });

  it("renders source adapter, interval, health, success, and limitations", () => {
    const html = renderToStaticMarkup(<SourcesTable sources={[source]} />);
    expect(html).toContain("1.0.0");
    expect(html).toContain("60 minutes");
    expect(html).toContain("Degraded");
    expect(html).toContain("Feed metadata may precede linked attachments.");
    expect(html).toContain("Last successful run");
  });

  it("renders run completeness, captured counts, timing, and failure reason", () => {
    const html = renderToStaticMarkup(<SearchRunsTable runs={[run]} />);
    expect(html).toContain("Completed with gaps");
    expect(html).toContain("Partial");
    expect(html).toContain("4 records");
    expect(html).toContain("2 of 3 documents");
    expect(html).toContain("One packet was unavailable.");
  });

  it("renders prior and current values with a provenance link", () => {
    const html = renderToStaticMarkup(<ChangeFeed changes={[change]} />);
    expect(html).toContain("Hearing");
    expect(html).toContain("Hearing — amended");
    expect(html).toContain("Open source record");
    expect(html).toContain(change.provenanceUrl);
  });

  it("renders the approved keyboard-focusable navigation and text statuses", () => {
    const html = renderToStaticMarkup(
      <AppShell user={{ displayName: "Records Analyst", role: "analyst" }}>{<div>Content</div>}</AppShell>,
    );
    for (const label of ["Discovery Dashboard", "Source Registry", "Search Runs", "Change Feed"]) {
      expect(html).toContain(label);
    }
    expect(html).toContain("Skip to content");
    expect(html).toContain("Records Analyst");
  });
});
