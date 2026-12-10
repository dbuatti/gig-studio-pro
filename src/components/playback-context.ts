import { createContext, useContext } from 'react';
import type { SetlistSong } from './SetlistManager';
import type { AudioEngineControls } from '@/hooks/use-tone-audio';

/**
 * Playback contexts + hooks, split from PlaybackProvider.tsx so the provider
 * file only exports a component (keeps React Fast Refresh working).
 */
export interface SelectSongOptions {
  /** Replace the play queue with this list (e.g. the current setlist view). */
  songs?: SetlistSong[];
  /** Friendly name for the queue (e.g. the setlist name). */
  name?: string;
  /** Force start playback. Defaults to "keep playing if we already are". */
  autoplay?: boolean;
}

/** Stable control surface — its identity never changes, so consumers that only
 *  need the controls (e.g. the sheet reader) do not re-render as audio ticks. */
export interface PlaybackActions {
  /** Start playing a whole set from `startIndex`. */
  playQueue: (songs: SetlistSong[], name?: string, startIndex?: number) => void;
  /** Load a single song, optionally replacing the queue. */
  selectSong: (song: SetlistSong, opts?: SelectSongOptions) => void;
  /** Skip to the next track (always starts playing). */
  next: (manual?: boolean) => void;
  /** Go back a track (always starts playing). */
  previous: () => void;
  /** Play / pause the current track. */
  toggle: () => void;
  /** Stop playback but keep the current song loaded. */
  stop: () => void;
  /** Stop and dismiss the player. */
  clear: () => void;
  /** Toggle continuous playback of the queue. */
  toggleAutoplay: () => void;
  /** Register the full repertoire so the player can build readiness-band queues. */
  setLibrary: (songs: SetlistSong[]) => void;
  /** Play all library songs whose readiness score falls in [min, max). */
  playReadinessBand: (min: number, max: number) => void;
}

export interface PlaybackContextValue extends PlaybackActions {
  /** The shared Tone.js audio engine. */
  audio: AudioEngineControls;
  /** The active play queue (only songs that actually have audio). */
  queue: SetlistSong[];
  /** Friendly name of the queue (setlist name, or "Shuffle All"). */
  queueName: string;
  /** Index of the active song within the queue (-1 if unknown). */
  currentIndex: number;
  /** The song currently loaded in the player. */
  activeSong: SetlistSong | null;
  /** True while the set is auto-advancing. */
  isAutoplayActive: boolean;
}

export const PlaybackActionsContext = createContext<PlaybackActions | null>(null);
export const PlaybackContext = createContext<PlaybackContextValue | null>(null);

/** Full reactive player state (re-renders as the track progresses). */
export const usePlayback = (): PlaybackContextValue => {
  const ctx = useContext(PlaybackContext);
  if (!ctx) throw new Error('usePlayback must be used within a PlaybackProvider');
  return ctx;
};

/** Stable controls only — safe to use from heavy pages without extra renders. */
export const usePlaybackActions = (): PlaybackActions => {
  const ctx = useContext(PlaybackActionsContext);
  if (!ctx) throw new Error('usePlaybackActions must be used within a PlaybackProvider');
  return ctx;
};
