export type MemberProfile = {
  memberCode: string;
  status: string;
  sponsorCode: string | null;
  createdAt: string;
};

export type SponsorCandidate = { memberCode: string; status: string };

export interface MemberRepository {
  findProfileById(memberId: string): Promise<MemberProfile | null>;
  findSponsorByCode(memberCode: string): Promise<SponsorCandidate | null>;
}

export class InvalidSponsorCodeError extends Error {}

export async function getOwnProfile(repository: MemberRepository, memberId: string) {
  return repository.findProfileById(memberId);
}

export async function findActiveSponsor(repository: MemberRepository, rawCode: string) {
  const code = rawCode.toUpperCase();
  if (!/^HP[0-9]{3,}$/.test(code) || code.length > 21) {
    throw new InvalidSponsorCodeError("Invalid sponsor code");
  }
  const candidate = await repository.findSponsorByCode(code);
  if (!candidate || candidate.status !== "Aktif") return null;
  return { memberCode: candidate.memberCode };
}
