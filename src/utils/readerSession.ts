import type { SetlistSong } from '@/components/SetlistManager';
import { calculateReadiness } from './repertoireSync';
import { safeJsonParse } from './safeJson';
import { matchesSearch, searchScore } from './searchUtils';

/**
 * The reader is the front end of the app. A "reader session" is the one
 * source of truth for what you're reading through on stage:
 *
 *  - source:       the whole library, a setlist (optionally one set), or a
 *                  custom list handed over from the dashboard
 *  - shuffleOrder: the shuffled order, persisted so Next/Prev, search jumps
 *                  and reloads all walk the same order
 *  - currentKey:   the song you're on
 *  - detour:       a song opened from search that isn't in the list (a
 *                  request); Next/Prev/Back return you to where you left off
 *
 * It lives in localStorage so an iOS PWA reload, a trip to the dashboard or a
 * search never loses your place or your shuffle.
 */

export type ReaderSource =
  | { kind: 'library' }
  | { kind: 'setlist'; setlistId: string; setGroup?: number | null }
  | { kind: 'custom'; label: string; ids: string[] };

/** Guardrails. Values kept from the old reader modes for saved preferences. */
export type ReaderLens = 'practice' | 'preferred' | 'live';

export interface ReaderDetour {
  masterId: string;
  /** Queue song to return to. */
  returnKey: string | null;
}

export interface ReaderSession {
  v: 1;
  source: ReaderSource;
  shuffleOrder: string[] | null;
  currentKey: string | null;
  detour: ReaderDetour | null;
}

export const READER_SESSION_KEY = 'reader_session_v1';
export const READER_HISTORY_KEY = 'reader_history_v1';

export const LENS_LABELS: Record<ReaderLens, { short: string; long: string; hint: string }> = {
  practice: { short: 'All songs', long: 'All songs', hint: 'No guardrails: every song in your library.' },
  preferred: { short: 'Has chart', long: 'Songs with a chart', hint: 'Songs with a PDF score, lead sheet or chord chart.' },
  live: { short: 'Gig-ready', long: 'Gig-ready songs', hint: 'Songs with a chart that you rated singable, at 70%+ readiness.' },
};

export const masterIdOf = (s: SetlistSong): string => s.master_id || s.id;

export const isReadableChart = (s: SetlistSong): boolean =>
  !!(s.pdfUrl || s.leadsheetUrl || s.ug_chords_text || s.sheet_music_url);

export const hasPreferredReader = (s: SetlistSong): boolean =>
  !!s.preferred_reader && s.preferred_reader !== 'unsure';

export const passesLens = (s: SetlistSong, lens: ReaderLens): boolean => {
  if (lens === 'practice') return true;
  // Any chart counts: PDF score, lead sheet or chords. A "preferred reader"
  // choice is not required.
  if (lens === 'preferred') return isReadableChart(s);
  return isReadableChart(s) && calculateReadiness(s) >= 70 && (s.comfort_level || 0) > 0;
};

/** Readiness bands, by lower bound: 0–25, 25–50, 50–75, 75–100. */
export type ReadinessBand = 0 | 25 | 50 | 75;
export const READINESS_BANDS: ReadinessBand[] = [0, 25, 50, 75];
export const bandLabel = (band: ReadinessBand) => `${band}–${band + 25}%`;

export const inBand = (readiness: number, band: ReadinessBand): boolean =>
  readiness >= band && (band === 75 ? readiness <= 100 : readiness < band + 25);

/** No bands selected means every readiness. */
export const passesBands = (s: SetlistSong, bands: ReadinessBand[]): boolean =>
  bands.length === 0 || bands.some(b => inBand(calculateReadiness(s), b));

export const passesFilters = (s: SetlistSong, lens: ReaderLens, bands: ReadinessBand[] = []): boolean =>
  passesLens(s, lens) && passesBands(s, bands);

/** Guardrails only narrow browsing lists. A setlist you picked is never filtered. */
export const lensAppliesTo = (source: ReaderSource): boolean => source.kind !== 'setlist';

export const sourceKey = (source: ReaderSource): string => {
  if (source.kind === 'library') return 'library';
  if (source.kind === 'setlist') return `setlist:${source.setlistId}:${source.setGroup ?? 'all'}`;
  return `custom:${source.label}:${source.ids.length}:${source.ids.slice(0, 3).join(',')}`;
};

export const sameSource = (a: ReaderSource, b: ReaderSource) => sourceKey(a) === sourceKey(b);

/** Songs in `order`; songs missing from it (newly added) keep their natural order at the end. */
export const applyOrder = (songs: SetlistSong[], order: string[] | null): SetlistSong[] => {
  if (!order) return songs;
  const byKey = new Map(songs.map(s => [s.id, s]));
  const seen = new Set<string>();
  const ordered: SetlistSong[] = [];
  for (const key of order) {
    const song = byKey.get(key);
    if (song && !seen.has(key)) {
      ordered.push(song);
      seen.add(key);
    }
  }
  for (const song of songs) if (!seen.has(song.id)) ordered.push(song);
  return ordered;
};

/** Fisher–Yates shuffle that keeps `firstKey` at the front so you never lose your place. */
export const shuffleKeys = (keys: string[], firstKey?: string | null, rng: () => number = Math.random): string[] => {
  const rest = keys.filter(k => k !== firstKey);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return firstKey && keys.includes(firstKey) ? [firstKey, ...rest] : rest;
};

export const buildQueue = (
  sourceSongs: SetlistSong[],
  source: ReaderSource,
  lens: ReaderLens,
  shuffleOrder: string[] | null,
  bands: ReadinessBand[] = [],
): SetlistSong[] => {
  const ordered = applyOrder(sourceSongs, shuffleOrder);
  return lensAppliesTo(source) ? ordered.filter(s => passesFilters(s, lens, bands)) : ordered;
};

/** Finds a song in the queue by its own key or by master id. */
export const findInQueue = (queue: SetlistSong[], keyOrMasterId: string | null | undefined): number => {
  if (!keyOrMasterId) return -1;
  const byKey = queue.findIndex(s => s.id === keyOrMasterId);
  if (byKey !== -1) return byKey;
  return queue.findIndex(s => masterIdOf(s) === keyOrMasterId);
};

export const freshSession = (source: ReaderSource, currentKey: string | null = null): ReaderSession => ({
  v: 1,
  source,
  shuffleOrder: null,
  currentKey,
  detour: null,
});

const isValidSource = (value: unknown): value is ReaderSource => {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  if (v.kind === 'library') return true;
  if (v.kind === 'setlist') return typeof v.setlistId === 'string' && v.setlistId.length > 0;
  if (v.kind === 'custom') return typeof v.label === 'string' && Array.isArray(v.ids);
  return false;
};

export const loadReaderSession = (storage: Pick<Storage, 'getItem'> = localStorage): ReaderSession | null => {
  const parsed = safeJsonParse<Partial<ReaderSession> | null>(storage.getItem(READER_SESSION_KEY), null);
  if (!parsed || parsed.v !== 1 || !isValidSource(parsed.source)) return null;
  return {
    v: 1,
    source: parsed.source,
    shuffleOrder: Array.isArray(parsed.shuffleOrder) ? parsed.shuffleOrder.filter(k => typeof k === 'string') : null,
    currentKey: typeof parsed.currentKey === 'string' ? parsed.currentKey : null,
    detour: parsed.detour && typeof parsed.detour.masterId === 'string'
      ? { masterId: parsed.detour.masterId, returnKey: parsed.detour.returnKey ?? null }
      : null,
  };
};

export const saveReaderSession = (session: ReaderSession, storage: Pick<Storage, 'setItem'> = localStorage) => {
  try {
    storage.setItem(READER_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Storage full or unavailable: the in-memory session still works.
  }
};

/**
 * Starts a reader session from anywhere in the app (dashboard buttons etc.)
 * and returns the path to navigate to.
 */
export const startReaderSession = (
  source: ReaderSource,
  options: { startId?: string | null; shuffle?: boolean; shuffleKeys?: string[] } = {},
): string => {
  const session = freshSession(source, options.startId ?? null);
  const keys = options.shuffleKeys ?? (source.kind === 'custom' ? source.ids : null);
  if (options.shuffle && keys && keys.length > 0) {
    session.shuffleOrder = shuffleKeys(keys, options.startId ?? null);
    session.currentKey = session.shuffleOrder[0] ?? null;
  }
  saveReaderSession(session);
  sessionStorage.removeItem('reader_current_song_id');
  return '/sheet-reader';
};

/** Search the whole library. Guardrails never hide search results. */
export const searchLibrary = (songs: SetlistSong[], query: string, limit = 60): SetlistSong[] => {
  if (!query.trim()) return [];
  return songs
    .map(song => ({ song, score: searchScore(song.name || '', song.artist, query) + (matchesSearch(song.user_tags || [], query) ? 1 : 0) }))
    .filter(r => r.score > 0 || matchesSearch([r.song.name, r.song.artist, ...(r.song.user_tags || [])], query))
    .sort((a, b) => b.score - a.score || (a.song.name || '').localeCompare(b.song.name || ''))
    .slice(0, limit)
    .map(r => r.song);
};

// ---------------------------------------------------------------------------
// Played history: a record of what you actually played tonight.
// ---------------------------------------------------------------------------

export interface PlayedEntry {
  masterId: string;
  title: string;
  artist?: string;
  at: number;
  context?: string;
}

const HISTORY_CAP = 400;

export const loadHistory = (storage: Pick<Storage, 'getItem'> = localStorage): PlayedEntry[] => {
  const parsed = safeJsonParse<PlayedEntry[]>(storage.getItem(READER_HISTORY_KEY), []);
  return Array.isArray(parsed) ? parsed.filter(e => e && typeof e.masterId === 'string' && typeof e.at === 'number') : [];
};

/** Adds an entry unless the same song was already logged in the last 15 minutes. */
export const appendHistory = (history: PlayedEntry[], entry: PlayedEntry): PlayedEntry[] => {
  const recentSame = history.find(e => e.masterId === entry.masterId && entry.at - e.at < 15 * 60 * 1000);
  if (recentSame) return history;
  return [entry, ...history].slice(0, HISTORY_CAP);
};

export const saveHistory = (history: PlayedEntry[], storage: Pick<Storage, 'setItem'> = localStorage) => {
  try {
    storage.setItem(READER_HISTORY_KEY, JSON.stringify(history));
  } catch {
    // ignore
  }
};

/** A gig that runs past midnight counts as one night (the day rolls over at 6am). */
export const nightKey = (at: number): string => {
  const d = new Date(at - 6 * 60 * 60 * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const groupHistoryByNight = (history: PlayedEntry[]): Array<{ night: string; entries: PlayedEntry[] }> => {
  const groups = new Map<string, PlayedEntry[]>();
  for (const entry of history) {
    const key = nightKey(entry.at);
    const list = groups.get(key) || [];
    list.push(entry);
    groups.set(key, list);
  }
  return Array.from(groups.entries())
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    // Within a night, list in the order played.
    .map(([night, entries]) => ({ night, entries: [...entries].sort((a, b) => a.at - b.at) }));
};

export const formatNightForCopy = (night: string, entries: PlayedEntry[]): string => {
  const lines = entries.map((e, i) => {
    const time = new Date(e.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return `${i + 1}. ${e.title}${e.artist ? ` - ${e.artist}` : ''} (${time})`;
  });
  return [`Songs played ${night}`, ...lines].join('\n');
};
