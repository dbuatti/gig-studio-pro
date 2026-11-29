import type { SetlistSong } from '@/components/SetlistManager';
import { calculateReadiness } from '@/utils/repertoireSync';

type UnknownRecord = Record<string, unknown>;

const asText = (value: unknown): string => (typeof value === 'string' ? value : '');
const asOptionalText = (value: unknown): string | undefined => asText(value) || undefined;
const asNumber = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const asOptionalNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;
const asOptionalBoolean = (value: unknown): boolean | undefined =>
  typeof value === 'boolean' ? value : undefined;
const asStringArray = (value: unknown): string[] | undefined =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : undefined;

/** Convert database repertoire columns to the shape used by readiness scoring. */
export const mapRepertoireRowToSetlistSong = (row: UnknownRecord): SetlistSong => ({
  id: asText(row.id),
  master_id: asText(row.id),
  name: asText(row.title) || asText(row.name) || 'Untitled Track',
  artist: asText(row.artist) || 'Unknown Artist',
  artworkUrl: asOptionalText(row.artwork_url ?? row.artworkUrl),
  previewUrl: asText(row.preview_url ?? row.previewUrl) || (row.extraction_status === 'completed' ? asText(row.audio_url) : ''),
  youtubeUrl: asOptionalText(row.youtube_url ?? row.youtubeUrl),
  ugUrl: asOptionalText(row.ug_url ?? row.ugUrl),
  appleMusicUrl: asOptionalText(row.apple_music_url ?? row.appleMusicUrl),
  pdfUrl: asOptionalText(row.pdf_url ?? row.pdfUrl),
  leadsheetUrl: asOptionalText(row.leadsheet_url ?? row.leadsheetUrl),
  originalKey: asText(row.original_key ?? row.originalKey) || 'TBC',
  targetKey: asText(row.target_key ?? row.targetKey) || asText(row.original_key ?? row.originalKey) || 'TBC',
  pitch: asNumber(row.pitch),
  bpm: asOptionalText(row.bpm),
  genre: asOptionalText(row.genre),
  isMetadataConfirmed: asOptionalBoolean(row.is_metadata_confirmed ?? row.isMetadataConfirmed),
  isKeyConfirmed: asOptionalBoolean(row.is_key_confirmed ?? row.isKeyConfirmed),
  notes: asOptionalText(row.notes),
  lyrics: asOptionalText(row.lyrics),
  resources: asStringArray(row.resources) || [],
  user_tags: asStringArray(row.user_tags) || [],
  is_pitch_linked: asOptionalBoolean(row.is_pitch_linked) ?? true,
  duration_seconds: asOptionalNumber(row.duration_seconds),
  fineTune: asOptionalNumber(row.fineTune ?? row.fine_tune),
  tempo: asOptionalNumber(row.tempo),
  volume: asOptionalNumber(row.volume),
  key_preference: (row.key_preference ?? undefined) as SetlistSong['key_preference'],
  is_active: asOptionalBoolean(row.is_active),
  isApproved: asOptionalBoolean(row.is_approved),
  is_ready_to_sing: asOptionalBoolean(row.is_ready_to_sing),
  preferred_reader: (row.preferred_reader ?? undefined) as SetlistSong['preferred_reader'],
  ug_chords_text: asOptionalText(row.ug_chords_text),
  ug_chords_config: (row.ug_chords_config ?? undefined) as SetlistSong['ug_chords_config'],
  is_ug_chords_present: asOptionalBoolean(row.is_ug_chords_present),
  highest_note_original: asOptionalText(row.highest_note_original),
  audio_url: asOptionalText(row.audio_url),
  extraction_status: (row.extraction_status ?? undefined) as SetlistSong['extraction_status'],
  energy_level: (row.energy_level ?? undefined) as SetlistSong['energy_level'],
  comfort_level: asOptionalNumber(row.comfort_level) ?? 0,
  needs_improvement: asOptionalBoolean(row.needs_improvement) ?? false,
  readiness_checklist: asStringArray(row.readiness_checklist) || [],
  sheet_music_url: asOptionalText(row.sheet_music_url),
  is_ug_link_verified: asOptionalBoolean(row.is_ug_link_verified),
  metadata_source: asOptionalText(row.metadata_source),
  sync_status: (row.sync_status ?? undefined) as SetlistSong['sync_status'],
  last_sync_log: asOptionalText(row.last_sync_log),
  auto_synced: asOptionalBoolean(row.auto_synced),
  is_sheet_verified: asOptionalBoolean(row.is_sheet_verified),
  last_extracted_at: asOptionalText(row.last_extracted_at),
  source_type: asOptionalText(row.source_type),
  is_in_library: asOptionalBoolean(row.is_in_library),
  lyrics_updated_at: asOptionalText(row.lyrics_updated_at),
  chords_updated_at: asOptionalText(row.chords_updated_at),
  ug_link_updated_at: asOptionalText(row.ug_link_updated_at),
  highest_note_updated_at: asOptionalText(row.highest_note_updated_at),
  original_key_updated_at: asOptionalText(row.original_key_updated_at),
  target_key_updated_at: asOptionalText(row.target_key_updated_at),
  pdf_updated_at: asOptionalText(row.pdf_updated_at),
});

/**
 * Public visibility is based on live checklist data, never the cached score or
 * the ready-to-sing flag. A false ready flag can still lower the calculated score.
 */
export const filterPublicRepertoireSongs = <T extends UnknownRecord>(
  songs: readonly T[],
  threshold: unknown,
): T[] => {
  const numericThreshold = typeof threshold === 'number' && Number.isFinite(threshold)
    ? Math.max(0, Math.min(100, threshold))
    : 0;

  return songs.filter((song) =>
    song.is_active !== false && calculateReadiness(mapRepertoireRowToSetlistSong(song)) >= numericThreshold
  );
};

export interface PublicSetlistJunctionRow {
  id: string;
  song_id: string | null;
  isPlayed?: boolean | null;
  isplayed?: boolean | null;
  set_group?: number | null;
  sort_order?: number | null;
}

/** Preserve the junction running order while attaching the current repertoire metadata. */
export const mapSetlistJunctionSongs = (
  junctionRows: readonly PublicSetlistJunctionRow[],
  repertoireRows: readonly UnknownRecord[],
): SetlistSong[] => {
  const repertoireById = new Map(
    repertoireRows
      .filter((row) => asText(row.id))
      .map((row) => [asText(row.id), mapRepertoireRowToSetlistSong(row)]),
  );

  return junctionRows.flatMap((junction, index) => {
    const master = repertoireById.get(asText(junction.song_id));
    if (!master) return [];

    return [{
      ...master,
      id: junction.id || `${master.id}-${index}`,
      master_id: master.id,
      isPlayed: junction.isPlayed ?? junction.isplayed ?? false,
      set_group: junction.set_group ?? 1,
      sort_order: junction.sort_order ?? index,
    }];
  });
};

/** Safely read the legacy JSON snapshot only when junction rows cannot be used. */
export const parseLegacySetlistSongs = (value: unknown): SetlistSong[] => {
  if (!Array.isArray(value)) return [];

  return value.flatMap((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
    const song = item as UnknownRecord;
    const name = asText(song.name) || asText(song.title);
    if (!name) return [];

    return [{
      id: asText(song.id) || `legacy-${index}`,
      name,
      artist: asOptionalText(song.artist),
      genre: asOptionalText(song.genre),
      previewUrl: asText(song.previewUrl ?? song.preview_url),
      pitch: asNumber(song.pitch),
    }];
  });
};

/** Missing expiry means no expiry; malformed expiry fails closed. */
export const hasExpired = (expiresAt: unknown, now = Date.now()): boolean => {
  if (expiresAt === null || expiresAt === undefined || expiresAt === '') return false;
  if (typeof expiresAt !== 'string') return true;
  const expiresAtTime = Date.parse(expiresAt);
  return !Number.isFinite(expiresAtTime) || expiresAtTime <= now;
};

const isAbortError = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError';

/** Use the native share sheet when available, otherwise copy the public URL. */
export const sharePublicUrl = async (
  url: string,
  title: string,
  text?: string,
): Promise<'shared' | 'copied'> => {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text, url });
      return 'shared';
    } catch (error) {
      if (isAbortError(error)) throw error;
    }
  }

  if (typeof navigator === 'undefined' || typeof navigator.clipboard?.writeText !== 'function') {
    throw new Error('Sharing is not available in this browser.');
  }

  await navigator.clipboard.writeText(url);
  return 'copied';
};
