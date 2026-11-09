import { apiError, authenticatedMemberId, json } from "@/lib/member-api/http";
import { getMemberRepository } from "@/lib/member-api/postgres";
import { findActiveSponsor } from "@/lib/member-api/service";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  context: { params: Promise<{ code: string }> },
): Promise<Response> {
  try {
    await authenticatedMemberId(request);
    const { code } = await context.params;
    const sponsor = await findActiveSponsor(getMemberRepository(), code);
    return sponsor ? json(sponsor) : json({ error: "Sponsor not found" }, 404);
  } catch (error) {
    return apiError(error);
  }
}
