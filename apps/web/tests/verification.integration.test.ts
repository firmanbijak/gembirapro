import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import pg from "pg";
import { AuthError } from "../lib/member-api/auth.ts";
import { registerWithVoucher } from "../lib/registration/registration.ts";
import { recordConsent } from "../lib/registration/consent.ts";
import { assertCandidateVerification, verificationTransaction, VerificationError,
  type ProcessCredential } from "../lib/verification/service.ts";
import { verificationFixture } from "./helpers/verification.ts";
import { signedTestMemberToken, testVoucherAuthorization } from "./helpers/member-authorization.ts";
import { testRecipient } from "./helpers/shipping-recipient.ts";

const testUrl = process.env.HEPIPRO_TEST_DB_URL;
const migrationsDir = process.env.HEPIPRO_MIGRATIONS_DIR ?? path.resolve(import.meta.dirname, "../../../db/migrations");
const failure = (code: string) => (error: unknown) => error instanceof VerificationError && error.code === code;

test("candidate verification: OTP, manual authorization, audit, registration binding and rollback", {
  skip: !testUrl, timeout: 60_000,
}, async (t) => {
  const admin = new pg.Client({ connectionString: testUrl }); await admin.connect();
  let schema: string | undefined; let pool: pg.Pool | undefined;
  try {
    assert.equal((await admin.query("SELECT current_database() AS name")).rows[0].name, "hepipro_p02a_test");
    schema = `verification_it_${process.pid}_${randomBytes(4).toString("hex")}`;
    await admin.query(`CREATE SCHEMA ${schema}`); await admin.query(`SET search_path TO ${schema}`);
    const migrations = ["0001_p02a_core", "0002_p02b_commerce", "0003_p02c_commissions", "0004_p03b_registration_requests",
      "0005_p03d1_consent", "0006_p03e1_voucher_ownership", "0007_p03f1_order_shipments", "0008_candidate_verification"];
    const migration = (name: string) => readFile(path.join(migrationsDir, name), "utf8");
    for (const name of migrations) await admin.query(await migration(`${name}.up.sql`));
    await admin.query(await migration("0008_candidate_verification.down.sql"));
    assert.equal((await admin.query("SELECT to_regclass('verification_processes') AS name")).rows[0].name, null);
    await admin.query(await migration("0008_candidate_verification.up.sql"));
    pool = new pg.Pool({ connectionString: testUrl, max: 4, options: `-c search_path=${schema}`, statement_timeout: 10_000 });
    const db = pool;
    const accounts = (await admin.query("INSERT INTO members(status) VALUES('Aktif'),('Aktif') RETURNING id,member_code")).rows;
    const [superadmin, ordinary] = accounts;
    await admin.query("INSERT INTO verification_superadmins(member_id,enabled) VALUES($1,true)", [superadmin.id]);
    const adminToken = signedTestMemberToken(superadmin.id, { aud: "hepipro-superadmin-verification", amr: ["mfa"] });
    await admin.query("INSERT INTO packages(kind,code,name,is_active) VALUES('REGISTRATION','VERIFY-REG','Test',true)");
    const fixture = verificationFixture(db);
    let number = 0;
    async function candidate(current = fixture) {
      const email = `candidate-${++number}@example.test`;
      const process = await current.service.createProcess({ email, whatsapp: "+6281234567890", ip: "127.0.0.1" });
      return { process, email, current };
    }
    async function send(c: Awaited<ReturnType<typeof candidate>>) {
      const result = await c.current.service.sendOtp(c.process, { channel: "email", destination: c.email, ip: "127.0.0.1" });
      const message = c.current.messages.find((m) => m.challengeId === result.challengeId)!;
      return { ...result, code: message.code, ip: "127.0.0.1" };
    }
    async function proven() {
      const c = await candidate(); await c.current.service.verifyOtp(c.process, await send(c)); return c;
    }
    async function proof(c: Awaited<ReturnType<typeof candidate>>, override: ProcessCredential = c.process) {
      return verificationTransaction(db, (client) => assertCandidateVerification(client, override, c.process.subjectRef));
    }
    async function manual(c: Awaited<ReturnType<typeof candidate>>) {
      return c.current.service.requestManual(c.process, { channel: "email", reason: "OTP unavailable in isolated test",
        evidenceRef: "protected-test-evidence:1", ip: "127.0.0.1" });
    }
    async function registration(c: Awaited<ReturnType<typeof candidate>>, key: string) {
      const voucherCode = `isolated-verification-voucher-${++number}`;
      const voucher = (await admin.query("INSERT INTO vouchers(code_hash,payment_confirmed_at) VALUES($1,clock_timestamp()) RETURNING id",
        [createHash("sha256").update(voucherCode).digest()])).rows[0];
      await admin.query("INSERT INTO voucher_ownerships(voucher_id,owner_member_id,verification_ref) VALUES($1,$2,'test-proof')", [voucher.id, superadmin.id]);
      const consent = await recordConsent(db, { verifiedSubjectRef: c.process.subjectRef, consentVersion: "test-v1", accepted: true });
      return { sponsorCode: superadmin.member_code as string, packageCode: "VERIFY-REG", voucherCode,
        idempotencyKey: key, verifiedSubjectRef: c.process.subjectRef, consentRecordId: consent.consentRecordId,
        requiredConsentVersion: "test-v1", voucherAuthorization: testVoucherAuthorization(superadmin.id),
        recipient: testRecipient, verification: c.process };
    }

    await t.test("migration rollback refuses existing evidence; credentials and OTP are never stored raw", async () => {
      const c = await candidate(); const sent = await send(c);
      assert.equal(Object.keys(sent).includes("token"), false);
      const stored = (await admin.query("SELECT * FROM otp_challenges WHERE id=$1", [sent.challengeId])).rows[0];
      assert.equal(stored.verifier.length, 32); assert.equal(stored.status, "sent");
      assert.equal(JSON.stringify(stored).includes(sent.code), false);
      const process = (await admin.query("SELECT * FROM verification_processes WHERE id=$1", [c.process.processId])).rows[0];
      assert.equal(JSON.stringify(process).includes(c.process.token), false);
      assert.equal(JSON.stringify(process).includes(c.email), false);
      await assert.rejects(admin.query(await migration("0008_candidate_verification.down.sql")), /rollback refused/);
      await admin.query("ROLLBACK");
    });
    await t.test("wrong codes commit attempt counters, lock at limit, and never yield a proof", async () => {
      const c = await candidate(); const sent = await send(c);
      const wrong = sent.code === "000000" ? "111111" : "000000";
      for (let i = 0; i < 3; i++) await assert.rejects(c.current.service.verifyOtp(c.process, { ...sent, code: wrong }), failure("INVALID_CODE"));
      const row = (await admin.query("SELECT attempts,status FROM otp_challenges WHERE id=$1", [sent.challengeId])).rows[0];
      assert.deepEqual(row, { attempts: 3, status: "locked" });
      await assert.rejects(c.current.service.verifyOtp(c.process, sent), failure("INVALID_CODE"));
      await assert.rejects(proof(c), failure("INVALID_PROOF"));
    });
    await t.test("OTP is subject/process/contact-bound, single use, and concurrency safe", async () => {
      const c = await candidate(); const sent = await send(c); const other = await candidate();
      await assert.rejects(c.current.service.verifyOtp(other.process, sent), failure("INVALID_CODE"));
      await assert.rejects(c.current.service.sendOtp(c.process, { channel: "email", destination: "other@example.test", ip: "127.0.0.1" }), failure("INVALID_INPUT"));
      await assert.rejects(c.current.service.verifyOtp({ ...c.process, token: "a".repeat(43) }, sent), failure("INVALID_PROOF"));
      const results = await Promise.allSettled([c.current.service.verifyOtp(c.process, sent), c.current.service.verifyOtp(c.process, sent)]);
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
      assert.equal((await admin.query("SELECT count(*) AS n FROM candidate_verification_proofs WHERE process_id=$1", [c.process.processId])).rows[0].n, "1");
      assert.ok(await proof(c));
    });
    await t.test("cooldown and resend invalidate the earlier code without resetting combined budgets", async () => {
      const c = await candidate(); const old = await send(c);
      await assert.rejects(send(c), failure("RATE_LIMITED"));
      // Test clock fixture: only the challenge creation time is aged, not the verifier.
      await admin.query("UPDATE otp_challenges SET created_at=created_at-interval '60 seconds' WHERE id=$1", [old.challengeId]);
      const fresh = await send(c);
      await assert.rejects(c.current.service.verifyOtp(c.process, old), failure("INVALID_CODE"));
      await c.current.service.verifyOtp(c.process, fresh);
      const counters = await admin.query("SELECT hits FROM verification_rate_limits WHERE hits>=2");
      assert.ok(counters.rowCount! > 0);
    });
    await t.test("persistent rate limits survive new processes and use combined IP/contact scopes", async () => {
      const limited = verificationFixture(db, { sendLimit: 2, verifyLimit: 2 });
      const c = await candidate(limited); await send(c); await assert.rejects(send(c), failure("RATE_LIMITED"));
      const email = "shared-limit@example.test";
      await limited.service.createProcess({ email, ip: "127.0.0.2" });
      await limited.service.createProcess({ email, ip: "127.0.0.3" });
      await assert.rejects(limited.service.createProcess({ email, ip: "127.0.0.4" }), failure("RATE_LIMITED"));
      const sent = limited.messages[0];
      await assert.rejects(limited.service.verifyOtp(c.process, { challengeId: sent.challengeId, code: "bad", ip: "127.0.0.1" }), failure("INVALID_CODE"));
      await assert.rejects(limited.service.verifyOtp(c.process, { challengeId: sent.challengeId, code: "bad", ip: "127.0.0.1" }), failure("INVALID_CODE"));
      await assert.rejects(limited.service.verifyOtp(c.process, { challengeId: sent.challengeId, code: sent.code, ip: "127.0.0.1" }), failure("RATE_LIMITED"));
      await assert.rejects(proof(c), failure("INVALID_PROOF"));
    });
    await t.test("failed, unavailable WhatsApp and timed-out delivery never produce usable codes", async () => {
      for (const adapter of [{ async send() { throw new Error("private provider diagnostic"); } },
        { async send() { return new Promise<void>(() => {}); } }]) {
        const failed = verificationFixture(db, { deliveryTimeoutMs: 20 }, adapter); const c = await candidate(failed);
        await assert.rejects(send(c), failure("UNAVAILABLE"));
        assert.equal((await admin.query("SELECT status FROM otp_challenges WHERE process_id=$1", [c.process.processId])).rows[0].status, "failed");
        await assert.rejects(proof(c), failure("INVALID_PROOF"));
      }
      const c = await candidate();
      await assert.rejects(c.current.service.sendOtp(c.process, { channel: "whatsapp", destination: "+6281234567890", ip: "127.0.0.1" }), failure("UNAVAILABLE"));
      await assert.rejects(proof(c), failure("INVALID_PROOF"));
    });
    await t.test("expired OTP and expired proof are rejected by server time", async () => {
      const expired = verificationFixture(db, { otpSeconds: 1, proofSeconds: 1 });
      const c = await candidate(expired); const code = await send(c);
      const valid = await candidate(expired); await expired.service.verifyOtp(valid.process, await send(valid));
      await new Promise((resolve) => setTimeout(resolve, 1100));
      await assert.rejects(expired.service.verifyOtp(c.process, code), failure("INVALID_CODE"));
      await assert.rejects(proof(valid), failure("INVALID_PROOF"));
    });
    await t.test("manual review rejects unsigned/forged/member/ordinary/revoked authorization", async () => {
      const c = await candidate(); const pending = await manual(c);
      for (const token of [null, adminToken.slice(0, -3) + "xxx", signedTestMemberToken(superadmin.id, { role: "Superadmin" }),
        signedTestMemberToken(superadmin.id, { aud: "hepipro-superadmin-verification" }),
        signedTestMemberToken(ordinary.id, { aud: "hepipro-superadmin-verification", role: "Superadmin" }),
        signedTestMemberToken(superadmin.id, { aud: "hepipro-superadmin-verification", exp: 1 })]) {
        await assert.rejects(c.current.service.reviewManual(token, pending.requestId), AuthError);
        await assert.rejects(c.current.service.decideManual(token, { requestId: pending.requestId, decision: "Approved",
          reason: "Test", evidenceRef: "protected:test" }), AuthError);
      }
      await admin.query("UPDATE verification_superadmins SET enabled=false WHERE member_id=$1", [superadmin.id]);
      await assert.rejects(c.current.service.reviewManual(adminToken, pending.requestId), AuthError);
      await admin.query("UPDATE verification_superadmins SET enabled=true WHERE member_id=$1", [superadmin.id]);
      assert.equal((await c.current.service.reviewManual(adminToken, pending.requestId)).status, "Pending");
      await assert.rejects(proof(c), failure("INVALID_PROOF"));
    });
    await t.test("manual requires evidence; concurrent decisions have one winner and immutable atomic audit", async () => {
      const c = await candidate();
      await assert.rejects(c.current.service.requestManual(c.process, { channel: "email", reason: "", evidenceRef: "x", ip: "127.0.0.1" }), failure("INVALID_INPUT"));
      const pending = await manual(c);
      await assert.rejects(c.current.service.decideManual(adminToken, { requestId: pending.requestId, decision: "Approved",
        reason: "", evidenceRef: "protected:test" }), failure("INVALID_INPUT"));
      const results = await Promise.allSettled(["Approved", "Rejected"].map((decision) => c.current.service.decideManual(adminToken,
        { requestId: pending.requestId, decision: decision as "Approved" | "Rejected", reason: "Reviewed test evidence", evidenceRef: "protected:test" })));
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
      const row = (await admin.query("SELECT * FROM manual_verification_requests WHERE id=$1", [pending.requestId])).rows[0];
      assert.equal(row.decided_by, superadmin.id); assert.ok(row.decided_at instanceof Date);
      const audit = (await admin.query("SELECT * FROM verification_audit WHERE manual_request_id=$1", [pending.requestId])).rows;
      assert.equal(audit.length, 2); assert.equal(audit[1].actor_member_id, superadmin.id);
      if (row.status === "Approved") assert.ok(await proof(c)); else await assert.rejects(proof(c), failure("INVALID_PROOF"));
      await assert.rejects(admin.query("UPDATE verification_audit SET event='OTP_SENT'"), /cannot be modified/);
      await assert.rejects(admin.query("DELETE FROM candidate_verification_proofs"), /cannot be modified/);
      await assert.rejects(admin.query("UPDATE manual_verification_requests SET status='Pending' WHERE id=$1", [pending.requestId]), /Invalid manual/);
    });
    await t.test("audit failure rolls back manual approval and its proof", async () => {
      const c = await candidate(); const pending = await manual(c);
      await admin.query(`CREATE FUNCTION fail_verification_audit_test() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN IF NEW.event='MANUAL_APPROVED' THEN RAISE EXCEPTION 'forced audit failure'; END IF; RETURN NEW; END; $$`);
      await admin.query("CREATE TRIGGER fail_verification_audit_test BEFORE INSERT ON verification_audit FOR EACH ROW EXECUTE FUNCTION fail_verification_audit_test()");
      try {
        await assert.rejects(c.current.service.decideManual(adminToken, { requestId: pending.requestId, decision: "Approved", reason: "Test", evidenceRef: "protected:test" }), /forced audit failure/);
        assert.equal((await admin.query("SELECT status FROM manual_verification_requests WHERE id=$1", [pending.requestId])).rows[0].status, "Pending");
        await assert.rejects(proof(c), failure("INVALID_PROOF"));
      } finally { await admin.query("DROP TRIGGER fail_verification_audit_test ON verification_audit"); await admin.query("DROP FUNCTION fail_verification_audit_test()"); }
    });
    await t.test("manual rejection never verifies; approved manual registers using the same protected core", async () => {
      const rejected = await candidate(); const denied = await manual(rejected);
      await fixture.service.decideManual(adminToken, { requestId: denied.requestId, decision: "Rejected", reason: "Evidence insufficient", evidenceRef: "protected:test" });
      await assert.rejects(proof(rejected), failure("INVALID_PROOF"));
      const c = await candidate(); const pending = await manual(c);
      await fixture.service.decideManual(adminToken, { requestId: pending.requestId, decision: "Approved", reason: "Reviewed contact proof", evidenceRef: "protected:test" });
      const input = await registration(c, "manual-registered-test");
      const first = await registerWithVoucher(db, input); assert.equal(first.replayed, false);
      assert.equal((await registerWithVoucher(db, input)).registrationId, first.registrationId);
      const method = (await admin.query(`SELECT p.method FROM registration_verifications r JOIN candidate_verification_proofs p ON p.id=r.proof_id WHERE r.registration_id=$1`, [first.registrationId])).rows[0].method;
      assert.equal(method, "MANUAL");
      assert.equal((await admin.query("SELECT count(*) AS n FROM otp_challenges WHERE process_id=$1", [c.process.processId])).rows[0].n, "0");
    });
    await t.test("no proof, forged credential and other-subject proof cannot activate or redeem", async () => {
      const c = await candidate(); const input = await registration(c, "verification-missing-test");
      const count = (await admin.query("SELECT count(*) AS n FROM members")).rows[0].n;
      await assert.rejects(registerWithVoucher(db, input), failure("INVALID_PROOF"));
      await fixture.service.verifyOtp(c.process, await send(c));
      const other = await proven();
      for (const credential of [{ ...c.process, token: "a".repeat(43) }, other.process]) {
        await assert.rejects(registerWithVoucher(db, { ...input, verification: credential }), failure("INVALID_PROOF"));
      }
      assert.equal((await admin.query("SELECT count(*) AS n FROM members")).rows[0].n, count);
      const first = await registerWithVoucher(db, input);
      await assert.rejects(registerWithVoucher(db, { ...input, verification: { ...c.process, token: "a".repeat(43) } }), failure("INVALID_PROOF"));
      assert.equal((await registerWithVoucher(db, input)).registrationId, first.registrationId);
    });
    await t.test("one proof cannot register two vouchers concurrently; identical retry succeeds", async () => {
      const c = await proven(); const a = await registration(c, "proof-race-a"); const b = await registration(c, "proof-race-b");
      const results = await Promise.allSettled([registerWithVoucher(db, a), registerWithVoucher(db, b)]);
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
      const winner = results[0].status === "fulfilled" ? a : b;
      assert.equal((await registerWithVoucher(db, winner)).replayed, true);
      assert.equal((await admin.query("SELECT count(*) AS n FROM registration_verifications WHERE process_id=$1", [c.process.processId])).rows[0].n, "1");
    });
    await t.test("failure after proof consumption rolls back everything and preserves verified retry", async () => {
      const c = await proven(); const input = await registration(c, "proof-rollback-test");
      const before = (await admin.query("SELECT count(*) AS n FROM members")).rows[0].n;
      await admin.query(`CREATE FUNCTION fail_consumed_audit_test() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN IF NEW.event='CONSUMED' THEN RAISE EXCEPTION 'forced consume failure'; END IF; RETURN NEW; END; $$`);
      await admin.query("CREATE TRIGGER fail_consumed_audit_test BEFORE INSERT ON verification_audit FOR EACH ROW EXECUTE FUNCTION fail_consumed_audit_test()");
      try {
        await assert.rejects(registerWithVoucher(db, input), /forced consume failure/);
        assert.equal((await admin.query("SELECT count(*) AS n FROM members")).rows[0].n, before);
        assert.equal((await admin.query("SELECT count(*) AS n FROM registration_verifications WHERE process_id=$1", [c.process.processId])).rows[0].n, "0");
        assert.ok(await proof(c));
      } finally { await admin.query("DROP TRIGGER fail_consumed_audit_test ON verification_audit"); await admin.query("DROP FUNCTION fail_consumed_audit_test()"); }
      assert.equal((await registerWithVoucher(db, input)).replayed, false);
    });
    await t.test("expired process credentials cannot recover a registration through idempotent replay", async () => {
      const short = verificationFixture(db, { processSeconds: 2, otpSeconds: 2, proofSeconds: 2, manualProofSeconds: 2 });
      const c = await candidate(short); await short.service.verifyOtp(c.process, await send(c));
      const input = await registration(c, "expired-process-replay");
      await registerWithVoucher(db, input);
      await new Promise((resolve) => setTimeout(resolve, 2100));
      await assert.rejects(registerWithVoucher(db, input), failure("INVALID_PROOF"));
    });
  } finally {
    await pool?.end();
    if (schema) { await admin.query("ROLLBACK"); await admin.query("SET search_path TO public"); await admin.query(`DROP SCHEMA ${schema} CASCADE`); }
    await admin.end();
  }
});
