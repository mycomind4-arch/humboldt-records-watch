import { NextRequest, NextResponse } from "next/server";
import { discoverOidc, pkceChallenge } from "../../../../lib/oidc.js";
import {
  oidcClientId,
  webBaseUrl,
} from "../../../../lib/runtime-config.js";
import {
  randomBase64Url,
  setLoginState,
} from "../../../../lib/session.js";

function safeReturnTo(value: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/";
  return value;
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const discovery = await discoverOidc();
  const state = randomBase64Url();
  const nonce = randomBase64Url();
  const codeVerifier = randomBase64Url(48);
  const returnTo = safeReturnTo(request.nextUrl.searchParams.get("returnTo"));
  await setLoginState({
    state,
    nonce,
    codeVerifier,
    returnTo,
    createdAt: Date.now(),
  });

  const authorization = new URL(discovery.authorization_endpoint);
  authorization.searchParams.set("client_id", oidcClientId());
  authorization.searchParams.set("redirect_uri", `${webBaseUrl()}/api/auth/callback`);
  authorization.searchParams.set("response_type", "code");
  authorization.searchParams.set("scope", "openid profile email");
  authorization.searchParams.set("state", state);
  authorization.searchParams.set("nonce", nonce);
  authorization.searchParams.set("code_challenge", pkceChallenge(codeVerifier));
  authorization.searchParams.set("code_challenge_method", "S256");
  return NextResponse.redirect(authorization);
}
