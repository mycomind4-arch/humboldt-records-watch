import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { EncryptJWT, jwtDecrypt } from "jose";

const sessionCookieName = "records_watch_session";
const loginCookieName = "records_watch_login";

export interface WebSession {
  subject: string;
  tenantId: string;
  roles: string[];
  accessToken: string;
  refreshExpiresAt: number | null;
  csrfState: string;
  displayName: string | null;
  email: string | null;
}

export interface LoginState {
  state: string;
  nonce: string;
  codeVerifier: string;
  returnTo: string;
  createdAt: number;
}

function secretKey(): Uint8Array {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("SESSION_SECRET must contain at least 32 characters");
  }
  return createHash("sha256").update(secret, "utf8").digest();
}

function secureCookie(): boolean {
  return process.env.NODE_ENV === "production";
}

async function encryptPayload(
  payload: Record<string, unknown>,
  expiresIn: string,
): Promise<string> {
  return new EncryptJWT(payload)
    .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .encrypt(secretKey());
}

async function decryptPayload<T>(token: string): Promise<T> {
  const decrypted = await jwtDecrypt(token, secretKey(), {
    keyManagementAlgorithms: ["dir"],
    contentEncryptionAlgorithms: ["A256GCM"],
  });
  return decrypted.payload as T;
}

export function randomBase64Url(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export async function setLoginState(state: LoginState): Promise<void> {
  const store = await cookies();
  store.set(
    loginCookieName,
    await encryptPayload(state as unknown as Record<string, unknown>, "10m"),
    {
      httpOnly: true,
      secure: secureCookie(),
      sameSite: "lax",
      path: "/",
      maxAge: 600,
    },
  );
}

export async function consumeLoginState(): Promise<LoginState | null> {
  const store = await cookies();
  const value = store.get(loginCookieName)?.value;
  store.delete(loginCookieName);
  if (!value) return null;
  try {
    return await decryptPayload<LoginState>(value);
  } catch {
    return null;
  }
}

export async function setSession(session: WebSession): Promise<void> {
  const store = await cookies();
  store.set(
    sessionCookieName,
    await encryptPayload(session as unknown as Record<string, unknown>, "8h"),
    {
      httpOnly: true,
      secure: secureCookie(),
      sameSite: "lax",
      path: "/",
      maxAge: 8 * 60 * 60,
    },
  );
}

export async function getSession(): Promise<WebSession | null> {
  const value = (await cookies()).get(sessionCookieName)?.value;
  if (!value) return null;
  try {
    return await decryptPayload<WebSession>(value);
  } catch {
    return null;
  }
}

export async function clearSession(): Promise<void> {
  (await cookies()).delete(sessionCookieName);
}
