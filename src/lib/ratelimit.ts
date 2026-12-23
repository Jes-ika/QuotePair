/**
 * Per-client sliding-window rate limiting for the API routes. In-memory: each
 * server instance keeps its own counters, so the effective limit is this many
 * requests per instance, not per deployment. Keys are salted hashes of the
 * client IP; the salt is random per process, so raw addresses are never kept
 * and hashes cannot be compared across restarts.
 */

export interface RateDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Milliseconds until the window allows the next request. 0 when allowed. */
  retryAfterMs: number;
}

export class SlidingWindowLimiter {
  /** Timestamps per key, oldest first. Map order tracks most recently used. */
  private readonly hits = new Map<string, number[]>();

  constructor(
    readonly limit: number,
    readonly windowMs: number,
    private readonly maxKeys = 5000,
  ) {
    if (!Number.isInteger(limit) || limit < 1) throw new Error("limit must be a positive integer");
    if (!Number.isFinite(windowMs) || windowMs <= 0) throw new Error("windowMs must be positive");
  }

  /** Records a hit for `key` and reports whether the window allowed it. */
  hit(key: string, now: number = Date.now()): RateDecision {
    const since = now - this.windowMs;
    let times = this.hits.get(key);
    if (times) {
      let firstValid = 0;
      while (firstValid < times.length && times[firstValid]! <= since) firstValid += 1;
      if (firstValid > 0) times = times.slice(firstValid);
    } else {
      times = [];
      this.evictOldestIfFull();
    }

    if (times.length >= this.limit) {
      this.hits.set(key, times);
      return {
        allowed: false,
        limit: this.limit,
        remaining: 0,
        retryAfterMs: Math.max(1, times[0]! + this.windowMs - now),
      };
    }

    times.push(now);
    this.hits.delete(key);
    this.hits.set(key, times);
    return { allowed: true, limit: this.limit, remaining: this.limit - times.length, retryAfterMs: 0 };
  }

  /** Number of keys currently tracked. */
  get size(): number {
    return this.hits.size;
  }

  private evictOldestIfFull(): void {
    while (this.hits.size >= this.maxKeys) {
      const oldest = this.hits.keys().next().value;
      if (oldest === undefined) return;
      this.hits.delete(oldest);
    }
  }
}

// ---------------------------------------------------------------------------
// Process-wide registry (survives dev-server hot reloads)
// ---------------------------------------------------------------------------

interface Registry {
  limiters: Map<string, SlidingWindowLimiter>;
  salt: string;
}

function registry(): Registry {
  const g = globalThis as typeof globalThis & { __qpRateRegistry?: Registry };
  g.__qpRateRegistry ??= { limiters: new Map(), salt: crypto.randomUUID() };
  return g.__qpRateRegistry;
}

/** Returns the shared limiter for `name` with the given settings. */
export function getLimiter(name: string, limit: number, windowMs: number): SlidingWindowLimiter {
  const reg = registry();
  const key = `${name}:${limit}:${windowMs}`;
  let limiter = reg.limiters.get(key);
  if (!limiter) {
    limiter = new SlidingWindowLimiter(limit, windowMs);
    reg.limiters.set(key, limiter);
  }
  return limiter;
}

/** A positive integer from an environment variable, or `fallback`. */
export function intEnv(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * A stable, non-reversible key for the caller: a salted hash of its IP, taken
 * from the proxy headers a platform like Vercel sets. Falls back to one shared
 * key when no address is available (local development).
 */
export async function clientKey(req: Request): Promise<string> {
  const forwarded = req.headers.get("x-forwarded-for");
  const address =
    (forwarded ? forwarded.split(",")[0]!.trim() : "") ||
    req.headers.get("x-real-ip")?.trim() ||
    "local";
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${registry().salt}:${address}`),
  );
  return Array.from(new Uint8Array(digest).slice(0, 12))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** Constant-time comparison of two short secrets. */
export function secretEquals(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  let diff = left.length ^ right.length;
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  }
  return diff === 0;
}
