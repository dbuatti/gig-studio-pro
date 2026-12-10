"use client";

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/components/auth-context';
import { SetlistSong, UGChordsConfig } from '@/components/SetlistManager';
import { mapRepertoireRowToSetlistSong } from '@/utils/publicPages';
import { Button } from '@/components/ui/button';
import { Loader2, Sparkles, SlidersHorizontal, FileText, AlertTriangle, CornerUpLeft } from 'lucide-react';
import { cn } from '@/lib/utils';
import { DEFAULT_UG_CHORDS_CONFIG } from '@/utils/constants';
import { useSettings } from '@/hooks/use-settings';
import { calculateReadiness, syncToMasterRepertoire } from '@/utils/repertoireSync';
import { showError, showSuccess, showInfo } from '@/utils/toast';
import UGChordsReader from '@/components/UGChordsReader';
import { useToneAudio } from '@/hooks/use-tone-audio';
import { usePlaybackActions } from '@/components/playback-context';
import { calculateSemitones } from '@/utils/keyUtils';
import { useReaderSettings } from '@/hooks/use-reader-settings';
import SheetReaderHeader from '@/components/SheetReaderHeader';
import ReaderBrowser, { type BrowserTab, type ReaderResourceChoice, type SetlistSummary } from '@/components/reader/ReaderBrowser';
import { useHarmonicSync } from '@/hooks/use-harmonic-sync';
import ReadinessWizardModal from '@/components/ReadinessWizardModal';
import { AnimatePresence } from 'framer-motion';
import { Document, Page, pdfjs } from 'react-pdf';
import { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import { useDrag } from '@use-gesture/react';
import { animated } from '@react-spring/web';
import SheetReaderAudioPlayer from '@/components/SheetReaderAudioPlayer';
import LinkEditorOverlay from '@/components/LinkEditorOverlay';
import LinkDisplayOverlay, { SheetLink } from '@/components/LinkDisplayOverlay';
import LinkSizeModal from '@/components/LinkSizeModal';
import SongInfoOverlay from '@/components/SongInfoOverlay';
import KeyReminderPill from '@/components/KeyReminderPill';
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useIsMobile } from '@/hooks/use-mobile';
import { useWakeLock } from '@/hooks/use-wake-lock';
import {
  LENS_LABELS, appendHistory, buildQueue, findInQueue, freshSession, isReadableChart, loadHistory,
  loadReaderSession, masterIdOf, sameSource, saveHistory, saveReaderSession, shuffleKeys, sourceKey,
  lensAppliesTo, type PlayedEntry, type ReaderLens, type ReaderSession, type ReaderSource, type ReadinessBand,
} from '@/utils/readerSession';
import { safeJsonParse } from '@/utils/safeJson';

// Ensure worker is configured
pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.js';

export type ChartType = 'pdf' | 'leadsheet' | 'chords';

/** Fraction of the page width on each side that turns pages when tapped. */
const EDGE_ZONE = 0.28;
/** A touch that moves further than this (px) is a scroll/drag, not a tap. */
const TAP_SLOP = 12;
/** Seconds on a song before it's logged as played. */
const PLAYED_AFTER_MS = 20_000;

interface UndoEntry {
  masterId: string;
  name: string;
  artist?: string;
  label: string;
  prev: Partial<SetlistSong>;
  at: number;
}

const UNDO_DEFAULTS: Partial<Record<keyof SetlistSong, unknown>> = {
  comfort_level: 0,
  is_ready_to_sing: false,
  pitch: 0,
};

const describeUpdate = (updates: Partial<SetlistSong>): string => {
  if ('pitch' in updates || 'targetKey' in updates) return 'key change';
  if ('comfort_level' in updates || 'is_ready_to_sing' in updates) return 'rating';
  if ('preferred_reader' in updates) return 'chart choice';
  return 'edit';
};

const loadLens = (): ReaderLens => {
  const saved = localStorage.getItem('reader_mode');
  return saved === 'practice' || saved === 'preferred' || saved === 'live' ? saved : 'practice';
};

const SheetReaderMode: React.FC = () => {
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const { songId: routeSongId } = useParams<{ songId?: string }>();
  const { user } = useAuth();
  const userId = user?.id;
  const {
    keyPreference: globalKeyPreference,
    preventStageKeyOverwrite,
    disablePortraitPdfScroll,
    ugChordsFontFamily,
    ugChordsFontSize,
    ugChordsChordBold,
    ugChordsChordColor,
    ugChordsLineSpacing,
    ugChordsTextAlign,
  } = useSettings();
  const { forceReaderResource, updateSetting: updateReaderSetting } = useReaderSettings();
  const readerResource: ReaderResourceChoice =
    forceReaderResource === 'force-pdf' ? 'force-pdf'
      : forceReaderResource === 'force-chords' || forceReaderResource === 'force-ug' ? 'force-chords'
      : 'default';

  // ---------------------------------------------------------------------------
  // Library, setlists and the reader session (the one source of truth)
  // ---------------------------------------------------------------------------
  const [fullMasterRepertoire, setFullMasterRepertoire] = useState<SetlistSong[]>([]);
  const masterRef = useRef<SetlistSong[]>([]);
  masterRef.current = fullMasterRepertoire;
  const [masterLoaded, setMasterLoaded] = useState(false);
  const [setlists, setSetlists] = useState<SetlistSummary[]>([]);
  const [setlistSongs, setSetlistSongs] = useState<SetlistSong[]>([]);
  const [loadedSourceKey, setLoadedSourceKey] = useState<string | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [session, setSession] = useState<ReaderSession>(() => loadReaderSession() || freshSession({ kind: 'library' }));
  useEffect(() => { saveReaderSession(session); }, [session]);
  const [lens, setLens] = useState<ReaderLens>(loadLens);
  const [history, setHistory] = useState<PlayedEntry[]>(() => loadHistory());
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);

  const [browserOpen, setBrowserOpen] = useState(false);
  const [browserTab, setBrowserTabState] = useState<BrowserTab>(() => {
    const saved = localStorage.getItem('reader_browser_tab');
    return saved === 'current' || saved === 'setlists' || saved === 'library' || saved === 'played' ? saved : 'current';
  });
  const setBrowserTab = useCallback((tab: BrowserTab) => {
    setBrowserTabState(tab);
    localStorage.setItem('reader_browser_tab', tab);
  }, []);
  const [focusSearchToken, setFocusSearchToken] = useState(0);
  const [clearSearchToken, setClearSearchToken] = useState(0);
  const [bands, setBands] = useState<ReadinessBand[]>(() => {
    const saved = safeJsonParse<number[]>(localStorage.getItem('reader_readiness_bands'), []);
    return (Array.isArray(saved) ? saved : []).filter((b): b is ReadinessBand => b === 0 || b === 25 || b === 50 || b === 75);
  });
  const handleBandsChange = useCallback((next: ReadinessBand[]) => {
    setBands(next);
    localStorage.setItem('reader_readiness_bands', JSON.stringify(next));
  }, []);
  const [isReadinessWizardOpen, setIsReadinessWizardOpen] = useState(false);
  const [isAudioPlayerVisible, setIsAudioPlayerVisible] = useState(() => localStorage.getItem('reader_audio_player') !== 'hidden');
  const [isPortrait, setIsPortrait] = useState(window.innerHeight > window.innerWidth);
  const [isZenMode, setIsZenMode] = useState(false);
  const [showKeyReminder, setShowKeyReminder] = useState(false);
  const [tapZonesEnabled, setTapZonesEnabled] = useState(() => localStorage.getItem('reader_tap_zones') !== 'off');
  const [edgeFlash, setEdgeFlash] = useState<'left' | 'right' | null>(null);
  useWakeLock(true);

  const srcKey = sourceKey(session.source);
  const sourceSongs = useMemo<SetlistSong[]>(() => {
    const src = session.source;
    if (src.kind === 'library') return fullMasterRepertoire;
    if (src.kind === 'custom') {
      const byId = new Map(fullMasterRepertoire.map(s => [s.id, s]));
      return src.ids.map(id => byId.get(id)).filter(Boolean) as SetlistSong[];
    }
    return setlistSongs;
  }, [session.source, fullMasterRepertoire, setlistSongs]);

  const sourceReady = masterLoaded && (session.source.kind !== 'setlist' || loadedSourceKey === srcKey);

  const queue = useMemo(
    () => buildQueue(sourceSongs, session.source, lens, session.shuffleOrder, bands),
    [sourceSongs, session.source, lens, session.shuffleOrder, bands],
  );

  const detourSong = useMemo(
    () => (session.detour ? fullMasterRepertoire.find(s => s.id === session.detour!.masterId) || null : null),
    [session.detour, fullMasterRepertoire],
  );
  const isDetour = !!detourSong;
  const queueIndex = useMemo(() => {
    const idx = findInQueue(queue, session.currentKey);
    return idx === -1 && queue.length > 0 ? 0 : idx;
  }, [queue, session.currentKey]);
  const queueSong = queueIndex >= 0 ? queue[queueIndex] : null;
  const currentSong = detourSong || queueSong;
  const currentMasterId = currentSong ? masterIdOf(currentSong) : null;

  const queueLabel = useMemo(() => {
    const src = session.source;
    if (src.kind === 'library') {
      const parts = ['Library'];
      if (lens !== 'practice') parts.push(LENS_LABELS[lens].short);
      if (bands.length > 0) parts.push(bands.map(b => `${b}–${b + 25}%`).join(', '));
      return parts.join(' · ');
    }
    if (src.kind === 'custom') return src.label;
    const setlist = setlists.find(s => s.id === src.setlistId);
    const name = setlist?.name || 'Setlist';
    if (src.setGroup == null) return name;
    const setName = setlist?.set_names?.[String(src.setGroup)] || (src.setGroup === 99 ? 'Spares' : `Set ${src.setGroup}`);
    return `${name} · ${setName}`;
  }, [session.source, setlists, lens, bands]);

  const loadSetlistSongs = useCallback(async (setlistId: string): Promise<SetlistSong[]> => {
    const { data, error } = await supabase
      .from('setlist_songs')
      .select('song_id, id, isPlayed, sort_order, set_group')
      .eq('setlist_id', setlistId)
      .order('sort_order', { ascending: true });
    if (error) throw error;
    const byId = new Map(masterRef.current.map(s => [s.id, s]));
    const rows = (data || []) as Array<{ song_id: string; id: string; isPlayed: boolean | null; sort_order: number | null; set_group: number | null }>;
    return rows
      .map((j, i) => {
        const master = byId.get(j.song_id);
        return master ? { song: { ...master, id: j.id, master_id: master.id, isPlayed: !!j.isPlayed, set_group: j.set_group || 1 }, order: j.sort_order ?? i } : null;
      })
      .filter(Boolean)
      // Sets in order, then each set's own running order.
      .sort((a, b) => (a!.song.set_group! - b!.song.set_group!) || (a!.order - b!.order))
      .map(r => r!.song);
  }, []);

  const loadLibrary = useCallback(async () => {
    if (!userId) return;
    setInitialLoading(true);
    setLoadError(null);
    try {
      const [{ data: masterData, error: masterError }, { data: setlistData }] = await Promise.all([
        supabase.from('repertoire').select('*').eq('user_id', userId).order('title'),
        supabase.from('setlists').select('id, name, set_names, created_at').eq('user_id', userId).order('created_at', { ascending: false }),
      ]);
      if (masterError) throw masterError;
      const list: SetlistSong[] = (masterData || []).map((row) => {
        const mapped = mapRepertoireRowToSetlistSong(row);
        return { ...mapped, ug_chords_config: mapped.ug_chords_config || DEFAULT_UG_CHORDS_CONFIG };
      });
      masterRef.current = list;
      setFullMasterRepertoire(list);
      setSetlists((setlistData || []).map((r) => ({
        id: r.id,
        name: r.name,
        set_names: (r.set_names && typeof r.set_names === 'object' ? r.set_names : null) as Record<string, string> | null,
        created_at: r.created_at,
      })));
      setMasterLoaded(true);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      setLoadError(message);
      showError(`Failed to load songs: ${message}`);
    } finally {
      setInitialLoading(false);
    }
  }, [userId]);

  useEffect(() => { loadLibrary(); }, [loadLibrary]);

  // Load the songs of a setlist source.
  useEffect(() => {
    if (!masterLoaded || session.source.kind !== 'setlist') return;
    const src = session.source;
    let cancelled = false;
    loadSetlistSongs(src.setlistId)
      .then(songs => {
        if (cancelled) return;
        setSetlistSongs(src.setGroup == null ? songs : songs.filter(s => (s.set_group || 1) === src.setGroup));
        setLoadedSourceKey(srcKey);
      })
      .catch(err => {
        if (cancelled) return;
        showError(`Couldn't open that setlist: ${err instanceof Error ? err.message : String(err)}. Showing your library.`);
        setSession(prev => freshSession({ kind: 'library' }, prev.currentKey));
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [srcKey, masterLoaded, loadSetlistSongs]);

  // Legacy deep links (/sheet-reader/:songId): open that song, keeping the session.
  const routeConsumedRef = useRef(false);
  useEffect(() => {
    if (!sourceReady || routeConsumedRef.current) return;
    routeConsumedRef.current = true;
    if (!routeSongId) return;
    const idx = findInQueue(queue, routeSongId);
    if (idx !== -1) {
      setSession(prev => ({ ...prev, currentKey: queue[idx].id, detour: null }));
    } else if (fullMasterRepertoire.some(s => s.id === routeSongId)) {
      setSession(prev => ({ ...prev, detour: { masterId: routeSongId, returnKey: prev.currentKey } }));
    }
    navigate('/sheet-reader', { replace: true });
  }, [sourceReady, routeSongId, queue, fullMasterRepertoire, navigate]);

  // Keep currentKey pointing at a real song once the list is known.
  useEffect(() => {
    if (!sourceReady || queue.length === 0) return;
    if (findInQueue(queue, session.currentKey) === -1) {
      setSession(prev => ({ ...prev, currentKey: queue[0].id }));
    }
  }, [sourceReady, queue, session.currentKey]);

  // Drop a detour whose song no longer exists.
  useEffect(() => {
    if (masterLoaded && session.detour && !detourSong) setSession(prev => ({ ...prev, detour: null }));
  }, [masterLoaded, session.detour, detourSong]);

  // Log what you actually played.
  useEffect(() => {
    if (!currentSong) return;
    const song = currentSong;
    const context = isDetour ? `Request during ${queueLabel}` : queueLabel;
    const t = window.setTimeout(() => {
      setHistory(prev => {
        const next = appendHistory(prev, { masterId: masterIdOf(song), title: song.name, artist: song.artist, at: Date.now(), context });
        if (next !== prev) saveHistory(next);
        return next;
      });
    }, PLAYED_AFTER_MS);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentMasterId, isDetour]);

  // ---------------------------------------------------------------------------
  // Audio
  // ---------------------------------------------------------------------------
  const audioEngine = useToneAudio(true);
  const { isPlaying, stopPlayback, setPitch: setAudioPitch } = audioEngine;
  const { stop: stopGlobalPlayback } = usePlaybackActions();
  const stopGlobalRef = useRef(stopGlobalPlayback);
  stopGlobalRef.current = stopGlobalPlayback;
  const readerWasPlayingRef = useRef(false);
  useEffect(() => {
    if (isPlaying && !readerWasPlayingRef.current) stopGlobalRef.current();
    readerWasPlayingRef.current = isPlaying;
  }, [isPlaying]);

  // ---------------------------------------------------------------------------
  // Chart state
  // ---------------------------------------------------------------------------
  const [selectedChartType, setSelectedChartType] = useState<ChartType>('pdf');
  const [isChartContentLoading, setIsChartContentLoading] = useState(false);
  const [pdfCurrentPage, setPdfCurrentPage] = useState(1);
  const [pdfNumPages, setPdfNumPages] = useState<number | null>(null);
  const [pdfScale, setPdfScale] = useState<number | null>(null);
  const [pdfDocument, setPdfDocument] = useState<PDFDocumentProxy | null>(null);
  const [chartError, setChartError] = useState(false);
  const [links, setLinks] = useState<SheetLink[]>([]);
  const [isLinkEditorOpen, setIsLinkEditorOpen] = useState(false);
  const [isLinkSizeModalOpen, setIsLinkSizeModalOpen] = useState(false);
  const [isEditingLinksMode, setIsEditingLinksMode] = useState(false);
  const [isSetTransitionOpen, setIsSetTransitionOpen] = useState(false);

  const chartContainerRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const overlayWrapperRef = useRef<HTMLDivElement>(null);
  const navigatedRef = useRef(false);
  const lastSwipeAtRef = useRef(0);
  const lastTurnAtRef = useRef(0);
  const lastChromeToggleAtRef = useRef(0);
  const pointerStartRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const reminderTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    const handleResize = () => setIsPortrait(window.innerHeight > window.innerWidth);
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, []);

  const songViewKey = currentSong?.id;
  useEffect(() => {
    const savedPage = sessionStorage.getItem(`reader_pdf_page_${songViewKey}`);
    setPdfCurrentPage(savedPage ? Number(savedPage) || 1 : 1);
    setPdfNumPages(null);
    // Keep the previous scale: most charts share a page size, so the next
    // song appears at full size instead of flashing small first.
    setPdfDocument(null);
    setLinks([]);
    if (chartContainerRef.current) {
      chartContainerRef.current.scrollTop = 0;
      chartContainerRef.current.scrollLeft = 0;
    }
  }, [songViewKey]);

  useEffect(() => {
    if (songViewKey) sessionStorage.setItem(`reader_pdf_page_${songViewKey}`, String(pdfCurrentPage));
  }, [songViewKey, pdfCurrentPage]);

  // ---------------------------------------------------------------------------
  // Saving edits, with undo
  // ---------------------------------------------------------------------------
  const handleLocalSongUpdate = useCallback((masterId: string, updates: Partial<SetlistSong>) => {
    const { id: _id, master_id: _m, set_group: _g, isPlayed: _p, ...rest } = updates;
    setFullMasterRepertoire(prev => prev.map(s => s.id === masterId ? { ...s, ...rest } : s));
    setSetlistSongs(prev => prev.map(s => masterIdOf(s) === masterId ? { ...s, ...rest } : s));
  }, []);

  const saveSong = useCallback(async (song: SetlistSong, updates: Partial<SetlistSong>, recordUndo = true): Promise<boolean> => {
    if (!userId) return false;
    const masterId = masterIdOf(song);
    // Background bookkeeping (e.g. the readiness checklist ticking itself) isn't something you'd undo.
    const isBookkeeping = Object.keys(updates).every(k => k === 'readiness_checklist' || k === 'updated_at');
    if (recordUndo && !isBookkeeping) {
      const label = describeUpdate(updates);
      const prev: Partial<SetlistSong> = {};
      for (const k of Object.keys(updates) as Array<keyof SetlistSong>) {
        (prev as Record<string, unknown>)[k] = song[k] ?? UNDO_DEFAULTS[k] ?? null;
      }
      setUndoStack(stack => {
        const top = stack[0];
        // Rapid taps (e.g. +1 +1 +1 semitone) collapse into one undo step.
        if (top && top.masterId === masterId && top.label === label && Date.now() - top.at < 8000) {
          return [{ ...top, prev: { ...prev, ...top.prev }, at: Date.now() }, ...stack.slice(1)];
        }
        return [{ masterId, name: song.name, artist: song.artist, label, prev, at: Date.now() }, ...stack].slice(0, 25);
      });
    }
    // Optimistic: the chart updates immediately even on slow venue wifi.
    handleLocalSongUpdate(masterId, updates);
    try {
      const result = await syncToMasterRepertoire(userId, [{ ...updates, id: masterId, name: song.name, artist: song.artist }]);
      if (result[0]) handleLocalSongUpdate(masterId, result[0]);
      return true;
    } catch (err) {
      showError(`Couldn't save: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }, [userId, handleLocalSongUpdate]);

  const handleAutoSave = useCallback(async (updates: Partial<SetlistSong>): Promise<boolean> => {
    if (!currentSong) return false;
    return saveSong(currentSong, updates);
  }, [currentSong, saveSong]);

  const handleUndo = useCallback(async () => {
    const top = undoStack[0];
    if (!top || !userId) return;
    setUndoStack(stack => stack.slice(1));
    handleLocalSongUpdate(top.masterId, top.prev);
    try {
      await syncToMasterRepertoire(userId, [{ ...top.prev, id: top.masterId, name: top.name, artist: top.artist }]);
      showInfo(`Undid ${top.label} on “${top.name}”`);
    } catch (err) {
      showError(`Undo failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [undoStack, userId, handleLocalSongUpdate]);

  const harmonicSync = useHarmonicSync({
    formData: {
      id: currentMasterId || undefined,
      originalKey: currentSong?.originalKey,
      targetKey: currentSong?.targetKey || currentSong?.originalKey,
      pitch: currentSong?.pitch ?? 0,
      is_pitch_linked: currentSong?.is_pitch_linked ?? true,
      ug_chords_text: currentSong?.ug_chords_text,
      isKeyConfirmed: currentSong?.isKeyConfirmed,
      key_preference: currentSong?.key_preference,
    },
    handleAutoSave,
    globalKeyPreference,
    preventStageKeyOverwrite,
  });
  const { pitch: effectivePitch, targetKey: effectiveTargetKey, setTargetKey, setPitch, isStageKeyLocked } = harmonicSync;

  const readerKeyPreference = useMemo<'sharps' | 'flats'>(() => {
    if (currentSong?.key_preference && currentSong.key_preference !== 'neutral') return currentSong.key_preference as 'sharps' | 'flats';
    if (globalKeyPreference !== 'neutral') return globalKeyPreference as 'sharps' | 'flats';
    return 'sharps';
  }, [currentSong?.key_preference, globalKeyPreference]);

  useEffect(() => {
    if (!currentSong || (selectedChartType !== 'pdf' && selectedChartType !== 'leadsheet')) {
      setShowKeyReminder(false);
      return;
    }
    setShowKeyReminder(true);
    if (reminderTimeoutRef.current) clearTimeout(reminderTimeoutRef.current);
    reminderTimeoutRef.current = setTimeout(() => setShowKeyReminder(false), 4000);
    return () => { if (reminderTimeoutRef.current) clearTimeout(reminderTimeoutRef.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSong?.id, effectiveTargetKey, effectivePitch, selectedChartType]);

  const handleUpdateKey = useCallback(async (newTargetKey: string) => {
    if (!currentSong || !userId) return;
    setTargetKey(newTargetKey);
    setAudioPitch(calculateSemitones(currentSong.originalKey || 'C', newTargetKey));
    if (isStageKeyLocked) showInfo(`Stage key set to ${newTargetKey} for tonight only`);
  }, [currentSong, userId, isStageKeyLocked, setTargetKey, setAudioPitch]);

  useEffect(() => { setAudioPitch(effectivePitch); }, [effectivePitch, setAudioPitch]);

  useEffect(() => {
    if (currentSong) {
      const urlToLoad = currentSong.audio_url || currentSong.previewUrl;
      audioEngine.setPitch(currentSong.pitch || 0);
      audioEngine.setTempo(currentSong.tempo || 1);
      audioEngine.setFineTune(currentSong.fineTune || 0);
      if (urlToLoad) audioEngine.loadFromUrl(urlToLoad, currentSong.pitch || 0, true);
      else audioEngine.resetEngine();
    } else {
      audioEngine.resetEngine();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSong?.id]);

  const handleUndoRef = useRef(handleUndo);
  handleUndoRef.current = handleUndo;

  const handleComfortRate = useCallback(async (level: 'sad' | 'mid' | 'happy') => {
    if (!currentSong) return;
    const updates = level === 'happy'
      ? { comfort_level: 5, is_ready_to_sing: true }
      : level === 'mid'
      ? { comfort_level: 2, is_ready_to_sing: false }
      : { comfort_level: -3, is_ready_to_sing: false };
    const saved = await saveSong(currentSong, updates);
    if (saved) {
      toast.success(level === 'happy' ? 'Marked singable' : level === 'mid' ? 'Marked unsure' : 'Marked not ready', {
        action: { label: 'Undo', onClick: () => { void handleUndoRef.current(); } },
      });
    }
  }, [currentSong, saveSong]);
  // ---------------------------------------------------------------------------
  // Navigation: one list, one order, detours always return
  // ---------------------------------------------------------------------------
  const isShuffled = !!session.shuffleOrder;

  const goToKey = useCallback((key: string) => {
    stopPlayback();
    setIsSetTransitionOpen(false);
    setSession(prev => ({ ...prev, currentKey: key, detour: null }));
  }, [stopPlayback]);

  const returnFromDetour = useCallback(() => {
    stopPlayback();
    setSession(prev => ({ ...prev, detour: null }));
  }, [stopPlayback]);

  const handleNext = useCallback(() => {
    if (isDetour) { returnFromDetour(); return; }
    if (queue.length === 0) return;
    const nextSong = queue[(queueIndex + 1) % queue.length];
    // Between sets of a whole gig, pause on the set break (not when shuffled).
    if (!isShuffled && session.source.kind === 'setlist' && queueSong?.set_group && nextSong.set_group && queueSong.set_group !== nextSong.set_group) {
      stopPlayback();
      setIsSetTransitionOpen(true);
      return;
    }
    goToKey(nextSong.id);
  }, [isDetour, returnFromDetour, queue, queueIndex, isShuffled, session.source.kind, queueSong, goToKey, stopPlayback]);

  const handleForceNext = useCallback(() => {
    if (queue.length > 0) goToKey(queue[(queueIndex + 1) % queue.length].id);
  }, [queue, queueIndex, goToKey]);

  const handleJumpToSpares = useCallback(() => {
    const spare = queue.find(s => s.set_group === 99);
    if (spare) goToKey(spare.id);
    else { showInfo('No spare songs in this gig.'); handleForceNext(); }
  }, [queue, goToKey, handleForceNext]);

  const handlePrev = useCallback(() => {
    if (isDetour) { returnFromDetour(); return; }
    if (queue.length > 0) goToKey(queue[(queueIndex - 1 + queue.length) % queue.length].id);
  }, [isDetour, returnFromDetour, queue, queueIndex, goToKey]);

  /** Open any song: jump if it's in the list, otherwise show it as a request you can return from. */
  const openSong = useCallback((song: SetlistSong) => {
    const idx = findInQueue(queue, song.id) !== -1 ? findInQueue(queue, song.id) : findInQueue(queue, masterIdOf(song));
    if (idx !== -1) { goToKey(queue[idx].id); return; }
    stopPlayback();
    setSession(prev => ({ ...prev, detour: { masterId: masterIdOf(song), returnKey: prev.currentKey } }));
  }, [queue, goToKey, stopPlayback]);

  const playSource = useCallback((source: ReaderSource, startKey?: string | null) => {
    stopPlayback();
    setIsSetTransitionOpen(false);
    setSession(prev => sameSource(prev.source, source)
      ? { ...prev, currentKey: startKey ?? prev.currentKey, detour: null }
      : freshSession(source, startKey ?? null));
  }, [stopPlayback]);

  const toggleShuffle = useCallback(() => {
    if (isShuffled) {
      setSession(prev => ({ ...prev, shuffleOrder: null }));
      showInfo('Back to the original order');
      return;
    }
    if (sourceSongs.length < 2) { showInfo('Not enough songs to shuffle.'); return; }
    const keepFirst = !isDetour && queueSong ? queueSong.id : null;
    setSession(prev => ({ ...prev, shuffleOrder: shuffleKeys(sourceSongs.map(s => s.id), keepFirst) }));
    showSuccess('Shuffled — this order is saved until you unshuffle');
  }, [isShuffled, sourceSongs, isDetour, queueSong]);

  const handleLensChange = useCallback((next: ReaderLens) => {
    setLens(next);
    localStorage.setItem('reader_mode', next);
  }, []);

  /** 'resume' reopens the panel exactly as you left it. */
  const openBrowser = useCallback((tab: BrowserTab | 'search' | 'resume') => {
    if (tab === 'search') {
      setFocusSearchToken(t => t + 1);
    } else if (tab !== 'resume') {
      setBrowserTab(tab);
      setClearSearchToken(t => t + 1);
    }
    setBrowserOpen(true);
  }, [setBrowserTab]);

  // ---------------------------------------------------------------------------
  // Charts
  // ---------------------------------------------------------------------------
  const fetchLinks = useCallback(async () => {
    if (!userId || !currentMasterId || selectedChartType === 'chords') { setLinks([]); return; }
    try {
      const { data, error } = await supabase.from('sheet_links').select('*').eq('song_id', currentMasterId).eq('user_id', userId);
      if (error) throw new Error(error.message || 'Unknown error');
      setLinks((data || []).map((link) => ({
        ...link,
        link_size: (['small', 'medium', 'large', 'extra-large'].includes(link.link_size) ? link.link_size : 'medium') as SheetLink['link_size'],
      })));
    } catch (err: unknown) {
      showError(`Failed to load links: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [userId, currentMasterId, selectedChartType]);

  useEffect(() => { fetchLinks(); }, [fetchLinks]);

  const getBestChartType = useCallback((song: SetlistSong): ChartType => {
    // Overrides are preferences, never filters: a song without the forced
    // resource still shows its own chart.
    if (readerResource === 'force-pdf' && (song.pdfUrl || song.sheet_music_url)) return 'pdf';
    if (readerResource === 'force-pdf' && song.leadsheetUrl) return 'leadsheet';
    if (readerResource === 'force-chords' && song.ug_chords_text) return 'chords';
    if (song.preferred_reader === 'ug' && song.ug_chords_text) return 'chords';
    if (song.preferred_reader === 'ls' && song.leadsheetUrl) return 'leadsheet';
    if (song.preferred_reader === 'fn' && (song.pdfUrl || song.sheet_music_url)) return 'pdf';
    if (song.pdfUrl || song.sheet_music_url) return 'pdf';
    if (song.leadsheetUrl) return 'leadsheet';
    if (song.ug_chords_text) return 'chords';
    return 'pdf';
  }, [readerResource]);

  const currentChartDisplayUrl = useMemo(() => {
    if (!currentSong) return null;
    switch (selectedChartType) {
      case 'pdf': return currentSong.pdfUrl || currentSong.sheet_music_url || null;
      case 'leadsheet': return currentSong.leadsheetUrl || null;
      default: return null;
    }
  }, [currentSong, selectedChartType]);

  useEffect(() => {
    if (!currentSong) return;
    const bestType = getBestChartType(currentSong);
    if (selectedChartType !== bestType) {
      setSelectedChartType(bestType);
      if (bestType !== 'chords') setIsChartContentLoading(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSong?.id, getBestChartType]);

  useEffect(() => { setChartError(false); }, [currentSong?.id, currentChartDisplayUrl]);

  // Never leave the loading veil up forever (bad wifi, broken file).
  useEffect(() => {
    if (!isChartContentLoading) return;
    const t = window.setTimeout(() => setIsChartContentLoading(false), 8000);
    return () => window.clearTimeout(t);
  }, [isChartContentLoading, currentSong?.id]);

  const isPdfView = selectedChartType === 'pdf' || selectedChartType === 'leadsheet';

  const showTwoPages = useMemo(() => {
    // iPad Pro landscape (1366 / 1194 wide) shows a two-page spread like a
    // music stand; portrait and phones show one page.
    if (isMobile || isPortrait) return false;
    if (typeof window === 'undefined' || window.innerWidth < 1000) return false;
    return isPdfView;
  }, [isMobile, isPortrait, isPdfView]);

  const handlePageNext = useCallback(() => {
    if (!isPdfView) { handleNext(); return; }
    const num = pdfNumPages || 1;
    const start = (showTwoPages && pdfCurrentPage % 2 === 0) ? pdfCurrentPage - 1 : pdfCurrentPage;
    const next = start + (showTwoPages ? 2 : 1);
    if (next > num) handleNext();
    else setPdfCurrentPage(next);
  }, [isPdfView, pdfCurrentPage, pdfNumPages, showTwoPages, handleNext]);

  const handlePagePrev = useCallback(() => {
    if (!isPdfView) { handlePrev(); return; }
    const start = (showTwoPages && pdfCurrentPage % 2 === 0) ? pdfCurrentPage - 1 : pdfCurrentPage;
    const prev = start - (showTwoPages ? 2 : 1);
    if (prev < 1) handlePrev();
    else setPdfCurrentPage(prev);
  }, [isPdfView, pdfCurrentPage, showTwoPages, handlePrev]);

  /** Page turns from taps, swipes and pedals, debounced so a double-fire never skips a page. */
  const turnPage = useCallback((dir: 'next' | 'prev') => {
    const now = Date.now();
    if (now - lastTurnAtRef.current < 280) return;
    lastTurnAtRef.current = now;
    if (dir === 'next') handlePageNext(); else handlePagePrev();
  }, [handlePageNext, handlePagePrev]);

  const handleNavigateToPage = useCallback((pageNumber: number) => {
    let p = pageNumber || 1;
    if (p < 1) p = 1;
    if (pdfNumPages && p > pdfNumPages) p = pdfNumPages;
    if (showTwoPages && p % 2 === 0) p = Math.max(1, p - 1);
    setPdfCurrentPage(p);
  }, [pdfNumPages, showTwoPages]);

  const toggleZenMode = useCallback(() => {
    lastChromeToggleAtRef.current = Date.now();
    setIsZenMode(prev => !prev);
  }, []);

  const calculatePdfScale = useCallback(async (pdf: PDFDocumentProxy, container: HTMLDivElement, pageNumber: number, twoPage: boolean) => {
    if (!container || !pdf) return;
    try {
      const page1 = await pdf.getPage(pageNumber);
      const vp1 = page1.getViewport({ scale: 1 });
      let totalWidth = vp1.width;
      let maxHeight = vp1.height;
      if (twoPage && pageNumber + 1 <= pdf.numPages) {
        const page2 = await pdf.getPage(pageNumber + 1);
        const vp2 = page2.getViewport({ scale: 1 });
        totalWidth += vp2.width;
        maxHeight = Math.max(maxHeight, vp2.height);
      }
      const gap = twoPage ? 8 : 0;
      // Fit inside the visible area: exclude the padding reserved for the
      // audio player and the inner frame padding.
      const style = window.getComputedStyle(container);
      const padY = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      const frame = isZenMode ? 0 : 16;
      const scaleX = (container.clientWidth - frame - gap) / totalWidth;
      const scaleY = (container.clientHeight - padY - frame) / maxHeight;
      setPdfScale(Math.min(scaleX, scaleY));
    } catch (error) {
      console.error("[SheetReaderMode] Scale error:", error);
    }
  }, [isZenMode]);

  useEffect(() => {
    const container = chartContainerRef.current;
    if (!container || !pdfDocument) return;
    calculatePdfScale(pdfDocument, container, pdfCurrentPage, showTwoPages);
    const ro = new ResizeObserver(() => calculatePdfScale(pdfDocument, container, pdfCurrentPage, showTwoPages));
    ro.observe(container);
    return () => ro.disconnect();
  }, [pdfDocument, pdfCurrentPage, showTwoPages, calculatePdfScale]);

  useEffect(() => {
    if (pdfNumPages && pdfCurrentPage > pdfNumPages) setPdfCurrentPage(pdfNumPages);
  }, [pdfNumPages, pdfCurrentPage]);

  useEffect(() => {
    if (showTwoPages && pdfCurrentPage % 2 === 0) setPdfCurrentPage((p) => Math.max(1, p - 1));
  }, [showTwoPages, pdfCurrentPage]);

  // Swipes: deliberately less twitchy than before so a scroll or a resting
  // hand doesn't turn the page.
  const bind = useDrag(({ first, down, movement: [mx, my], velocity: [vx], direction: [dx], cancel }) => {
    if (first) navigatedRef.current = false;
    if (!down || navigatedRef.current) return;
    if (Math.abs(my) > Math.abs(mx)) return; // mostly vertical: let it scroll
    const isLongSwipe = Math.abs(mx) > 70;
    const isFastSwipe = Math.abs(vx) > 0.6 && Math.abs(mx) > 30;
    if (isLongSwipe || isFastSwipe) {
      navigatedRef.current = true;
      lastSwipeAtRef.current = Date.now();
      if (typeof cancel === 'function') cancel();
      turnPage(dx < 0 ? 'next' : 'prev');
      window.setTimeout(() => { navigatedRef.current = false; }, 300);
    }
  }, { threshold: 10, filterTaps: true, axis: 'x' });

  const handleChartPointerDown = (e: React.PointerEvent) => {
    pointerStartRef.current = { x: e.clientX, y: e.clientY, t: Date.now() };
  };

  const handleChartClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (Date.now() - lastSwipeAtRef.current < 450) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, textarea, select, [role="button"], [data-no-tap]')) return;
    const start = pointerStartRef.current;
    // A drag, a scroll or a long press is not a tap.
    if (start && (Math.hypot(e.clientX - start.x, e.clientY - start.y) > TAP_SLOP || Date.now() - start.t > 650)) return;
    if (isEditingLinksMode) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const rel = (e.clientX - rect.left) / rect.width;
    if (tapZonesEnabled && isPdfView && currentSong && (rel < EDGE_ZONE || rel > 1 - EDGE_ZONE)) {
      const side = rel < EDGE_ZONE ? 'left' : 'right';
      setEdgeFlash(side);
      window.setTimeout(() => setEdgeFlash(null), 160);
      turnPage(side === 'left' ? 'prev' : 'next');
      return;
    }
    if (Date.now() - lastChromeToggleAtRef.current < 350) return;
    toggleZenMode();
  };

  const effectiveConfig = useMemo(() => {
    if (!currentSong) return DEFAULT_UG_CHORDS_CONFIG;
    const baseConfig: UGChordsConfig = {
      fontFamily: ugChordsFontFamily,
      fontSize: ugChordsFontSize + 1,
      chordBold: ugChordsChordBold,
      chordColor: ugChordsChordColor,
      lineSpacing: ugChordsLineSpacing,
      textAlign: ugChordsTextAlign as 'left' | 'center' | 'right',
    };
    if (currentSong.ug_chords_config) {
      return { ...baseConfig, ...currentSong.ug_chords_config, fontSize: (currentSong.ug_chords_config.fontSize || ugChordsFontSize) + 1 };
    }
    return baseConfig;
  }, [currentSong, ugChordsFontFamily, ugChordsFontSize, ugChordsChordBold, ugChordsChordColor, ugChordsLineSpacing, ugChordsTextAlign]);

  const shouldDisableScroll = disablePortraitPdfScroll && isPortrait && isPdfView;

  // Keyboard, Magic Keyboard and Bluetooth page-turner pedals.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = !!target && (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || target.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !typing) {
        e.preventDefault();
        void handleUndo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openBrowser('search');
        return;
      }
      if (browserOpen) {
        if (e.key === 'Escape') { e.preventDefault(); setBrowserOpen(false); }
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      switch (e.key) {
        case 'ArrowRight': case 'PageDown': case 'ArrowDown':
          if (e.key === 'ArrowDown' && !isPdfView) return; // let chords scroll
          e.preventDefault(); turnPage('next'); break;
        case 'ArrowLeft': case 'PageUp': case 'ArrowUp':
          if (e.key === 'ArrowUp' && !isPdfView) return;
          e.preventDefault(); turnPage('prev'); break;
        case '/': case 'f':
          e.preventDefault(); openBrowser('search'); break;
        case 'l': e.preventDefault(); openBrowser('setlists'); break;
        case 'Escape':
          if (isDetour) returnFromDetour();
          else if (isZenMode) toggleZenMode();
          break;
        case 'Backspace':
          if (isDetour) { e.preventDefault(); returnFromDetour(); }
          break;
        case 's': e.preventDefault(); toggleShuffle(); break;
        case 'm': {
          e.preventDefault();
          handleLensChange(lens === 'practice' ? 'preferred' : lens === 'preferred' ? 'live' : 'practice');
          break;
        }
        case '1': handleComfortRate('sad'); break;
        case '2': handleComfortRate('mid'); break;
        case '3': handleComfortRate('happy'); break;
        default: break;
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [browserOpen, isPdfView, turnPage, openBrowser, isDetour, returnFromDetour, isZenMode, toggleZenMode, toggleShuffle, handleLensChange, lens, handleComfortRate, handleUndo]);

  const closeReader = () => {
    sessionStorage.setItem('reader_left_for_studio', '1');
    navigate('/');
  };
  const [readerIsHome, setReaderIsHome] = useState(() => localStorage.getItem('reader_is_home') === '1');
  useEffect(() => { sessionStorage.removeItem('reader_left_for_studio'); }, []);

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  if (initialLoading) {
    return <div className="flex h-[100dvh] items-center justify-center bg-slate-950"><Loader2 className="h-12 w-12 animate-spin text-indigo-500" /></div>;
  }

  if (loadError && fullMasterRepertoire.length === 0) {
    return (
      <div className="flex h-[100dvh] w-screen items-center justify-center bg-slate-950 p-6 text-white">
        <div className="w-full max-w-md rounded-3xl border border-red-500/20 bg-slate-900 p-8 text-center shadow-2xl">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-red-500/10 text-red-400"><AlertTriangle className="h-7 w-7" /></div>
          <h2 className="text-lg font-bold">Couldn't load your songs</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">{loadError}</p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Button onClick={() => loadLibrary()} className="h-12 rounded-xl bg-indigo-600 px-5 text-sm font-semibold text-white hover:bg-indigo-500">Try again</Button>
            <Button variant="outline" onClick={closeReader} className="h-12 rounded-xl border-white/10 bg-slate-800 px-5 text-sm font-semibold text-slate-200">Back to studio</Button>
          </div>
        </div>
      </div>
    );
  }

  const activeFilterNames = [
    ...(lens !== 'practice' ? [`“${LENS_LABELS[lens].short}”`] : []),
    ...(bands.length > 0 ? [`readiness ${bands.map(b => `${b}–${b + 25}%`).join(', ')}`] : []),
  ];
  const guardrailsHideEverything = lensAppliesTo(session.source) && activeFilterNames.length > 0 && sourceSongs.length > 0 && queue.length === 0;
  const clearAllFilters = () => { handleLensChange('practice'); handleBandsChange([]); };

  return (
    <div
      className="relative flex h-[100dvh] w-screen overflow-hidden bg-slate-950 text-white"
      style={{ WebkitTapHighlightColor: 'transparent', WebkitTouchCallout: 'none' } as React.CSSProperties}
    >
      <ReaderBrowser
        isOpen={browserOpen}
        tab={browserTab}
        onTabChange={setBrowserTab}
        focusSearchToken={focusSearchToken}
        clearSearchToken={clearSearchToken}
        bands={bands}
        onBandsChange={handleBandsChange}
        onClose={() => setBrowserOpen(false)}
        library={fullMasterRepertoire}
        queue={queue}
        queueLabel={queueLabel}
        currentSong={currentSong}
        currentQueueIndex={isDetour ? -1 : queueIndex}
        isDetour={isDetour}
        source={session.source}
        setlists={setlists}
        loadSetlistSongs={loadSetlistSongs}
        onPlaySource={playSource}
        onOpenSong={openSong}
        onSelectQueueIndex={(i) => queue[i] && goToKey(queue[i].id)}
        lens={lens}
        onLensChange={handleLensChange}
        resource={readerResource}
        onResourceChange={(r) => updateReaderSetting('forceReaderResource', r)}
        isShuffled={isShuffled}
        onToggleShuffle={toggleShuffle}
        history={history}
        keyPreference={globalKeyPreference}
      />

      <main className="flex flex-1 flex-col overflow-hidden">
        {isZenMode && <SongInfoOverlay song={currentSong} />}
        {!isZenMode && (
          <SheetReaderHeader
            currentSong={currentSong}
            isLoading={!sourceReady && !currentSong}
            position={!isDetour && queueIndex >= 0 ? { index: queueIndex, total: queue.length } : null}
            queueLabel={queueLabel}
            isShuffled={isShuffled}
            detourReturnName={isDetour ? (queueSong?.name || queueLabel) : null}
            onReturnFromDetour={returnFromDetour}
            onOpenBrowser={openBrowser}
            onClose={closeReader}
            onOpenReadinessWizard={() => setIsReadinessWizardOpen(true)}
            keyPreference={globalKeyPreference}
            readerKeyPreference={readerKeyPreference}
            effectiveTargetKey={effectiveTargetKey}
            pitch={effectivePitch}
            setPitch={setPitch}
            onUpdateKey={handleUpdateKey}
            readiness={currentSong ? calculateReadiness(currentSong) : undefined}
            isPlaying={isPlaying}
            onTogglePlayback={audioEngine.togglePlayback}
            isAudioPlayerVisible={isAudioPlayerVisible}
            onToggleAudioPlayer={() => setIsAudioPlayerVisible(v => { localStorage.setItem('reader_audio_player', v ? 'hidden' : 'shown'); return !v; })}
            onToggleShuffle={toggleShuffle}
            onComfortRate={handleComfortRate}
            readerResource={readerResource}
            onReaderResourceChange={(r) => updateReaderSetting('forceReaderResource', r)}
            tapZonesEnabled={tapZonesEnabled}
            onToggleTapZones={() => setTapZonesEnabled(v => { localStorage.setItem('reader_tap_zones', v ? 'off' : 'on'); return !v; })}
            undoLabel={undoStack[0] ? `${undoStack[0].label} on “${undoStack[0].name}”` : null}
            onUndo={handleUndo}
            readerIsHome={readerIsHome}
            onToggleReaderIsHome={() => setReaderIsHome(v => { localStorage.setItem('reader_is_home', v ? '0' : '1'); return !v; })}
            hasPdf={isPdfView && !!currentChartDisplayUrl}
            onAddLink={() => currentChartDisplayUrl && pdfDocument && setIsLinkEditorOpen(true)}
            onToggleLinkEditMode={() => setIsEditingLinksMode(prev => !prev)}
            onOpenLinkSizeModal={() => setIsLinkSizeModalOpen(true)}
            isEditingLinksMode={isEditingLinksMode}
          />
        )}

        <div
          ref={chartContainerRef}
          className={cn(
            "relative flex-1 select-none bg-black",
            !isZenMode && "mt-[calc(4rem+env(safe-area-inset-top))]",
            isAudioPlayerVisible && currentSong && !isZenMode ? "pb-20 md:pb-24" : "pb-0",
            isZenMode || shouldDisableScroll ? "overflow-hidden" : "overflow-auto",
          )}
          style={{ touchAction: 'manipulation' }}
          onPointerDown={handleChartPointerDown}
          onClick={handleChartClick}
        >
          <KeyReminderPill isVisible={showKeyReminder} targetKey={effectiveTargetKey} pitch={effectivePitch} />

          {/* Forced chart type missing for this song: say so instead of showing a blank page. */}
          {currentSong && isReadableChart(currentSong) && !isZenMode && (
            (readerResource === 'force-pdf' && !isPdfView) || (readerResource === 'force-chords' && isPdfView)
          ) && (
            <div className={cn(
              "pointer-events-none absolute left-1/2 z-30 -translate-x-1/2 whitespace-nowrap rounded-full border border-amber-500/30 bg-slate-900/90 px-3 py-1.5 text-xs font-semibold text-amber-300 shadow-lg backdrop-blur-md",
              isAudioPlayerVisible ? "bottom-24 md:bottom-28" : "bottom-12",
            )}>
              No {readerResource === 'force-pdf' ? 'PDF' : 'chords'} · showing {isPdfView ? 'PDF' : 'chords'}
            </div>
          )}

          {/* Edge-tap feedback so you can see the page turn registered. */}
          {edgeFlash && (
            <div className={cn("pointer-events-none absolute inset-y-0 z-30 w-[28%] bg-white/[0.06]", edgeFlash === 'left' ? 'left-0' : 'right-0')} />
          )}

          {isPdfView && (pdfNumPages || 0) > 1 && (
            <div
              className={cn(
                "pointer-events-none absolute left-1/2 z-20 -translate-x-1/2 rounded-full bg-slate-900/80 px-3 py-1 font-mono text-xs tabular-nums text-slate-300 backdrop-blur-md transition-opacity",
                isZenMode ? "bottom-2 opacity-60" : "bottom-3",
              )}
              aria-live="polite"
            >
              {showTwoPages && pdfNumPages && pdfCurrentPage + 1 <= pdfNumPages ? `${pdfCurrentPage}–${pdfCurrentPage + 1}` : pdfCurrentPage} / {pdfNumPages}
            </div>
          )}

          {isDetour && isZenMode && (
            <button
              type="button"
              data-no-tap
              onClick={returnFromDetour}
              className="absolute left-3 top-3 z-40 inline-flex h-11 items-center gap-1.5 rounded-full bg-amber-500/90 px-3 text-sm font-semibold text-slate-950 shadow-lg"
              style={{ marginTop: 'env(safe-area-inset-top)' }}
            >
              <CornerUpLeft className="h-4 w-4" /> Back to {queueSong?.name || 'list'}
            </button>
          )}

          <animated.div
            {...bind()}
            style={{ touchAction: 'pan-y', width: '100%', height: '100%', display: 'flex', justifyContent: 'center', alignItems: 'center', padding: isZenMode ? '0' : isMobile ? '6px' : '8px' }}
            className="relative"
          >
            {currentSong && !isReadableChart(currentSong) ? (
              <div className="w-full max-w-md space-y-5 rounded-3xl border border-amber-500/30 bg-slate-900/90 p-8 text-center shadow-2xl" data-no-tap>
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-500/20 text-amber-400"><Sparkles className="h-8 w-8" /></div>
                <div>
                  <h3 className="text-xl font-bold text-white">{currentSong.name}</h3>
                  <p className="mt-1 text-sm text-slate-400">{currentSong.artist}</p>
                  <p className="mt-3 text-sm leading-relaxed text-slate-400">No chart attached yet. Wing it, or add one later in the studio.</p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  {isDetour ? (
                    <Button onClick={returnFromDetour} className="h-12 rounded-xl bg-indigo-600 px-6 text-sm font-semibold text-white hover:bg-indigo-500">Back to {queueSong?.name || 'list'}</Button>
                  ) : (
                    <Button onClick={handleNext} className="h-12 rounded-xl bg-indigo-600 px-6 text-sm font-semibold text-white hover:bg-indigo-500">Next song</Button>
                  )}
                  <Button variant="outline" onClick={() => setIsReadinessWizardOpen(true)} className="h-12 rounded-xl border-white/10 bg-slate-800 px-6 text-sm font-semibold text-slate-300">Song details</Button>
                </div>
              </div>
            ) : currentSong ? (
              selectedChartType === 'chords' ? (
                <UGChordsReader key={currentMasterId || currentSong.id} chordsText={currentSong.ug_chords_text || ""} config={effectiveConfig} isMobile={isMobile} originalKey={currentSong.originalKey} targetKey={effectiveTargetKey} readerKeyPreference={readerKeyPreference} onChartReady={() => setIsChartContentLoading(false)} isFullScreen={isZenMode} />
              ) : (
                <div className="relative flex h-full w-full items-center justify-center">
                  {currentChartDisplayUrl && !chartError ? (
                    <Document
                      file={currentChartDisplayUrl}
                      onLoadSuccess={(pdf) => { setPdfNumPages(pdf.numPages); setPdfDocument(pdf); setChartError(false); setIsChartContentLoading(false); }}
                      onLoadError={() => { setChartError(true); setIsChartContentLoading(false); }}
                      loading={<Loader2 className="h-12 w-12 animate-spin text-indigo-500" />}
                      className="flex items-center justify-center gap-2"
                    >
                      {/* No text layer: on iPad it caused long-press selection and stray taps. */}
                      <Page pageNumber={pdfCurrentPage} scale={pdfScale || 1} renderAnnotationLayer={true} renderTextLayer={false} loading={<Loader2 className="h-8 w-8 animate-spin text-indigo-400" />} onRenderSuccess={() => setIsChartContentLoading(false)} inputRef={pageRef} devicePixelRatio={Math.min(window.devicePixelRatio || 1, 2)} />
                      {showTwoPages && pdfNumPages && pdfCurrentPage + 1 <= pdfNumPages && (
                        <Page pageNumber={pdfCurrentPage + 1} scale={pdfScale || 1} renderAnnotationLayer={true} renderTextLayer={false} loading={<Loader2 className="h-8 w-8 animate-spin text-indigo-400" />} devicePixelRatio={Math.min(window.devicePixelRatio || 1, 2)} />
                      )}
                    </Document>
                  ) : (
                    <div className="w-full max-w-md rounded-3xl border border-white/10 bg-slate-900/90 p-8 text-center shadow-2xl" data-no-tap>
                      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-700/40 text-slate-300"><FileText className="h-7 w-7" /></div>
                      <h3 className="text-base font-bold text-white">{chartError ? 'Couldn’t load this chart' : 'No chart linked'}</h3>
                      <p className="mt-2 text-sm leading-relaxed text-slate-400">
                        {chartError ? 'The PDF may be unavailable (check the wifi) or the link may be broken.' : 'Attach a score or lead sheet in the studio to see it here.'}
                      </p>
                      <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                        {chartError && (
                          <Button onClick={() => { setChartError(false); setIsChartContentLoading(true); }} className="h-12 rounded-xl bg-indigo-600 px-5 text-sm font-semibold text-white hover:bg-indigo-500">Retry</Button>
                        )}
                        <Button variant="outline" onClick={handleNext} className="h-12 rounded-xl border-white/10 bg-slate-800 px-5 text-sm font-semibold text-slate-200">Next song</Button>
                      </div>
                    </div>
                  )}
                  <div className="pointer-events-none absolute inset-0 z-30" ref={overlayWrapperRef}>
                    <LinkDisplayOverlay links={links} currentPage={pdfCurrentPage} onNavigateToPage={handleNavigateToPage} onLinkDeleted={fetchLinks} isEditingMode={isEditingLinksMode} onEditLink={() => {}} pageContainerRef={pageRef} pdfScale={pdfScale || 1} overlayWrapperRef={overlayWrapperRef} />
                  </div>
                </div>
              )
            ) : (
              <div className="w-full max-w-md space-y-5 rounded-3xl border border-white/10 bg-slate-900/90 p-8 text-center shadow-2xl" data-no-tap>
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-indigo-500/20 text-indigo-400"><SlidersHorizontal className="h-8 w-8" /></div>
                <div>
                  <h3 className="text-lg font-bold text-white">
                    {!sourceReady ? 'Opening…' : guardrailsHideEverything ? 'Your filters hide every song' : 'Nothing in this list'}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-400">
                    {guardrailsHideEverything
                      ? `No song matches ${activeFilterNames.join(' and ')}.`
                      : 'Pick a setlist, or search for any song.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  {guardrailsHideEverything && (
                    <Button onClick={clearAllFilters} className="h-12 rounded-xl bg-indigo-600 px-6 text-sm font-semibold text-white hover:bg-indigo-500">Clear filters</Button>
                  )}
                  <Button variant="outline" onClick={() => openBrowser('setlists')} className="h-12 rounded-xl border-white/10 bg-slate-800 px-6 text-sm font-semibold text-slate-200">Setlists</Button>
                  <Button variant="outline" onClick={() => openBrowser('search')} className="h-12 rounded-xl border-white/10 bg-slate-800 px-6 text-sm font-semibold text-slate-200">Search</Button>
                </div>
              </div>
            )}
          </animated.div>
          {isChartContentLoading && isPdfView && <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-slate-900/60"><Loader2 className="h-12 w-12 animate-spin text-indigo-500" /></div>}
        </div>
      </main>

      {currentSong && (
        <ReadinessWizardModal
          isOpen={isReadinessWizardOpen}
          onClose={() => setIsReadinessWizardOpen(false)}
          formData={currentSong}
          handleAutoSave={handleAutoSave}
          onSwitchTab={() => {}}
          defaultToSummary
        />
      )}

      <AnimatePresence>
        {!isZenMode && currentSong && (
          <SheetReaderAudioPlayer currentSong={currentSong} isPlaying={isPlaying} progress={audioEngine.progress} duration={audioEngine.duration} onTogglePlayback={audioEngine.togglePlayback} onNext={handleNext} onPrevious={handlePrev} onSeek={audioEngine.setProgress} volume={audioEngine.volume} setVolume={audioEngine.setVolume} pitch={effectivePitch} setPitch={setPitch} isLoadingAudio={audioEngine.isLoadingAudio} readerKeyPreference={readerKeyPreference} effectiveTargetKey={effectiveTargetKey} isPlayerVisible={isAudioPlayerVisible} />
        )}
      </AnimatePresence>

      {currentChartDisplayUrl && pdfDocument && currentSong && (
        <LinkEditorOverlay isOpen={isLinkEditorOpen} onClose={() => setIsLinkEditorOpen(false)} songId={currentMasterId || currentSong.id} chartUrl={currentChartDisplayUrl} onLinkCreated={fetchLinks} />
      )}

      <LinkSizeModal isOpen={isLinkSizeModalOpen} onClose={() => setIsLinkSizeModalOpen(false)} onLinkSizeUpdated={fetchLinks} />

      <AlertDialog open={isSetTransitionOpen} onOpenChange={setIsSetTransitionOpen}>
        <AlertDialogContent className="max-w-lg rounded-[2rem] border-white/10 bg-slate-950 p-8 text-white shadow-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-center text-2xl font-bold">End of {queueSong?.set_group === 99 ? 'spares' : `set ${queueSong?.set_group}`}</AlertDialogTitle>
            <AlertDialogDescription className="text-center text-base text-slate-400">Take your break. Next up is the start of the next set.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-6 flex-col gap-3 sm:flex-row">
            <Button variant="outline" onClick={handleJumpToSpares} className="h-14 flex-1 rounded-2xl border-white/10 bg-slate-900 text-sm font-semibold text-slate-300 hover:bg-slate-800">Jump to spares</Button>
            <Button onClick={handleForceNext} className="h-14 flex-1 rounded-2xl bg-indigo-600 text-sm font-semibold text-white hover:bg-indigo-500">Start next set</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default SheetReaderMode;
