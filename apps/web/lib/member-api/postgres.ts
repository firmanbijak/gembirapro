import pg from "pg";
import type { Pool as PoolType, QueryResultRow } from "pg";
import type { MemberRepository } from "./service";

const { Pool } = pg;

type Queryable = {
  query<T extends QueryResultRow>(sql: string, values: string[]): Promise<{ rows: T[] }>;
};

type ProfileRow = {
  member_code: string;
  status: string;
  sponsor_code: string | null;
  created_at: Date;
};

type SponsorRow = { member_code: string; status: string };

export function createMemberRepository(db: Queryable): MemberRepository {
  return {
    async findProfileById(memberId) {
      const result = await db.query<ProfileRow>(
        `SELECT m.member_code, m.status, s.member_code AS sponsor_code, m.created_at
           FROM members AS m
           LEFT JOIN members AS s ON s.id = m.sponsor_id
          WHERE m.id = $1`,
        [memberId],
      );
      const row = result.rows[0];
      return row ? {
        memberCode: row.member_code,
        status: row.status,
        sponsorCode: row.sponsor_code,
        createdAt: row.created_at.toISOString(),
      } : null;
    },
    async findSponsorByCode(memberCode) {
      const result = await db.query<SponsorRow>(
        `SELECT member_code, status FROM members WHERE member_code = $1`,
        [memberCode],
      );
      const row = result.rows[0];
      return row ? { memberCode: row.member_code, status: row.status } : null;
    },
  };
}

let pool: PoolType | undefined;

export function getPool(): PoolType {
  const connectionString = process.env.HEPIPRO_DATABASE_URL;
  if (!connectionString) throw new Error("Member API database is not configured");
  pool ??= new Pool({
    connectionString,
    max: 2,
    connectionTimeoutMillis: 2_000,
    idleTimeoutMillis: 10_000,
  });
  return pool;
}

export function getMemberRepository(): MemberRepository {
  return createMemberRepository(getPool());
}
