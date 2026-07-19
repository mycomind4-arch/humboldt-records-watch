import { createHash } from "node:crypto";
import { oidcIssuer } from "./runtime-config.js";

export interface OidcDiscovery {
  authorization_endpoint: string;
  token_endpoint: string;
  end_session_endpoint?: string;
}

export async function discoverOidc(): Promise<OidcDiscovery> {
  const response = await fetch(
    `${oidcIssuer()}/.well-known/openid-configuration`,
    { cache: "no-store" },
  );
  if (!response.ok) {
    throw new Error(`OIDC discovery failed with HTTP ${response.status}`);
  }
  const value = (await response.json()) as Partial<OidcDiscovery>;
  if (!value.authorization_endpoint || !value.token_endpoint) {
    throw new Error("OIDC discovery is missing required endpoints");
  }
  return {
    authorization_endpoint: value.authorization_endpoint,
    token_endpoint: value.token_endpoint,
    ...(value.end_session_endpoint
      ? { end_session_endpoint: value.end_session_endpoint }
      : {}),
  };
}

export function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier, "utf8").digest("base64url");
}
