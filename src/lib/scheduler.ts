import type { Topic } from "./types";

/**
 * When to explain a topic again. A check with nothing to review moves the
 * topic one Leitner box out; a check with any flag brings it back to box 1.
 * This is a nudge for practice, not a grade: it uses the flags as graded,
 * before the student marks any disagreement.
 */

/** Days until the next check, by box. Box 0 is "never checked". */
export const BOX_DAYS = [1, 2, 4, 8, 16] as const;
export const MAX_BOX = BOX_DAYS.length;

const DAY_MS = 86_400_000;

/** The schedule a topic carries away from one check. */
export function nextSchedule(
  topic: Pick<Topic, "box">,
  flagged: number,
  now: number,
): { box: number; dueAt: number } {
  const box = flagged > 0 ? 1 : Math.min((topic.box ?? 0) + 1, MAX_BOX);
  return { box, dueAt: now + BOX_DAYS[box - 1]! * DAY_MS };
}

/** True once the next check is due: the home page puts these topics first. */
export function isDue(topic: Pick<Topic, "dueAt">, now: number): boolean {
  return topic.dueAt !== undefined && topic.dueAt <= now;
}

/** Whole calendar days from `now` until `dueAt`, negative once it has passed. */
function daysAway(dueAt: number, now: number): number {
  const day = (t: number): number => {
    const date = new Date(t);
    date.setHours(0, 0, 0, 0);
    return date.getTime();
  };
  return Math.round((day(dueAt) - day(now)) / DAY_MS);
}

export function formatDue(dueAt: number, now: number): string {
  const days = daysAway(dueAt, now);
  if (days <= 0) return "due now";
  if (days === 1) return "due tomorrow";
  if (days <= 7) return `due in ${days} days`;
  return `due ${new Date(dueAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`;
}

/** The chip a topic card shows, or null before the first check. */
export function dueLabel(topic: Pick<Topic, "dueAt">, now: number): string | null {
  return topic.dueAt === undefined ? null : formatDue(topic.dueAt, now);
}

/** Due topics first, then never-checked, then the rest; each group keeps its order. */
export function sortForHome(topics: Topic[], now: number): Topic[] {
  const rank = (topic: Topic): number => (topic.dueAt === undefined ? 1 : isDue(topic, now) ? 0 : 2);
  return [...topics].sort((a, b) => rank(a) - rank(b));
}
