import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import { createMemberRepository } from "../lib/member-api/postgres.ts";
import { findActiveSponsor, getOwnProfile } from "../lib/member-api/service.ts";

const testUrl = process.env.HEPIPRO_TEST_DB_URL;
const { Client } = pg;

test("Member/Sponsor repository reads only scoped data from disposable PostgreSQL", {
  skip: !testUrl,
}, async () => {
  const client = new Client({ connectionString: testUrl });
  await client.connect();
  try {
    const database = await client.query<{ current_database: string }>("SELECT current_database()");
    assert.equal(database.rows[0].current_database, "hepipro_p02a_test");
    await client.query("BEGIN");
    try {
      const active = await client.query<{ id: string; member_code: string }>(
        "INSERT INTO members (status) VALUES ('Aktif') RETURNING id, member_code",
      );
      const inactive = await client.query<{ member_code: string }>(
        "INSERT INTO members (status) VALUES ('Nonaktif') RETURNING member_code",
      );
      const viewer = await client.query<{ id: string; member_code: string }>(
        "INSERT INTO members (status, sponsor_id) VALUES ('Aktif', $1) RETURNING id, member_code",
        [active.rows[0].id],
      );
      const repository = createMemberRepository(client);
      const profile = await getOwnProfile(repository, viewer.rows[0].id);
      assert.equal(profile?.memberCode, viewer.rows[0].member_code);
      assert.equal(profile?.sponsorCode, active.rows[0].member_code);
      assert.deepEqual(await findActiveSponsor(repository, active.rows[0].member_code), {
        memberCode: active.rows[0].member_code,
      });
      assert.equal(await findActiveSponsor(repository, inactive.rows[0].member_code), null);
      assert.equal(await getOwnProfile(repository, "999999999"), null);
    } finally {
      await client.query("ROLLBACK");
    }
  } finally {
    await client.end();
  }
});
