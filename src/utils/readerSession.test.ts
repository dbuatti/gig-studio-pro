import { describe, expect, it } from 'vitest';
import type { SetlistSong } from '@/components/SetlistManager';
import { matchesSearch, normalizeSearch } from './searchUtils';
import { calculateReadiness } from './repertoireSync';
import {
  appendHistory,
  applyOrder,
  buildQueue,
  findInQueue,
  freshSession,
  groupHistoryByNight,
  inBand,
  loadReaderSession,
  nightKey,
  READER_SESSION_KEY,
  saveReaderSession,
  searchLibrary,
  shuffleKeys,
} from './readerSession';

const song = (id: string, name: string, overrides: Partial<SetlistSong> = {}): SetlistSong => ({
  id,
  name,
  artist: 'Artist',
  previewUrl: '',
  pitch: 0,
  ...overrides,
});

const memoryStorage = () => {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
  };
};

describe('search normalisation', () => {
  it('finds L.O.V.E when typing love', () => {
    expect(matchesSearch(['L.O.V.E'], 'love')).toBe(true);
    expect(matchesSearch(['L.O.V.E'], 'L.O.V.E')).toBe(true);
    expect(matchesSearch(['L.O.V.E'], 'l o v e')).toBe(true);
  });

  it('ignores apostrophes, hyphens, accents and trailing spaces', () => {
    expect(matchesSearch(["Don't Stop Me Now"], 'dont stop')).toBe(true);
    expect(matchesSearch(['Rock-n-Roll'], 'rock n roll')).toBe(true);
    expect(matchesSearch(['Café del Mar'], 'cafe')).toBe(true);
    expect(matchesSearch(['New York, New York'], 'new york ')).toBe(true);
    expect(normalizeSearch('  Me & Mrs. Jones ')).toBe('me and mrs jones');
  });

  it('matches words across title and artist', () => {
    expect(matchesSearch(['L.O.V.E', 'Nat King Cole'], 'love cole')).toBe(true);
    expect(matchesSearch(['My Way', 'Frank Sinatra'], 'way elvis')).toBe(false);
  });
});

describe('reader queue', () => {
  const songs = [song('a', 'Alpha'), song('b', 'Bravo'), song('c', 'Charlie'), song('d', 'Delta')];

  it('applies a saved order and appends songs added later', () => {
    const ordered = applyOrder(songs, ['c', 'a', 'gone']);
    expect(ordered.map(s => s.id)).toEqual(['c', 'a', 'b', 'd']);
  });

  it('shuffle keeps the current song first and contains every song once', () => {
    let seed = 0.42;
    const rng = () => { seed = (seed * 9301 + 49297) % 233280 / 233280; return seed; };
    const keys = shuffleKeys(['a', 'b', 'c', 'd'], 'c', rng);
    expect(keys[0]).toBe('c');
    expect([...keys].sort()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('a persisted shuffle survives a reload: same order, same song', () => {
    const storage = memoryStorage();
    const session = freshSession({ kind: 'library' }, 'b');
    session.shuffleOrder = ['d', 'b', 'a', 'c'];
    saveReaderSession(session, storage);
    const restored = loadReaderSession(storage)!;
    const queue = buildQueue(songs, restored.source, 'practice', restored.shuffleOrder);
    expect(queue.map(s => s.id)).toEqual(['d', 'b', 'a', 'c']);
    expect(findInQueue(queue, restored.currentKey)).toBe(1);
  });

  it('"Has chart" counts PDF scores, lead sheets and chords without a preferred reader', () => {
    const library = [
      song('pdf', 'Score', { pdfUrl: 'x' }),
      song('ls', 'Lead', { leadsheetUrl: 'y' }),
      song('ch', 'Chords', { ug_chords_text: 'C G Am F' }),
      song('none', 'Nothing'),
    ];
    expect(buildQueue(library, { kind: 'library' }, 'preferred', null).map(s => s.id)).toEqual(['pdf', 'ls', 'ch']);
  });

  it('readiness bands include their edges once and combine', () => {
    expect(inBand(0, 0)).toBe(true);
    expect(inBand(25, 0)).toBe(false);
    expect(inBand(25, 25)).toBe(true);
    expect(inBand(100, 75)).toBe(true);
    expect(inBand(74, 75)).toBe(false);
    const library = [song('a', 'A'), song('b', 'B', { pdfUrl: 'x' })];
    const queueAll = buildQueue(library, { kind: 'library' }, 'practice', null, []);
    expect(queueAll).toHaveLength(2);
    const lowOnly = buildQueue(library, { kind: 'library' }, 'practice', null, [0]);
    expect(lowOnly.every(s => inBand(calculateReadiness(s), 0))).toBe(true);
  });

  it('guardrails narrow the library but never a chosen setlist', () => {
    const library = [
      song('a', 'Alpha', { preferred_reader: 'fn', pdfUrl: 'x' }),
      song('b', 'Bravo'),
    ];
    expect(buildQueue(library, { kind: 'library' }, 'preferred', null).map(s => s.id)).toEqual(['a']);
    expect(buildQueue(library, { kind: 'setlist', setlistId: 's1' }, 'preferred', null).map(s => s.id)).toEqual(['a', 'b']);
  });

  it('finds setlist entries by master id', () => {
    const queue = [song('junction-1', 'Alpha', { master_id: 'm1' })];
    expect(findInQueue(queue, 'm1')).toBe(0);
    expect(findInQueue(queue, 'junction-1')).toBe(0);
    expect(findInQueue(queue, 'nope')).toBe(-1);
  });

  it('rejects corrupt saved sessions', () => {
    const storage = memoryStorage();
    storage.setItem(READER_SESSION_KEY, '{"v":1,"source":{"kind":"setlist"}}');
    expect(loadReaderSession(storage)).toBeNull();
    storage.setItem(READER_SESSION_KEY, 'not json');
    expect(loadReaderSession(storage)).toBeNull();
  });
});

describe('library search', () => {
  it('ranks exact and prefix title matches first and ignores guardrails', () => {
    const library = [
      song('1', 'Lovely Day'),
      song('2', 'L.O.V.E', { artist: 'Nat King Cole' }),
      song('3', 'Crazy Little Thing Called Love'),
      song('4', 'My Way'),
    ];
    expect(searchLibrary(library, 'love').map(s => s.id)).toEqual(['2', '1', '3']);
  });
});

describe('played history', () => {
  it('does not double-log a song revisited within 15 minutes', () => {
    const t = Date.UTC(2026, 11, 4, 22, 0);
    let h = appendHistory([], { masterId: 'm1', title: 'My Way', at: t });
    h = appendHistory(h, { masterId: 'm1', title: 'My Way', at: t + 60_000 });
    h = appendHistory(h, { masterId: 'm2', title: "That's Life", at: t + 120_000 });
    expect(h.map(e => e.masterId)).toEqual(['m2', 'm1']);
  });

  it('keeps a gig that runs past midnight on one night, in played order', () => {
    const before = new Date(2026, 11, 4, 23, 30).getTime();
    const after = new Date(2026, 11, 5, 0, 45).getTime();
    expect(nightKey(before)).toBe(nightKey(after));
    const groups = groupHistoryByNight([
      { masterId: 'b', title: 'B', at: after },
      { masterId: 'a', title: 'A', at: before },
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].entries.map(e => e.masterId)).toEqual(['a', 'b']);
  });
});
