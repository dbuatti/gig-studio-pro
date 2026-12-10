"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Tone from 'tone';
import { SetlistSong } from './SetlistManager';
import { useToneAudio } from '@/hooks/use-tone-audio';
import {
  PlaybackActionsContext,
  PlaybackContext,
  type PlaybackActions,
  type PlaybackContextValue,
} from './playback-context';
import { useAutoplay } from '@/hooks/use-autoplay';
import { showWarning } from '@/utils/toast';
import { getPlayableSongs } from '@/utils/playbackQueue';
import { calculateReadiness } from '@/utils/repertoireSync';

const matchIndex = (songs: SetlistSong[], song: SetlistSong | null): number =>
  songs.findIndex((s) => !!song && (s.id === song.id || (!!s.master_id && s.master_id === song.master_id)));

/**
 * Owns the single audio engine for the whole app plus the "play this set"
 * queue, so music keeps playing while the user navigates between pages.
 * Mounted once in MainLayout, above the routes.
 */
export const PlaybackProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [queue, setQueue] = useState<SetlistSong[]>([]);
  const [queueName, setQueueName] = useState('');

  const playNextRef = useRef<(manual?: boolean) => void>(() => {});
  const isAutoplayActiveRef = useRef(false);
  const queueRef = useRef<SetlistSong[]>([]);
  const activeSongRef = useRef<SetlistSong | null>(null);
  const libraryRef = useRef<SetlistSong[]>([]);

  const audio = useToneAudio(true, () => {
    // Auto-advance when a track finishes (handled in-engine, works in background).
    if (isAutoplayActiveRef.current) {
      setTimeout(() => playNextRef.current(true), 300);
    }
  });

  const autoplay = useAutoplay({
    audio,
    filteredSongs: queue,
    masterRepertoire: queue,
    isShuffleAll: false,
  });

  const { activeSong, isAutoplayActive } = autoplay;

  // Keep the latest engine / controller in refs so the stable actions can read
  // them without being recreated every render.
  const audioRef = useRef(audio);
  const autoplayRef = useRef(autoplay);
  audioRef.current = audio;
  autoplayRef.current = autoplay;

  useEffect(() => { isAutoplayActiveRef.current = isAutoplayActive; }, [isAutoplayActive]);
  useEffect(() => { playNextRef.current = autoplay.playNext; }, [autoplay.playNext]);
  useEffect(() => { queueRef.current = queue; }, [queue]);
  useEffect(() => { activeSongRef.current = activeSong; }, [activeSong]);

  // Safety net: if a set is still active but stalled when the tab returns,
  // nudge it forward.
  useEffect(() => {
    const handler = () => {
      if (document.visibilityState === 'visible' && isAutoplayActiveRef.current && !audioRef.current.isPlaying) {
        setTimeout(() => playNextRef.current(true), 800);
      }
    };
    document.addEventListener('visibilitychange', handler);
    return () => document.removeEventListener('visibilitychange', handler);
  }, []);

  // ---- Stable actions (created once) ----
  const actions = useMemo<PlaybackActions>(() => ({
    playQueue: (songs, name, startIndex = 0) => {
      const playable = getPlayableSongs(songs);
      setQueue(playable);
      setQueueName(name || '');
      if (playable.length === 0) {
        showWarning('No songs with audio in this set.');
        return;
      }
      const idx = Math.max(0, Math.min(startIndex, playable.length - 1));
      void Tone.start().catch(() => { /* resumed on next gesture */ });
      void autoplayRef.current.handleSelectSong(playable[idx], true);
    },
    selectSong: (song, opts = {}) => {
      if (opts.songs) setQueue(getPlayableSongs(opts.songs));
      if (opts.name !== undefined) setQueueName(opts.name);
      void autoplayRef.current.handleSelectSong(song, opts.autoplay ?? isAutoplayActiveRef.current);
    },
    next: (manual = true) => { autoplayRef.current.playNext(manual); },
    previous: () => {
      const songs = queueRef.current;
      const idx = matchIndex(songs, activeSongRef.current);
      if (idx > 0) {
        void autoplayRef.current.handleSelectSong(songs[idx - 1], true);
      } else {
        audioRef.current.setProgress(0);
      }
    },
    toggle: () => { void audioRef.current.togglePlayback(); },
    stop: () => {
      audioRef.current.stopPlayback();
      if (isAutoplayActiveRef.current) autoplayRef.current.toggleAutoplay();
    },
    clear: () => {
      audioRef.current.stopPlayback();
      if (isAutoplayActiveRef.current) autoplayRef.current.toggleAutoplay();
      autoplayRef.current.setActiveSong(null);
    },
    toggleAutoplay: () => { void autoplayRef.current.toggleAutoplay(); },
    setLibrary: (songs) => { libraryRef.current = songs; },
    playReadinessBand: (min, max) => {
      const band = libraryRef.current.filter((s) => {
        const score = calculateReadiness(s);
        return score >= min && score < max;
      });
      const playable = getPlayableSongs(band);
      if (playable.length === 0) {
        showWarning(`No songs with audio in that ${min}–${max}% band.`);
        return;
      }
      setQueue(playable);
      setQueueName(`${min}–${max}% readiness`);
      void Tone.start().catch(() => { /* resumed on next gesture */ });
      void autoplayRef.current.handleSelectSong(playable[0], true);
    },
  }), []);

  const currentIndex = useMemo(() => matchIndex(queue, activeSong), [queue, activeSong]);

  const value = useMemo<PlaybackContextValue>(
    () => ({ ...actions, audio, queue, queueName, currentIndex, activeSong, isAutoplayActive }),
    [actions, audio, queue, queueName, currentIndex, activeSong, isAutoplayActive],
  );

  return (
    <PlaybackActionsContext.Provider value={actions}>
      <PlaybackContext.Provider value={value}>{children}</PlaybackContext.Provider>
    </PlaybackActionsContext.Provider>
  );
};

export default PlaybackProvider;
