import { describe, expect, it } from 'vitest';
import { ENTRY_COUNT, archiveIndices, entryIndex } from '../pick';
import { parseSillyStats } from '../schema';
import raw from '../../../data/silly-stats.json';

// Dates are built from local parts so the tests do not depend on the machine's time zone.
const day = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h);

describe('entryIndex', () => {
  it('gives the same entry all day', () => {
    expect(entryIndex(day(2026, 12, 10, 0))).toBe(entryIndex(day(2026, 12, 10, 23)));
  });

  it('gives the next entry the next day', () => {
    expect(entryIndex(day(2026, 12, 1))).toBe(0);
    expect(entryIndex(day(2026, 12, 2))).toBe(1);
    expect(entryIndex(day(2026, 12, 10))).toBe(9);
  });

  it('wraps after 30 entries', () => {
    expect(entryIndex(day(2026, 12, 30))).toBe(29);
    expect(entryIndex(day(2026, 12, 31))).toBe(0);
    expect(entryIndex(day(2027, 1, 30))).toBe(entryIndex(day(2026, 12, 31)));
  });

  it('advances by exactly one across a DST change', () => {
    // US spring-forward 2027 is March 14 (EU: March 28); a no-op in UTC, real under TZ=America/New_York.
    const before = entryIndex(day(2027, 3, 13, 23));
    expect(entryIndex(day(2027, 3, 14, 0))).toBe((before + 1) % ENTRY_COUNT);
    expect(entryIndex(day(2027, 3, 15))).toBe((before + 2) % ENTRY_COUNT);
    expect(entryIndex(day(2027, 3, 28, 12))).toBe((entryIndex(day(2027, 3, 27, 12)) + 1) % ENTRY_COUNT);
  });

  it('stays in range before the start date', () => {
    expect(entryIndex(day(2026, 11, 30))).toBe(29);
    expect(entryIndex(day(2026, 11, 1))).toBe(0);
  });
});

describe('archiveIndices', () => {
  it('is empty on the first day', () => {
    expect(archiveIndices(day(2026, 12, 1))).toEqual([]);
  });

  it('lists past days newest first and never today', () => {
    expect(archiveIndices(day(2026, 12, 4))).toEqual([2, 1, 0]);
  });

  it('caps at 29 entries after the loop wraps and excludes today', () => {
    const today = day(2027, 2, 15);
    const list = archiveIndices(today);
    expect(list).toHaveLength(29);
    expect(list).not.toContain(entryIndex(today));
    expect(list[0]).toBe((entryIndex(today) + 29) % ENTRY_COUNT);
  });
});

describe('silly-stats.json', () => {
  it('parses with 30 entries', () => {
    expect(parseSillyStats(raw).entries).toHaveLength(30);
  });
});

describe('source links', () => {
  it('rejects a non-https source_url', () => {
    const bad = structuredClone(raw);
    bad.entries[0].x.source_url = 'javascript:alert(1)';
    expect(() => parseSillyStats(bad)).toThrow();
  });
});
