import { AppShell } from "../../components/app-shell.js";
import { PageHeader, SourcesTable } from "../../components/views.js";
import { apiFetch, requireWebSession } from "../../lib/api-client.js";
import type { SourceViewModel } from "../../lib/types.js";

export const dynamic = "force-dynamic";

export default async function SourcesPage() {
  const session = await requireWebSession("/sources");
  const sources = await apiFetch<SourceViewModel[]>(session, "/api/sources");
  return (
    <AppShell
      user={{
        displayName: session.displayName,
        role: session.roles[0] ?? "viewer",
      }}
    >
      <div className="page-stack">
        <PageHeader
          title="Source Registry"
          description="Registered official sources, crawl policy, current health, and documented acquisition limits."
        />
        <section className="content-section">
          <SourcesTable sources={sources} />
        </section>
      </div>
    </AppShell>
  );
}
