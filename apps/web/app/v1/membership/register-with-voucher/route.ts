import { getPool } from "@/lib/member-api/postgres";
import { handleRegistration, RegistrationPrerequisiteUnavailable } from "@/lib/registration/http";
import { registerWithVoucher } from "@/lib/registration/registration";

export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  return handleRegistration(request, {
    // P02 has no verified identity, consent, or package-payment evidence.
    // Keep the public endpoint closed until a trusted server-side verifier exists.
    async verifyPrerequisites() {
      throw new RegistrationPrerequisiteUnavailable();
    },
    register(input) {
      return registerWithVoucher(getPool(), input);
    },
  });
}
