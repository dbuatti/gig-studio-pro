/** A track from the iTunes Search API (only the fields the app reads). */
export interface ItunesTrack {
  trackId: number;
  trackName: string;
  artistName: string;
  collectionName?: string;
  artworkUrl60?: string;
  artworkUrl100?: string;
  previewUrl?: string;
  trackViewUrl?: string;
  primaryGenreName?: string;
  releaseDate?: string;
  trackTimeMillis?: number;
  trackExplicitness?: string;
}

/** A song suggested by the AI discovery function (field names vary by prompt). */
export interface SongSuggestion {
  name?: string;
  title?: string;
  artist?: string;
  artistName?: string;
  reason?: string;
  [key: string]: unknown;
}

export const suggestionTitle = (s: SongSuggestion): string => s.name || s.title || '';
export const suggestionArtist = (s: SongSuggestion): string => s.artist || s.artistName || '';
