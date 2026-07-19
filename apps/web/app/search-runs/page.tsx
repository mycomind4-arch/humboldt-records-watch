import { AppShell } from "../../components/app-shell";
import { PageHeader, SearchRunsTable } from "../../components/views";
import { apiFetch, requireWebSession } from "../../lib/api-client";
import type { SearchRunViewModel } from "../../lib/types";

export const dynamic = "force-dynamic";

export default async function SearchRunsPage() {
  const session = await requireWebSession("/search-runs");
  const runs = await apiFetch<SearchRunViewModel[]>(session, "/api/search-runs");
  return (
    <AppShell
      user={{
        displayName: session.displayName,
        role: session.roles[0] ?? "viewer",
      }}
    >
      <div className="page-stack">
        <PageHeader
          title="Search Runs"
          description="Every source check with explicit coverage, captured counts, timing, and failure evidence."
        />
        <section className="content-section">
          <SearchRunsTable runs={runs} />
        </section>
      </div>
    </AppShell>
  );
}
