import { handleAuth } from "@/lib/auth/http";
import { getLoginRuntime } from "@/lib/auth/environment";

export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  return handleAuth(request, "trustedPolicy", getLoginRuntime);
}
