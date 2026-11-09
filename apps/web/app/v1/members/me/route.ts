import { apiError, authenticatedMemberId, json } from "@/lib/member-api/http";
import { getMemberRepository } from "@/lib/member-api/postgres";
import { getOwnProfile } from "@/lib/member-api/service";

export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  try {
    const memberId = await authenticatedMemberId(request);
    const profile = await getOwnProfile(getMemberRepository(), memberId);
    return profile ? json(profile) : json({ error: "Member not found" }, 404);
  } catch (error) {
    return apiError(error);
  }
}
