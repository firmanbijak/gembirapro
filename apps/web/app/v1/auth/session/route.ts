import { handleAuth } from "@/lib/auth/http";
import { getLoginRuntime } from "@/lib/auth/environment";

export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  return handleAuth(request, "session", getLoginRuntime);
}
