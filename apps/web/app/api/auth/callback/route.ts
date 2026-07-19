import { NextRequest, NextResponse } from "next/server";
import {
  apiBaseUrl,
  oidcClientId,
  oidcClientSecret,
  webBaseUrl,
} from "../../../../lib/runtime-config";
import {
  discoverOidc,
  verifyIdentityToken,
} from "../../../../lib/oidc";
import {
  consumeLoginState,
  randomBase64Url,
  setSession,
} from "../../../../lib/session";

interface TokenResponse {
  access_token?: string;
  id_token?: string;
  refresh_token?: string;
  expires_in?: number;
  refresh_expires_in?: number;
}

interface ApiSessionContext {
  subject: string;
  tenantId: string;
  role: string;
  email: string | null;
  displayName: string | null;
}

function errorRedirect(message: string): NextResponse {
  const target = new URL("/api/auth/login", webBaseUrl());
  target.searchParams.set("error", message);
  return NextResponse.redirect(target);
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const code = request.nextUrl.searchParams.get("code");
  const returnedState = request.nextUrl.searchParams.get("state");
  const login = await consumeLoginState();
  if (!code || !returnedState || !login) {
    return errorRedirect("OIDC callback state is incomplete");
  }
  if (login.state !== returnedState || Date.now() - login.createdAt > 600_000) {
    return errorRedirect("OIDC callback state is invalid or expired");
  }

  const discovery = await discoverOidc();
  const tokenBody = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    client_id: oidcClientId(),
    redirect_uri: `${webBaseUrl()}/api/auth/callback`,
    code_verifier: login.codeVerifier,
  });
  const clientSecret = oidcClientSecret();
  if (clientSecret) tokenBody.set("client_secret", clientSecret);

  const tokenResponse = await fetch(discovery.token_endpoint, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/x-www-form-urlencoded",
    },
    body: tokenBody,
    cache: "no-store",
  });
  if (!tokenResponse.ok) {
    return errorRedirect(`OIDC token exchange failed with HTTP ${tokenResponse.status}`);
  }
  const tokens = (await tokenResponse.json()) as TokenResponse;
  if (!tokens.access_token || !tokens.id_token) {
    return errorRedirect("OIDC token response is incomplete");
  }

  let identity: Awaited<ReturnType<typeof verifyIdentityToken>>;
  try {
    identity = await verifyIdentityToken(tokens.id_token, login.nonce);
  } catch {
    return errorRedirect("OIDC identity token verification failed");
  }

  const contextResponse = await fetch(`${apiBaseUrl()}/api/session`, {
    headers: {
      accept: "application/json",
      authorization: `Bearer ${tokens.access_token}`,
    },
    cache: "no-store",
  });
  if (!contextResponse.ok) {
    return errorRedirect("Authenticated subject is not provisioned");
  }
  const context = (await contextResponse.json()) as ApiSessionContext;
  if (context.subject !== identity.sub) {
    return errorRedirect("OIDC identity does not match the provisioned subject");
  }

  await setSession({
    subject: context.subject,
    tenantId: context.tenantId,
    roles: [context.role],
    accessToken: tokens.access_token,
    refreshExpiresAt:
      tokens.refresh_token && typeof tokens.refresh_expires_in === "number"
        ? Date.now() + tokens.refresh_expires_in * 1_000
        : null,
    csrfState: randomBase64Url(),
    displayName: context.displayName,
    email: context.email,
  });
  return NextResponse.redirect(new URL(login.returnTo, webBaseUrl()));
}
