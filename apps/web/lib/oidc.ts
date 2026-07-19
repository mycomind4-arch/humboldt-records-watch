import { createHash } from "node:crypto";
import {
  createRemoteJWKSet,
  jwtVerify,
  type JWTPayload,
  type JWTVerifyGetKey,
} from "jose";
import {
  oidcClientId,
  oidcIssuer,
  oidcJwksUri,
} from "./runtime-config";

export interface OidcDiscovery {
  authorization_endpoint: string;
  token_endpoint: string;
  end_session_endpoint?: string;
}

export interface IdentityTokenVerificationOptions {
  issuer?: string;
  audience?: string;
  key?: CryptoKey | Uint8Array | JWTVerifyGetKey;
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

export async function verifyIdentityToken(
  token: string,
  expectedNonce: string,
  options: IdentityTokenVerificationOptions = {},
): Promise<JWTPayload & { sub: string }> {
  const issuer = options.issuer ?? oidcIssuer();
  const audience = options.audience ?? oidcClientId();
  const verifyOptions = { issuer, audience };

  const verified =
    typeof options.key === "function"
      ? await jwtVerify(token, options.key, verifyOptions)
      : options.key
        ? await jwtVerify(token, options.key, verifyOptions)
        : await jwtVerify(
            token,
            createRemoteJWKSet(new URL(oidcJwksUri())),
            verifyOptions,
          );

  if (typeof verified.payload.sub !== "string" || !verified.payload.sub) {
    throw new Error("OIDC identity token is missing sub");
  }
  if (verified.payload.nonce !== expectedNonce) {
    throw new Error("OIDC identity nonce is invalid");
  }
  return verified.payload as JWTPayload & { sub: string };
}
