import { redirect } from "next/navigation";
import { apiBaseUrl } from "./runtime-config.js";
import { getSession, type WebSession } from "./session.js";

export class RecordsWatchApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "RecordsWatchApiError";
  }
}

export async function requireWebSession(
  returnTo: string,
): Promise<WebSession> {
  const session = await getSession();
  if (!session) {
    redirect(`/api/auth/login?returnTo=${encodeURIComponent(returnTo)}`);
  }
  return session;
}

export async function apiFetch<T>(
  session: WebSession,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${apiBaseUrl()}${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      accept: "application/json",
      ...init.headers,
      authorization: `Bearer ${session.accessToken}`,
    },
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as
      | { error?: string }
      | null;
    throw new RecordsWatchApiError(
      response.status,
      body?.error || `Records Watch API returned HTTP ${response.status}`,
    );
  }
  return (await response.json()) as T;
}
