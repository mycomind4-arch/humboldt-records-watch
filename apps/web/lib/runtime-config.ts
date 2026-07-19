function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

export function webBaseUrl(): string {
  return required("WEB_BASE_URL").replace(/\/$/, "");
}

export function apiBaseUrl(): string {
  return required("API_BASE_URL").replace(/\/$/, "");
}

export function oidcIssuer(): string {
  return required("OIDC_ISSUER").replace(/\/$/, "");
}

export function oidcClientId(): string {
  return required("OIDC_CLIENT_ID");
}

export function oidcClientSecret(): string | null {
  return process.env.OIDC_CLIENT_SECRET?.trim() || null;
}

export function oidcJwksUri(): string {
  return required("OIDC_JWKS_URI");
}
