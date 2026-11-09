import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { AuthError, authenticateMember } from "../lib/member-api/auth.ts";
import {
  findActiveSponsor,
  getOwnProfile,
  InvalidSponsorCodeError,
  type MemberRepository,
} from "../lib/member-api/service.ts";

const authOptions = {
  secret: "p03a-test-secret-only-32-bytes-minimum-1234",
  issuer: "p03a-test-issuer",
  audience: "hepipro-member-api",
  nowSeconds: 1_000,
};

function token(claims: Record<string, unknown>, alg = "HS256") {
  const header = Buffer.from(JSON.stringify({ alg, typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const signature = createHmac("sha256", authOptions.secret)
    .update(`${header}.${payload}`)
    .digest("base64url");
  return `Bearer ${header}.${payload}.${signature}`;
}

test("auth accepts only signed, unexpired member identity", () => {
  const valid = token({ sub: "42", iss: authOptions.issuer, aud: authOptions.audience, exp: 1_001 });
  assert.equal(authenticateMember(valid, authOptions), "42");
  assert.throws(() => authenticateMember(null, authOptions), AuthError);
  assert.throws(() => authenticateMember(valid.slice(0, -2) + "xx", authOptions), AuthError);
  assert.throws(() => authenticateMember(valid, { ...authOptions,
    secret: "another-test-secret-only-32-bytes-minimum-1234" }), AuthError);
  assert.throws(() => authenticateMember(token({ sub: "42", iss: authOptions.issuer,
    aud: "wrong-audience", exp: 1_001 }), authOptions), AuthError);
  assert.throws(() => authenticateMember(token({ sub: "42", iss: authOptions.issuer,
    aud: authOptions.audience, exp: 1_000 }), authOptions), AuthError);
  assert.throws(() => authenticateMember(token({ sub: "42", iss: authOptions.issuer,
    aud: authOptions.audience, exp: 1_001 }, "none"), authOptions), AuthError);
  assert.throws(() => authenticateMember(token({ sub: "HP042", iss: authOptions.issuer,
    aud: authOptions.audience, exp: 1_001 }), authOptions), AuthError);
});

test("profile uses authenticated internal ID, sponsor lookup reveals only active code", async () => {
  let requestedId = "";
  const repository: MemberRepository = {
    async findProfileById(memberId) {
      requestedId = memberId;
      return { memberCode: "HP042", status: "Aktif", sponsorCode: "HP001",
        createdAt: "2026-11-07T00:00:00.000Z" };
    },
    async findSponsorByCode(memberCode) {
      return { memberCode, status: memberCode === "HP001" ? "Aktif" : "Nonaktif" };
    },
  };
  assert.equal((await getOwnProfile(repository, "42"))?.memberCode, "HP042");
  assert.equal(requestedId, "42");
  assert.deepEqual(await findActiveSponsor(repository, "hp001"), { memberCode: "HP001" });
  assert.equal(await findActiveSponsor(repository, "HP002"), null);
  await assert.rejects(findActiveSponsor(repository, "HP1 OR 1=1"), InvalidSponsorCodeError);
});
