import { AppShell } from "../../components/app-shell.js";
import { ChangeFeed, PageHeader } from "../../components/views.js";
import { apiFetch, requireWebSession } from "../../lib/api-client.js";
import type { ChangeViewModel } from "../../lib/types.js";

export const dynamic = "force-dynamic";

export default async function ChangesPage() {
  const session = await requireWebSession("/changes");
  const changes = await apiFetch<ChangeViewModel[]>(session, "/api/changes");
  return (
    <AppShell
      user={{
        displayName: session.displayName,
        role: session.roles[0] ?? "viewer",
      }}
    >
      <div className="page-stack">
        <PageHeader
          title="Change Feed"
          description="Material differences between public-source observations with prior values, current values, and provenance."
        />
        <section className="content-section">
          <ChangeFeed changes={changes} />
        </section>
      </div>
    </AppShell>
  );
}
