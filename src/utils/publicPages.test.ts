import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  filterPublicRepertoireSongs,
  hasExpired,
  mapSetlistJunctionSongs,
  parseLegacySetlistSongs,
  sharePublicUrl,
} from './publicPages';

const readySong = {
  id: 'ready-song',
  title: 'Ready Song',
  artist: 'Test Artist',
  is_active: true,
  readiness_score: 0,
  readiness_checklist: [],
  pdf_url: 'https://example.com/score.pdf',
  preferred_reader: 'fn',
  original_key: 'C',
  target_key: 'D',
  highest_note_original: 'A5',
  is_key_confirmed: true,
  lyrics: 'A complete set of lyrics that is comfortably longer than twenty characters.',
  ug_chords_text: 'C  G  Am  F  C  G  F  C',
  notes: 'Watch the bridge and leave space for the final chord.',
  comfort_level: 5,
  is_ready_to_sing: false,
};

describe('filterPublicRepertoireSongs', () => {
  it('uses calculated readiness instead of the stale database score', () => {
    const songs = [
      readySong,
      { id: 'not-started', title: 'Not Started', is_active: true, readiness_score: 100 },
      { ...readySong, id: 'inactive', title: 'Inactive', is_active: false },
    ];

    expect(filterPublicRepertoireSongs(songs, 75).map((song) => song.id)).toEqual(['ready-song']);
    expect(filterPublicRepertoireSongs(songs, 100)).toEqual([]);
  });

  it('does not treat is_ready_to_sing as an independent visibility gate', () => {
    expect(filterPublicRepertoireSongs([readySong], 0)).toHaveLength(1);
  });

  it('normalizes missing and out-of-range thresholds', () => {
    expect(filterPublicRepertoireSongs([readySong], undefined)).toHaveLength(1);
    expect(filterPublicRepertoireSongs([readySong], -20)).toHaveLength(1);
    expect(filterPublicRepertoireSongs([readySong], 120)).toEqual([]);
  });
});

describe('mapSetlistJunctionSongs', () => {
  it('maps repertoire metadata and preserves junction order and identity', () => {
    const result = mapSetlistJunctionSongs(
      [
        { id: 'junction-b', song_id: 'song-b', sort_order: 0, set_group: 2, isplayed: true },
        { id: 'junction-a', song_id: 'song-a', sort_order: 1, set_group: 2 },
      ],
      [
        { id: 'song-a', title: 'Alpha', artist: 'Artist A', genre: 'Pop' },
        { id: 'song-b', title: 'Beta', artist: 'Artist B', genre: 'Rock' },
      ],
    );

    expect(result.map((song) => song.name)).toEqual(['Beta', 'Alpha']);
    expect(result[0]).toMatchObject({
      id: 'junction-b',
      master_id: 'song-b',
      sort_order: 0,
      set_group: 2,
      isPlayed: true,
    });
  });

  it('skips stale junction references without changing the remaining order', () => {
    const result = mapSetlistJunctionSongs(
      [
        { id: 'first', song_id: 'missing', sort_order: 0 },
        { id: 'second', song_id: 'available', sort_order: 1 },
      ],
      [{ id: 'available', title: 'Still here' }],
    );

    expect(result.map((song) => song.id)).toEqual(['second']);
  });
});

describe('parseLegacySetlistSongs', () => {
  it('accepts legacy song snapshots and ignores malformed entries', () => {
    const result = parseLegacySetlistSongs([
      { id: 'legacy-id', name: 'Old Favorite', artist: 'Legacy Artist', genre: 'Jazz' },
      { title: 'Title Field' },
      null,
      'invalid',
      { artist: 'No title' },
    ]);

    expect(result.map((song) => song.name)).toEqual(['Old Favorite', 'Title Field']);
    expect(result[0]).toMatchObject({ id: 'legacy-id', artist: 'Legacy Artist', genre: 'Jazz' });
  });

  it('returns an empty list for unavailable or non-array JSON', () => {
    expect(parseLegacySetlistSongs(null)).toEqual([]);
    expect(parseLegacySetlistSongs({ songs: [] })).toEqual([]);
  });
});

describe('hasExpired', () => {
  const now = Date.parse('2026-11-30T12:00:00.000Z');

  it('allows sessions without an expiry', () => {
    expect(hasExpired(null, now)).toBe(false);
    expect(hasExpired(undefined, now)).toBe(false);
    expect(hasExpired('', now)).toBe(false);
  });

  it('expires past and malformed timestamps but allows future timestamps', () => {
    expect(hasExpired('2026-11-30T11:59:59.000Z', now)).toBe(true);
    expect(hasExpired('2026-11-30T12:00:00.000Z', now)).toBe(true);
    expect(hasExpired('2026-11-30T12:00:01.000Z', now)).toBe(false);
    expect(hasExpired('not-a-date', now)).toBe(true);
  });
});

describe('sharePublicUrl', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses the native share sheet when available', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const writeText = vi.fn();
    vi.stubGlobal('navigator', { share, clipboard: { writeText } });

    await expect(sharePublicUrl('https://example.com/gig/ABC', 'Tonight', 'My setlist')).resolves.toBe('shared');
    expect(share).toHaveBeenCalledWith({ title: 'Tonight', text: 'My setlist', url: 'https://example.com/gig/ABC' });
    expect(writeText).not.toHaveBeenCalled();
  });

  it('copies the URL when native sharing is missing or rejected', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });

    await expect(sharePublicUrl('https://example.com/setlist/123', 'Setlist')).resolves.toBe('copied');
    expect(writeText).toHaveBeenCalledWith('https://example.com/setlist/123');

    vi.stubGlobal('navigator', {
      share: vi.fn().mockRejectedValue(new Error('Share sheet failed')),
      clipboard: { writeText },
    });
    await expect(sharePublicUrl('https://example.com/setlist/123', 'Setlist')).resolves.toBe('copied');
  });

  it('does not copy after the user cancels the native share sheet', async () => {
    const cancelError = Object.assign(new Error('Cancelled'), { name: 'AbortError' });
    const writeText = vi.fn();
    vi.stubGlobal('navigator', {
      share: vi.fn().mockRejectedValue(cancelError),
      clipboard: { writeText },
    });

    await expect(sharePublicUrl('https://example.com/gig/ABC', 'Tonight')).rejects.toMatchObject({ name: 'AbortError' });
    expect(writeText).not.toHaveBeenCalled();
  });

  it('reports when neither sharing nor clipboard access is available', async () => {
    vi.stubGlobal('navigator', {});
    await expect(sharePublicUrl('https://example.com/gig/ABC', 'Tonight')).rejects.toThrow('Sharing is not available');
  });
});
