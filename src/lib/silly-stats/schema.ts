import { z } from 'zod';

const SeriesSchema = z.object({
  label: z.string(),
  unit: z.string(),
  source: z.string(),
  source_url: z.url({ protocol: /^https$/ }),
  points: z.array(z.tuple([z.number().int(), z.number()])).min(2),
});

const EntrySchema = z.object({
  id: z.string(),
  headline: z.string(),
  why_bogus: z.string(),
  category: z.string(),
  r: z.number(),
  n: z.number().int(),
  x: SeriesSchema,
  y: SeriesSchema,
});

const FileSchema = z.object({
  pairs_searched: z.number().int(),
  entries: z.array(EntrySchema).length(30),
});

export type Series = z.infer<typeof SeriesSchema>;
export type Entry = z.infer<typeof EntrySchema>;

/** Parse src/data/silly-stats.json; throws on any shape change. */
export function parseSillyStats(raw: unknown): { pairs_searched: number; entries: Entry[] } {
  return FileSchema.parse(raw);
}
