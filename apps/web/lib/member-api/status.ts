import type { PoolClient } from 'pg';
// Existing storage values; UI labels do not rename persisted membership states.
export const ACTIVE_MEMBER_STATUS='Aktif';
export const SUSPENDED_MEMBER_STATUS='Suspend';
export async function lockActiveMember(db:Pick<PoolClient,'query'>,memberId:string):Promise<boolean>{
 const row=await db.query<{status:string}>('SELECT status FROM members WHERE id=$1 FOR SHARE',[memberId]);
 return row.rows[0]?.status===ACTIVE_MEMBER_STATUS;
}
