import { AppShell } from "../components/app-shell";
import { DashboardView } from "../components/views";
import { apiFetch, requireWebSession } from "../lib/api-client";
import type {
  ChangeViewModel,
  SearchRunViewModel,
  SourceViewModel,
} from "../lib/types";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await requireWebSession("/");
  const [sources, runs, changes] = await Promise.all([
    apiFetch<SourceViewModel[]>(session, "/api/sources"),
    apiFetch<SearchRunViewModel[]>(session, "/api/search-runs"),
    apiFetch<ChangeViewModel[]>(session, "/api/changes"),
  ]);

  return (
    <AppShell
      user={{
        displayName: session.displayName,
        role: session.roles[0] ?? "viewer",
      }}
    >
      <DashboardView
        sources={sources}
        runs={runs}
        changes={changes}
        now={new Date()}
      />
    </AppShell>
  );
}
