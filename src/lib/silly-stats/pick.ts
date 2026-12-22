export const ENTRY_COUNT = 30;

/** First day of the rotation (local calendar date): entry 0 shows on this day. */
export const START = { year: 2026, month: 12, day: 1 };

const MS_PER_DAY = 86_400_000;

/** Whole calendar days since 1970 for a local date; immune to 23/25-hour DST days. */
export function dayNumber(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / MS_PER_DAY;
}

const START_DAY = Date.UTC(START.year, START.month - 1, START.day) / MS_PER_DAY;

/** Which entry (0-29) shows on this local date; loops every 30 days. */
export function entryIndex(date: Date): number {
  return (((dayNumber(date) - START_DAY) % ENTRY_COUNT) + ENTRY_COUNT) % ENTRY_COUNT;
}

/** Entries shown on earlier days since START, newest first, never today or later. */
export function archiveIndices(today: Date): number[] {
  const daysSinceStart = dayNumber(today) - START_DAY;
  const count = Math.min(Math.max(daysSinceStart, 0), ENTRY_COUNT - 1);
  return Array.from({ length: count }, (_, i) => (daysSinceStart - 1 - i) % ENTRY_COUNT);
}
