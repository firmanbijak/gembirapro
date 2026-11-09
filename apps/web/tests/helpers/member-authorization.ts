// Test fixtures only. This is not a real identity issuer or a production proof.
// No payment verification is performed or fabricated by this helper.
import { createHmac, randomBytes } from "node:crypto";
import { authorizeMemberVoucherUse } from "../../lib/registration/voucher-authorization.ts";

export const testAuthOptions = { secret: randomBytes(48).toString("hex"), issuer: "isolated-test-issuer" };

export function signedTestMemberToken(memberId: string, claims: Record<string, unknown> = {}) {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ sub: memberId, iss: testAuthOptions.issuer,
    aud: "hepipro-member-api", exp: Math.floor(Date.now() / 1000) + 3600, ...claims })).toString("base64url");
  const signature = createHmac("sha256", testAuthOptions.secret).update(`${header}.${payload}`).digest("base64url");
  return `Bearer ${header}.${payload}.${signature}`;
}

export function testVoucherAuthorization(memberId: string) {
  return authorizeMemberVoucherUse(signedTestMemberToken(memberId), testAuthOptions);
}
