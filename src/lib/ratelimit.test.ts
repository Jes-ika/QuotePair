import { beforeEach, describe, expect, it } from "vitest";
import { clientKey, getLimiter, intEnv, secretEquals, SlidingWindowLimiter } from "./ratelimit";

const MINUTE = 60_000;

describe("SlidingWindowLimiter", () => {
  let now: number;
  beforeEach(() => {
    now = 1_000_000;
  });

  const hit = (limiter: SlidingWindowLimiter, key: string, times = 1) => {
    let last;
    for (let i = 0; i < times; i++) last = limiter.hit(key, (now += 1));
    return last!;
  };

  it("allows requests up to the limit, then refuses", () => {
    const limiter = new SlidingWindowLimiter(3, 10 * MINUTE);
    expect(hit(limiter, "a")).toMatchObject({ allowed: true, remaining: 2 });
    expect(hit(limiter, "a")).toMatchObject({ allowed: true, remaining: 1 });
    expect(hit(limiter, "a")).toMatchObject({ allowed: true, remaining: 0 });
    expect(hit(limiter, "a")).toMatchObject({ allowed: false, remaining: 0 });
  });

  it("slides: an old hit stops counting once the window has passed", () => {
    const limiter = new SlidingWindowLimiter(2, MINUTE);
    hit(limiter, "a", 2);
    expect(limiter.hit("a", now).allowed).toBe(false);
    now += MINUTE + 2; // the first hit was at now-3, the second at now-2: both expired
    expect(limiter.hit("a", now).allowed).toBe(true);
  });

  it("reports how long to wait", () => {
    const limiter = new SlidingWindowLimiter(1, MINUTE);
    const firstAt = now + 1;
    limiter.hit("a", firstAt);
    const refused = limiter.hit("a", firstAt + 20_000);
    expect(refused.allowed).toBe(false);
    expect(refused.retryAfterMs).toBe(40_000);
  });

  it("counts clients separately", () => {
    const limiter = new SlidingWindowLimiter(1, MINUTE);
    expect(limiter.hit("a", now).allowed).toBe(true);
    expect(limiter.hit("b", now).allowed).toBe(true);
    expect(limiter.hit("a", now).allowed).toBe(false);
  });

  it("does not count a refused request against the window", () => {
    const limiter = new SlidingWindowLimiter(2, MINUTE);
    hit(limiter, "a", 2);
    for (let i = 0; i < 5; i++) expect(limiter.hit("a", now).allowed).toBe(false);
    now += MINUTE + 10;
    expect(limiter.hit("a", now).allowed).toBe(true);
  });

  it("forgets its counters, bound by maxKeys", () => {
    const limiter = new SlidingWindowLimiter(1, MINUTE, 3);
    for (const key of ["a", "b", "c"]) limiter.hit(key, now);
    expect(limiter.size).toBe(3);
    limiter.hit("d", now);
    expect(limiter.size).toBe(3);
    expect(limiter.hit("a", now).allowed).toBe(true); // "a" was evicted
  });

  it("evicts the least recently used key when full", () => {
    const limiter = new SlidingWindowLimiter(5, MINUTE, 2);
    hit(limiter, "a");
    hit(limiter, "b");
    hit(limiter, "a"); // refresh "a", making "b" the least recently used
    limiter.hit("c", now); // full: evicts "b"
    expect(limiter.hit("a", now).remaining).toBe(2); // "a" kept its 2 hits
    expect(limiter.hit("b", now).remaining).toBe(4); // "b" was evicted and starts over
  });

  it("rejects nonsense settings", () => {
    expect(() => new SlidingWindowLimiter(0, MINUTE)).toThrow();
    expect(() => new SlidingWindowLimiter(1.5, MINUTE)).toThrow();
    expect(() => new SlidingWindowLimiter(1, 0)).toThrow();
  });
});

describe("getLimiter", () => {
  it("returns the same limiter for the same settings and a new one otherwise", () => {
    const a = getLimiter("test-same", 5, MINUTE);
    expect(getLimiter("test-same", 5, MINUTE)).toBe(a);
    expect(getLimiter("test-same", 6, MINUTE)).not.toBe(a);
    expect(getLimiter("test-other", 5, MINUTE)).not.toBe(a);
  });
});

describe("clientKey", () => {
  const reqWith = (headers: Record<string, string>) => new Request("http://x.test/api", { headers });

  it("gives the same client the same key, and different clients different keys", async () => {
    const a1 = await clientKey(reqWith({ "x-forwarded-for": "203.0.113.9, 150.172.238.178" }));
    const a2 = await clientKey(reqWith({ "x-forwarded-for": "203.0.113.9" }));
    const b = await clientKey(reqWith({ "x-forwarded-for": "198.51.100.4" }));
    expect(a1).toBe(a2); // only the first (client) address counts
    expect(a1).not.toBe(b);
    expect(a1).toMatch(/^[0-9a-f]{24}$/);
  });

  it("never returns the raw address", async () => {
    const key = await clientKey(reqWith({ "x-real-ip": "192.0.2.55" }));
    expect(key).not.toContain("192.0.2.55");
  });

  it("falls back to one shared key when no address is present", async () => {
    expect(await clientKey(reqWith({}))).toBe(await clientKey(reqWith({})));
  });
});

describe("intEnv", () => {
  it("reads positive integers and falls back otherwise", () => {
    expect(intEnv("12", 5)).toBe(12);
    expect(intEnv("0", 5)).toBe(5);
    expect(intEnv("-3", 5)).toBe(5);
    expect(intEnv("2.5", 5)).toBe(5);
    expect(intEnv("", 5)).toBe(5);
    expect(intEnv(undefined, 5)).toBe(5);
  });
});

describe("secretEquals", () => {
  it("compares equal secrets as equal and different ones as different", () => {
    expect(secretEquals("hunter2", "hunter2")).toBe(true);
    expect(secretEquals("hunter2", "hunter3")).toBe(false);
    expect(secretEquals("hunter2", "hunter22")).toBe(false);
    expect(secretEquals("", "")).toBe(true);
    expect(secretEquals("", "x")).toBe(false);
  });
});
