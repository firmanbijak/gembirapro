import { createHmac, timingSafeEqual } from "node:crypto";

export class AuthError extends Error {}

export type AuthOptions = {
  secret: string;
  issuer: string;
  audience: string;
  nowSeconds?: number;
};

function decodeJson(segment: string): unknown {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) throw new AuthError("Unauthorized");
  try {
    return JSON.parse(Buffer.from(segment, "base64url").toString("utf8"));
  } catch {
    throw new AuthError("Unauthorized");
  }
}

export function authenticateMember(
  authorization: string | null,
  options: AuthOptions,
): string {
  if (Buffer.byteLength(options.secret, "utf8") < 32 || !options.issuer || !options.audience) {
    throw new Error("Member API authentication is not configured");
  }
  const match = /^Bearer ([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(
    authorization ?? "",
  );
  if (!match) throw new AuthError("Unauthorized");
  const [, headerPart, payloadPart, signaturePart] = match;
  const header = decodeJson(headerPart);
  const payload = decodeJson(payloadPart);
  if (!header || typeof header !== "object" || Array.isArray(header)
      || (header as Record<string, unknown>).alg !== "HS256"
      || (header as Record<string, unknown>).typ !== "JWT") {
    throw new AuthError("Unauthorized");
  }
  const expected = createHmac("sha256", options.secret)
    .update(`${headerPart}.${payloadPart}`)
    .digest();
  const supplied = Buffer.from(signaturePart, "base64url");
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    throw new AuthError("Unauthorized");
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new AuthError("Unauthorized");
  }
  const claims = payload as Record<string, unknown>;
  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (claims.iss !== options.issuer || claims.aud !== options.audience
      || typeof claims.sub !== "string" || !/^[1-9][0-9]{0,18}$/.test(claims.sub)
      || typeof claims.exp !== "number" || !Number.isInteger(claims.exp) || claims.exp <= now
      || (claims.nbf !== undefined
        && (typeof claims.nbf !== "number" || !Number.isInteger(claims.nbf) || claims.nbf > now))) {
    throw new AuthError("Unauthorized");
  }
  return claims.sub;
}
