import { generateKeyPair, SignJWT } from "jose";
import { describe, expect, it } from "vitest";
import { verifyIdentityToken } from "../lib/oidc";

const issuer = "https://identity.example.test/realms/records-watch";
const audience = "records-watch-web";
const nonce = "expected-login-nonce";

async function identityToken(input: {
  privateKey: CryptoKey;
  nonce?: string;
  audience?: string;
}): Promise<string> {
  return new SignJWT({ nonce: input.nonce ?? nonce })
    .setProtectedHeader({ alg: "RS256", kid: "local-test-key" })
    .setIssuer(issuer)
    .setAudience(input.audience ?? audience)
    .setSubject("11111111-1111-4111-8111-111111111111")
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(input.privateKey);
}

describe("OIDC identity token verification", () => {
  it("accepts a signed token with the expected issuer, audience, subject, and nonce", async () => {
    const { privateKey, publicKey } = await generateKeyPair("RS256");
    const token = await identityToken({ privateKey });
    const claims = await verifyIdentityToken(token, nonce, {
      issuer,
      audience,
      key: publicKey,
    });
    expect(claims.sub).toBe("11111111-1111-4111-8111-111111111111");
  });

  it("accepts a JWKS-style key resolver", async () => {
    const { privateKey, publicKey } = await generateKeyPair("RS256");
    const token = await identityToken({ privateKey });
    const claims = await verifyIdentityToken(token, nonce, {
      issuer,
      audience,
      key: async () => publicKey,
    });
    expect(claims.sub).toBe("11111111-1111-4111-8111-111111111111");
  });

  it("rejects a valid signature with the wrong nonce", async () => {
    const { privateKey, publicKey } = await generateKeyPair("RS256");
    const token = await identityToken({ privateKey, nonce: "wrong-nonce" });
    await expect(
      verifyIdentityToken(token, nonce, { issuer, audience, key: publicKey }),
    ).rejects.toThrow("nonce");
  });

  it("rejects a valid signature with the wrong audience", async () => {
    const { privateKey, publicKey } = await generateKeyPair("RS256");
    const token = await identityToken({ privateKey, audience: "other-client" });
    await expect(
      verifyIdentityToken(token, nonce, { issuer, audience, key: publicKey }),
    ).rejects.toThrow();
  });
});
