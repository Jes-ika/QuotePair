import { describe, expect, it } from "vitest";
import type { Topic } from "./types";
import { BOX_DAYS, dueLabel, formatDue, isDue, MAX_BOX, nextSchedule, sortForHome } from "./scheduler";

const DAY = 86_400_000;

describe("nextSchedule", () => {
  it("starts at box 1 after a first clean check, due in one day", () => {
    const schedule = nextSchedule({}, 0, 1_000);
    expect(schedule).toEqual({ box: 1, dueAt: 1_000 + BOX_DAYS[0]! * DAY });
  });

  it("moves a clean check one box out", () => {
    expect(nextSchedule({ box: 2 }, 0, 0)).toEqual({ box: 3, dueAt: BOX_DAYS[2]! * DAY });
  });

  it("never passes the last box", () => {
    expect(nextSchedule({ box: MAX_BOX }, 0, 0).box).toBe(MAX_BOX);
  });

  it("one flag brings the topic back to box 1, however deep it was", () => {
    expect(nextSchedule({ box: MAX_BOX }, 1, 0)).toEqual({ box: 1, dueAt: BOX_DAYS[0]! * DAY });
    expect(nextSchedule({ box: 4 }, 7, 0).box).toBe(1);
  });
});

describe("isDue and formatDue", () => {
  it("counts the moment it is due", () => {
    expect(isDue({ dueAt: 500 }, 500)).toBe(true);
    expect(isDue({ dueAt: 501 }, 500)).toBe(false);
  });

  it("treats a topic with no schedule as never due", () => {
    expect(isDue({}, 0)).toBe(false);
  });

  it("works in whole calendar days, not 24-hour windows", () => {
    // 23:50 tonight is still today.
    const now = new Date(2026, 11, 30, 22, 0).getTime();
    const tonight = new Date(2026, 11, 30, 23, 50).getTime();
    expect(formatDue(tonight, now)).toBe("due now");
  });

  it("labels tomorrow and the next few days", () => {
    const now = new Date(2026, 11, 30, 9, 0).getTime();
    expect(formatDue(now + DAY, now)).toBe("due tomorrow");
    expect(formatDue(now + 3 * DAY, now)).toBe("due in 3 days");
  });

  it("switches to a date past a week out", () => {
    const now = new Date(2026, 11, 30, 9, 0).getTime();
    // The day-month order depends on the machine's locale.
    expect(formatDue(now + 12 * DAY, now)).toMatch(/^due (11 Jan|Jan 11)$/);
  });

  it("is null before the first check", () => {
    expect(dueLabel({}, 0)).toBeNull();
    expect(dueLabel({ dueAt: 0 }, 0)).toBe("due now");
  });
});

describe("sortForHome", () => {
  const topic = (id: string, dueAt?: number): Topic => ({
    id,
    title: id,
    notes: "notes",
    createdAt: 0,
    updatedAt: 0,
    ...(dueAt === undefined ? {} : { dueAt }),
  });

  it("puts due topics first, then unchecked, then the rest", () => {
    const sorted = sortForHome(
      [topic("later", 200), topic("fresh"), topic("due", 50), topic("untouched")],
      100,
    );
    expect(sorted.map((entry) => entry.id)).toEqual(["due", "fresh", "untouched", "later"]);
  });

  it("keeps the given order inside each group", () => {
    const sorted = sortForHome([topic("a", 10), topic("b", 20), topic("c"), topic("d")], 15);
    expect(sorted.map((entry) => entry.id)).toEqual(["a", "c", "d", "b"]);
  });
});
