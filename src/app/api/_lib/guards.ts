import { NextResponse, type NextRequest } from "next/server";
import type { Settings } from "@/lib/env";
import { clientKey, getLimiter, secretEquals } from "@/lib/ratelimit";

/**
 * Checks shared by every API route: an optional deployment passcode, then a
 * per-client rate limit. Nothing here can skip a route by accident: each route
 * calls `guard()` first and returns its rejection if there is one.
 */

export type Bucket = "analyze" | "transcribe";

export interface GuardResult {
  /** A response to send instead of doing the work, or null to continue. */
  rejection: NextResponse | null;
  /** Rate-limit headers to attach to whatever response is sent. */
  headers: Record<string, string>;
}

export function jsonError(
  status: number,
  code: string,
  message: string,
  headers: Record<string, string> = {},
): NextResponse {
  return NextResponse.json(
    { error: { code, message } },
    { status, headers: { "cache-control": "no-store", ...headers } },
  );
}

export async function guard(req: NextRequest, settings: Settings, bucket: Bucket): Promise<GuardResult> {
  if (settings.passcode && !secretEquals(req.headers.get("x-qp-passcode") ?? "", settings.passcode)) {
    return {
      rejection: jsonError(401, "passcode_required", "This deployment needs a passcode."),
      headers: {},
    };
  }

  const window = settings.limits[bucket];
  const decision = getLimiter(bucket, window.limit, window.windowMs).hit(await clientKey(req));
  const retryAfterSeconds = Math.ceil(decision.retryAfterMs / 1000);
  const headers: Record<string, string> = {
    "X-RateLimit-Limit": String(decision.limit),
    "X-RateLimit-Remaining": String(decision.remaining),
  };

  if (!decision.allowed) {
    headers["Retry-After"] = String(retryAfterSeconds);
    return {
      rejection: jsonError(
        429,
        "rate_limited",
        `Too many requests. Try again in ${retryAfterSeconds} seconds.`,
        headers,
      ),
      headers,
    };
  }
  return { rejection: null, headers };
}
