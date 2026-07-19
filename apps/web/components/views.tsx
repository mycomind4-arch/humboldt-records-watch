import type { ReactNode } from "react";
import type {
  ChangeViewModel,
  SearchRunViewModel,
  SourceViewModel,
} from "../lib/types";
import { StatusBadge, humanizeStatus } from "./status-badge";

function formatDate(value: string | null): string {
  if (!value) return "Not yet completed";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown time";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
    timeZoneName: "short",
  }).format(date);
}

function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "Not present";
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

function SectionHeader({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="section-heading">
      <div>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
      {action ? <div className="section-action">{action}</div> : null}
    </div>
  );
}

export function PageHeader({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="page-heading">
      <h1>{title}</h1>
      <p>{description}</p>
    </div>
  );
}

export function SourcesTable({ sources }: { sources: SourceViewModel[] }) {
  if (sources.length === 0) {
    return (
      <div className="empty-state">
        <h3>No registered sources</h3>
        <p>The tenant has no enabled acquisition sources yet.</p>
      </div>
    );
  }

  return (
    <div className="table-frame">
      <table>
        <thead>
          <tr>
            <th scope="col">Source</th>
            <th scope="col">Health</th>
            <th scope="col">Adapter</th>
            <th scope="col">Schedule</th>
            <th scope="col">Last successful run</th>
            <th scope="col">Known limitations</th>
          </tr>
        </thead>
        <tbody>
          {sources.map((source) => (
            <tr key={source.id}>
              <td>
                <strong className="primary-cell">{source.name}</strong>
                <span className="secondary-cell">{source.agency}</span>
              </td>
              <td>
                <StatusBadge
                  value={source.enabled ? source.healthStatus : "disabled"}
                />
              </td>
              <td>
                <span className="mono-value">{source.adapterVersion}</span>
                <span className="secondary-cell">{source.sourceType}</span>
              </td>
              <td>
                <strong>{source.crawlPolicy.intervalMinutes} minutes</strong>
                <span className="secondary-cell">
                  {source.crawlPolicy.requestsPerMinute} requests per minute
                </span>
              </td>
              <td>{formatDate(source.lastSuccessfulRunAt)}</td>
              <td>
                {source.knownLimitations.length > 0 ? (
                  <ul className="limitation-list">
                    {source.knownLimitations.map((limitation) => (
                      <li key={limitation}>{limitation}</li>
                    ))}
                  </ul>
                ) : (
                  <span className="muted-value">No documented limitations</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function runIssue(run: SearchRunViewModel): string {
  const material = run.limitations.find((limitation) => limitation.material);
  if (material) return material.description;
  if (run.failureEvidence) {
    const message = run.failureEvidence.message;
    if (typeof message === "string") return message;
  }
  return "No material failure evidence";
}

export function SearchRunsTable({ runs }: { runs: SearchRunViewModel[] }) {
  if (runs.length === 0) {
    return (
      <div className="empty-state">
        <h3>No search runs</h3>
        <p>The scheduler has not completed a source check for this tenant.</p>
      </div>
    );
  }

  return (
    <div className="table-frame">
      <table>
        <thead>
          <tr>
            <th scope="col">Source and start</th>
            <th scope="col">Run status</th>
            <th scope="col">Coverage</th>
            <th scope="col">Captured</th>
            <th scope="col">Evidence note</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((run) => (
            <tr key={run.id}>
              <td>
                <strong className="primary-cell">{run.sourceName}</strong>
                <time className="secondary-cell" dateTime={run.startedAt}>
                  {formatDate(run.startedAt)}
                </time>
              </td>
              <td>
                <StatusBadge value={run.status} />
                <span className="secondary-cell">
                  Adapter {run.adapterVersion}
                </span>
              </td>
              <td>
                <strong>{humanizeStatus(run.coverage)}</strong>
                <span className="secondary-cell">
                  Finished {formatDate(run.completedAt)}
                </span>
              </td>
              <td>
                <strong>{run.resultCountCaptured} records</strong>
                <span className="secondary-cell">
                  {run.documentsCaptured} of {run.documentsDiscovered} documents
                </span>
              </td>
              <td>{runIssue(run)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ChangeFeed({ changes }: { changes: ChangeViewModel[] }) {
  if (changes.length === 0) {
    return (
      <div className="empty-state">
        <h3>No material changes detected</h3>
        <p>Equivalent source observations do not create duplicate events.</p>
      </div>
    );
  }

  return (
    <div className="change-list">
      {changes.map((change) => (
        <article className="change-row" key={change.id}>
          <div className="change-rail" aria-hidden="true" />
          <div className="change-summary">
            <div className="change-title-line">
              <StatusBadge value={change.changeType} />
              <StatusBadge value={change.materiality} />
            </div>
            <h3>{change.naturalKey}</h3>
            <p>
              Observed {formatDate(change.detectedAt)} · {humanizeStatus(change.recordType)}
            </p>
            <a href={change.provenanceUrl} target="_blank" rel="noreferrer">
              Open source record
              <span aria-hidden="true"> ↗</span>
            </a>
          </div>
          <div className="difference-list">
            {change.differences.length > 0 ? (
              change.differences.map((difference) => (
                <div className="difference-row" key={difference.field}>
                  <strong>{humanizeStatus(difference.field)}</strong>
                  <div>
                    <span className="difference-label">Previous</span>
                    <p>{displayValue(difference.previousValue)}</p>
                  </div>
                  <div>
                    <span className="difference-label">Current</span>
                    <p>{displayValue(difference.currentValue)}</p>
                  </div>
                </div>
              ))
            ) : (
              <p className="muted-value">
                The material event reflects coverage or record state rather than a field replacement.
              </p>
            )}
          </div>
        </article>
      ))}
    </div>
  );
}

export function DashboardView({
  sources,
  runs,
  changes,
  now,
}: {
  sources: SourceViewModel[];
  runs: SearchRunViewModel[];
  changes: ChangeViewModel[];
  now: Date;
}) {
  const lastDay = now.getTime() - 24 * 60 * 60 * 1000;
  const recentRuns = runs.filter(
    (run) => new Date(run.startedAt).getTime() >= lastDay,
  );
  const metrics = [
    {
      label: "Healthy sources",
      value: sources.filter(
        (source) => source.enabled && source.healthStatus === "healthy",
      ).length,
      note: "Operating without a material source warning",
    },
    {
      label: "Degraded sources",
      value: sources.filter(
        (source) => source.enabled && source.healthStatus === "degraded",
      ).length,
      note: "Still monitored with visible limitations",
    },
    {
      label: "Runs in 24 hours",
      value: recentRuns.length,
      note: "Completed and failed source checks",
    },
    {
      label: "Completed with gaps",
      value: recentRuns.filter((run) => run.status === "completed_with_gaps")
        .length,
      note: "Usable results with documented omissions",
    },
    {
      label: "Material changes",
      value: changes.filter((change) => change.materiality !== "informational")
        .length,
      note: "Notable or high-priority change events",
    },
  ];

  return (
    <div className="page-stack">
      <PageHeader
        title="Discovery Dashboard"
        description="Current acquisition health, search completeness, and material public-record changes."
      />
      <section className="metric-strip" aria-label="Monitoring summary">
        {metrics.map((metric) => (
          <div className="metric" key={metric.label}>
            <span>{metric.label}</span>
            <strong>{metric.value}</strong>
            <p>{metric.note}</p>
          </div>
        ))}
      </section>
      <section className="content-section">
        <SectionHeader
          title="Recent search runs"
          description="The latest source checks with explicit coverage and capture evidence."
          action={<a href="/search-runs">View all runs</a>}
        />
        <SearchRunsTable runs={runs.slice(0, 6)} />
      </section>
      <section className="content-section">
        <SectionHeader
          title="Latest material changes"
          description="Field-level differences linked back to the captured public source."
          action={<a href="/changes">Open change feed</a>}
        />
        <ChangeFeed changes={changes.slice(0, 4)} />
      </section>
    </div>
  );
}
