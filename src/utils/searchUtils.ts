/**
 * Search normalisation shared by every search box in the app.
 *
 * Punctuation is ignored so "love" finds "L.O.V.E", "dont" finds "Don't" and
 * "rock n roll" finds "Rock-n-Roll". Accents and case are ignored too.
 */
export const normalizeSearch = (value: string): string =>
  (value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    // Dots and apostrophes join letters: "L.O.V.E" -> "love", "don't" -> "dont".
    .replace(/[.'‘’`]/g, '')
    .replace(/&/g, ' and ')
    // Every other non-alphanumeric character separates words.
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const compact = (value: string) => value.replace(/\s+/g, '');

/**
 * True when every word of `query` appears in at least one of `fields`, or when
 * the whole query (spaces removed) appears in a field with spaces removed, so
 * "love nat king cole" matches title "L.O.V.E" + artist "Nat King Cole".
 */
export const matchesSearch = (fields: Array<string | null | undefined>, query: string): boolean => {
  const q = normalizeSearch(query);
  if (!q) return true;
  const normalizedFields = fields.map(f => normalizeSearch(f || '')).filter(Boolean);
  if (normalizedFields.length === 0) return false;
  const qCompact = compact(q);
  if (normalizedFields.some(f => f.includes(q) || compact(f).includes(qCompact))) return true;
  const joined = normalizedFields.join(' ');
  const joinedCompact = compact(joined);
  return q.split(' ').every(token => joined.includes(token) || joinedCompact.includes(token));
};

/**
 * Relevance score for ordering results: exact title, title prefix, word
 * prefix, then anything else. Higher is better; 0 means no match.
 */
export const searchScore = (title: string, artist: string | null | undefined, query: string): number => {
  const q = normalizeSearch(query);
  if (!q) return 1;
  if (!matchesSearch([title, artist], query)) return 0;
  const t = normalizeSearch(title);
  const qc = compact(q);
  const tc = compact(t);
  if (t === q || tc === qc) return 100;
  if (t.startsWith(q) || tc.startsWith(qc)) return 80;
  if (t.split(' ').some(word => word.startsWith(q))) return 60;
  if (t.includes(q) || tc.includes(qc)) return 40;
  return 20;
};
