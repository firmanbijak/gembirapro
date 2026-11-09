import { AuthError } from "./auth";
import { InvalidSponsorCodeError } from "./service";
import { getLoginRuntime } from "../auth/environment.ts";
import { LoginError } from "../auth/primitives.ts";

export function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function authenticatedMemberId(request: Request): Promise<string> {
  // Legacy bearer JWTs cannot bypass the live session, revoke or MFA checks.
  return (await getLoginRuntime().service.authenticate(request.headers.get("cookie"))).memberId;
}

export function apiError(error: unknown): Response {
  if (error instanceof AuthError || error instanceof LoginError && error.code !== "UNAVAILABLE") return json({ error: "Unauthorized" }, 401);
  if (error instanceof InvalidSponsorCodeError) return json({ error: "Invalid sponsor code" }, 400);
  // Server details and SQL errors never go to API clients.
  return json({ error: "Service unavailable" }, 503);
}
