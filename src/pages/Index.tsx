"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef, Suspense } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/components/auth-context';
import { useSettings } from '@/hooks/use-settings';
import { usePlayback } from '@/components/playback-context';
import { showSuccess, showInfo, showWarning, showError } from '@/utils/toast';
import { cn } from '@/lib/utils';
import { syncToMasterRepertoire, calculateReadiness } from '@/utils/repertoireSync';
import { filterSongs } from '@/utils/repertoireFilters';
import { getPlayableSongs, partitionSongsByAudio } from '@/utils/playbackQueue';
import { safeJsonParse } from '@/utils/safeJson';
import { mapRepertoireRowToSetlistSong } from '@/utils/publicPages';
import { DEFAULT_UG_CHORDS_CONFIG } from '@/utils/constants';
import { autoVibeCheck } from '@/utils/vibeUtils';

// UI Components
import { Plus, Calendar, Edit3, Trash2, FileText, Play, Shuffle } from 'lucide-react';
import { DashboardSkeleton } from '@/components/skeletons/DashboardSkeleton';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

// Custom Components
import SetlistManager, { SetlistSong, Setlist } from '@/components/SetlistManager';
import { FilterState, DEFAULT_FILTERS } from '@/utils/setlistFilterState';
import SetlistStats from '@/components/SetlistStats';
import FloatingCommandDock from '@/components/FloatingCommandDock';
import { LogViewer } from '@/components/LogViewer';
import ActiveSongBanner from '@/components/ActiveSongBanner';
import SetlistSelector from '@/components/SetlistSelector';
import { StudioTab } from '@/components/SongStudioView';
import { LoadingSpinner } from '@/components/LoadingSpinner';

// Lazy: the repertoire tab (and its charts) only loads when first opened,
// and the dozen dashboard modals only load after one is first opened.
// Both were previously in the always-parsed dashboard chunk.
const RepertoireView = React.lazy(() => import('@/components/RepertoireView'));
const DashboardModals = React.lazy(() => import('@/components/dashboard/DashboardModals'));
import GoalTracker from '@/components/GoalTracker';
import DashboardHeader from '@/components/DashboardHeader';
import StorageAuditModal from '@/components/StorageAuditModal';
import RepertoireSummary from '@/components/RepertoireSummary';
import { sortSongsByStrategy, type SortMode, type FlowStrategy } from '@/utils/SetlistGenerator';
import { calculateSemitones } from '@/utils/keyUtils';
import { useIsMobile } from '@/hooks/use-mobile';
import { startReaderSession } from '@/utils/readerSession';
import { useIsAdmin } from '@/hooks/use-is-admin';

const Index = () => {
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, loading: authLoading } = useAuth();
  const userId = user?.id;
  const { 
    keyPreference: globalKeyPreference, 
    isFetchingSettings, 
    isGoalTrackerEnabled, 
    defaultDashboardView, 
    preventStageKeyOverwrite,
    wizardMode
  } = useSettings();

  const [allSetlists, setAllSetlists] = useState<Setlist[]>([]);
  const [masterRepertoire, setMasterRepertoire] = useState<SetlistSong[]>([]);
  const [activeSetlistId, setActiveSetlistId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const fetchInFlightRef = useRef<Promise<void> | null>(null);
  const [isBulkDownloading, setIsBulkDownloading] = useState(false);
  const [isShuffleAllMode, setIsShuffleAllMode] = useState(false);
  const [floatingDockMenuOpen, setFloatingDockMenuOpen] = useState(false);
  const [isShortcutSheetOpen, setIsShortcutSheetOpen] = useState(false);

  const playback = usePlayback();
  const audio = playback.audio;

  const activeSetlist = useMemo(() => 
    allSetlists.find(l => l.id === activeSetlistId), 
    [allSetlists, activeSetlistId]
  );

  const [searchTerm, setSearchTerm] = useState(() => localStorage.getItem('gig_search_term') || "");
  const [sortMode, setSortMode] = useState<SortMode>(() => 
    (localStorage.getItem('gig_sort_mode') as SortMode) || 'none'
  );
  const [activeFilters, setActiveFilters] = useState<FilterState>(() => {
    const saved = localStorage.getItem('gig_active_filters');
    return { ...DEFAULT_FILTERS, ...safeJsonParse(saved, {}) };
  });
  const [showHeatmap, setShowHeatmap] = useState(() => localStorage.getItem('gig_show_heatmap') === 'true');

  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [newSetlistName, setNewSetlistName] = useState("");
  const [renameTarget, setRenameTarget] = useState<{ id: string; currentName: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  const filteredAndSortedSongs = useMemo(() => {
    if (!activeSetlist) return [];
    let songs = filterSongs(activeSetlist.songs, searchTerm, activeFilters);

    if (sortMode === 'ready') songs.sort((a, b) => calculateReadiness(b) - calculateReadiness(a));
    else if (sortMode === 'work') songs.sort((a, b) => calculateReadiness(a) - calculateReadiness(b));
    else if (sortMode.startsWith('energy') || sortMode === 'zig-zag' || sortMode === 'wedding-ramp') {
      songs = sortSongsByStrategy(songs, sortMode as FlowStrategy);
    }
    return songs;
  }, [activeSetlist, searchTerm, activeFilters, sortMode]);

  const { activeSong, isAutoplayActive } = playback;

  /**
   * Open the reader on a song. If the song is in the gig you're looking at,
   * the reader opens that gig so Next/Prev follow its running order;
   * otherwise it opens your whole library.
   */
  const openReaderAt = useCallback((songId: string | null) => {
    const inGig = !!activeSetlist && !!songId && activeSetlist.songs.some(s => s.id === songId || s.master_id === songId);
    navigate(inGig && activeSetlistId
      ? startReaderSession({ kind: 'setlist', setlistId: activeSetlistId, setGroup: null }, { startId: songId })
      : startReaderSession({ kind: 'library' }, { startId: songId }));
  }, [activeSetlist, activeSetlistId, navigate]);

  // Global keyboard shortcuts (R = Sheet Reader, P = Stage Mode, ? = cheat sheet, etc.)
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target instanceof HTMLInputElement ||
          target instanceof HTMLTextAreaElement ||
          target instanceof HTMLSelectElement ||
          target instanceof HTMLButtonElement ||
          target instanceof HTMLAnchorElement ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      switch (e.key) {
        case '?':
          e.preventDefault();
          setIsShortcutSheetOpen(true);
          break;
        case 'p':
        case 'P':
          e.preventDefault();
          setIsPerformanceOverlayOpen(true);
          break;
        case 'r':
        case 'R':
          e.preventDefault();
          openReaderAt(activeSong?.master_id || activeSong?.id || null);
          break;
        case 'h':
        case 'H':
          e.preventDefault();
          setShowHeatmap((prev) => {
            const next = !prev;
            localStorage.setItem('gig_show_heatmap', next.toString());
            return next;
          });
          break;
        case ' ':
          e.preventDefault();
          audio.togglePlayback();
          break;
        default:
          break;
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [activeSong?.master_id, activeSong?.id, navigate, audio, openReaderAt]);

  // Selecting a song loads it (and plays it while a set is running), and makes
  // the current setlist view the play queue so next/prev behave as expected.
  const handleSelectSong = useCallback((song: SetlistSong, forceAutoplay = false) => {
    playback.selectSong(song, {
      songs: filteredAndSortedSongs,
      name: activeSetlist?.name,
      autoplay: forceAutoplay || isAutoplayActive,
    });
  }, [playback, filteredAndSortedSongs, activeSetlist?.name, isAutoplayActive]);

  const playNext = playback.next;

  const handlePlayVisible = useCallback(() => {
    if (isAutoplayActive) {
      playback.toggleAutoplay();
      return;
    }
    const { playable, skipped } = partitionSongsByAudio(filteredAndSortedSongs);
    if (playable.length === 0) {
      showWarning("No songs with audio in this view.");
      return;
    }
    playback.playQueue(playable, activeSetlist?.name || 'Visible songs');
    showSuccess(
      skipped.length > 0
        ? `Playing ${playable.length} visible tracks · ${skipped.length} without audio skipped`
        : `Playing ${playable.length} visible tracks`
    );
  }, [isAutoplayActive, playback, filteredAndSortedSongs, activeSetlist?.name]);

  const handleShufflePerformanceQueue = useCallback(() => {
    const source = playback.queue.length > 0 ? playback.queue : activeSetlist?.songs || [];
    const playable = getPlayableSongs(source);
    if (playable.length < 2) {
      showWarning("Add at least two songs with audio to shuffle this queue.");
      return;
    }
    const shuffled = [...playable].sort(() => Math.random() - 0.5);
    playback.playQueue(shuffled, playback.queueName || activeSetlist?.name || 'Stage Mode');
    showSuccess(`Stage queue shuffled · ${playable.length} tracks`);
  }, [playback, activeSetlist]);

  const handleShuffleSet = useCallback(() => {
    const { playable, skipped } = partitionSongsByAudio(filteredAndSortedSongs);
    if (playable.length === 0) {
      showWarning("No songs with audio in this view.");
      return;
    }
    const shuffled = [...playable].sort(() => Math.random() - 0.5);
    playback.playQueue(shuffled, `${activeSetlist?.name || 'Set'} — Shuffle visible`);
    showSuccess(
      skipped.length > 0
        ? `Shuffling ${playable.length} tracks · ${skipped.length} without audio skipped`
        : `Shuffling ${playable.length} tracks back-to-back`
    );
  }, [filteredAndSortedSongs, activeSetlist, playback]);

  const handleShuffleReader = useCallback(() => {
    if (!activeSetlist || !filteredAndSortedSongs.length) {
      showWarning("No songs in this set.");
      return;
    }
    const readable = filteredAndSortedSongs.filter(s => s.preferred_reader || s.pdfUrl || s.leadsheetUrl || s.ug_chords_text || s.sheet_music_url);
    if (readable.length === 0) {
      showWarning("No songs with a selected reader. Set a Preferred Reader (Full Score / Lead Sheet) on each song first.");
      return;
    }
    showSuccess(`Shuffling ${readable.length} reader-ready tracks`);
    navigate(startReaderSession(
      { kind: 'custom', label: `${activeSetlist.name} · shuffled`, ids: readable.map(s => s.master_id || s.id) },
      { shuffle: true },
    ));
  }, [activeSetlist, filteredAndSortedSongs, navigate]);

  const handlePlayWholeSet = useCallback(() => {
    if (!activeSetlist) {
      showWarning("No set selected.");
      return;
    }
    const { playable, skipped } = partitionSongsByAudio(activeSetlist.songs);
    if (playable.length === 0) {
      showWarning("No songs with audio in this set.");
      return;
    }
    playback.playQueue(playable, activeSetlist.name || 'Set');
    showSuccess(
      skipped.length > 0
        ? `Playing ${playable.length} songs · ${skipped.length} without audio skipped`
        : `Playing all ${playable.length} songs in ${activeSetlist.name}`
    );
  }, [activeSetlist, playback]);

  const handlePlayAll = useCallback(() => {
    const { playable } = partitionSongsByAudio(masterRepertoire);
    if (playable.length === 0) {
      showWarning("No songs with audio in your repertoire.");
      return;
    }
    playback.playQueue(playable, 'All songs');
    showSuccess(`Playing all ${playable.length} songs`);
  }, [masterRepertoire, playback]);

  const handleShuffleSetAll = useCallback(() => {
    if (!activeSetlist) {
      showWarning("No set selected.");
      return;
    }
    const { playable, skipped } = partitionSongsByAudio(activeSetlist.songs);
    if (playable.length === 0) {
      showWarning("No songs with audio in this set.");
      return;
    }
    const shuffled = [...playable].sort(() => Math.random() - 0.5);
    playback.playQueue(shuffled, `${activeSetlist.name || 'Set'} — Shuffle`);
    showSuccess(
      skipped.length > 0
        ? `Shuffling ${playable.length} songs · ${skipped.length} without audio skipped`
        : `Shuffling all ${playable.length} songs in ${activeSetlist.name}`
    );
  }, [activeSetlist, playback]);

  const handleShuffleAll = useCallback(() => {
    const { playable, skipped } = partitionSongsByAudio(masterRepertoire);
    if (playable.length === 0) {
      showWarning("No songs with audio in your repertoire.");
      return;
    }
    const shuffled = [...playable].sort(() => Math.random() - 0.5);
    setIsShuffleAllMode(true);
    playback.playQueue(shuffled, 'Shuffle All');
    showSuccess(
      skipped.length > 0
        ? `Shuffle All: ${playable.length} songs · ${skipped.length} without audio skipped`
        : `Shuffle All: ${playable.length} songs`
    );
  }, [masterRepertoire, playback]);

  const handleToggleShuffleAll = useCallback(() => {
    if (isShuffleAllMode) {
      setIsShuffleAllMode(false);
      if (isAutoplayActive) playback.toggleAutoplay();
    } else {
      handleShuffleAll();
    }
  }, [isShuffleAllMode, isAutoplayActive, playback, handleShuffleAll]);

  const activeDashboardView = (searchParams.get('view') as 'gigs' | 'repertoire') || defaultDashboardView;
  const gigSortMode: FlowStrategy = sortMode === 'artist' ? 'none' : sortMode;
  const repertoireSortMode: 'none' | 'ready' | 'work' | 'manual' | 'artist' =
    sortMode === 'artist' || sortMode === 'none' || sortMode === 'ready' || sortMode === 'work' || sortMode === 'manual'
      ? sortMode
      : 'none';

  // Make the full repertoire available to the global player so its readiness
  // band buttons can build queues from anywhere in the app. setLibrary is a
  // stable action, so depend on it directly rather than the whole (ticking)
  // playback object.
  const { setLibrary } = playback;
  useEffect(() => {
    setLibrary(masterRepertoire);
  }, [masterRepertoire, setLibrary]);

  useEffect(() => {
    localStorage.setItem('gig_active_filters', JSON.stringify(activeFilters));
    localStorage.setItem('gig_search_term', searchTerm);
    localStorage.setItem('gig_sort_mode', sortMode);
    localStorage.setItem('gig_show_heatmap', showHeatmap.toString());
  }, [activeFilters, searchTerm, sortMode, showHeatmap]);

  const fetchSetlistsAndRepertoire = useCallback(async (isInitial = false) => {
    if (!userId) return;
    if (fetchInFlightRef.current) return fetchInFlightRef.current;
    const run = (async () => {
    if (isInitial) setLoading(true);
    setLoadError(null);
    try {
      const { data: setlistsData } = await supabase.from('setlists').select('*').eq('user_id', userId).order('created_at', { ascending: false });
      const { data: repertoireData } = await supabase.from('repertoire').select('*').eq('user_id', userId).order('title');
      
      const mappedRepertoire: SetlistSong[] = (repertoireData || []).map((row) => {
        const mapped = mapRepertoireRowToSetlistSong(row);
        return { ...mapped, ug_chords_config: mapped.ug_chords_config || DEFAULT_UG_CHORDS_CONFIG };
      });
      setMasterRepertoire(mappedRepertoire);

      // Batch-fetch all junction rows for these setlists in one query instead of N.
      const setlistIds = (setlistsData || []).map(s => s.id);
      type JunctionRow = { id: string; song_id: string; setlist_id: string; isPlayed?: boolean; set_group?: number; sort_order?: number };
      let allJunction: JunctionRow[] = [];
      if (setlistIds.length > 0) {
        const { data: junctionData } = await supabase
          .from('setlist_songs')
          .select('*')
          .in('setlist_id', setlistIds)
          .order('sort_order', { ascending: true });
        allJunction = (junctionData || []) as JunctionRow[];
      }

      const setlistsWithSongs: Setlist[] = (setlistsData || []).map(setlist => {
        const songs: SetlistSong[] = [];
        allJunction
          .filter(j => j.setlist_id === setlist.id)
          .forEach(j => {
            const master = mappedRepertoire.find(r => r.id === j.song_id);
            if (master) songs.push({ ...master, id: j.id, master_id: master.id, isPlayed: j.isPlayed || false, set_group: j.set_group || 1, sort_order: j.sort_order });
          });
        const setNames = setlist.set_names && typeof setlist.set_names === 'object' && !Array.isArray(setlist.set_names)
          ? setlist.set_names as Record<string, string>
          : {};
        return { id: setlist.id, name: setlist.name, songs, time_goal: setlist.time_goal, set_names: setNames, stimulus_text: setlist.stimulus_text };
      });
      setAllSetlists(setlistsWithSongs);
      const exists = (id: string | null) => !!id && setlistsWithSongs.some(s => s.id === id);
      // Keep the setlist the user is viewing across refreshes; only fall back to the default on first load or if it was removed
      setActiveSetlistId(prev => {
        if (exists(prev)) return prev;
        const defaultId = localStorage.getItem('default_setlist_id');
        if (exists(defaultId)) return defaultId;
        const lastId = localStorage.getItem('active_setlist_id');
        if (exists(lastId)) return lastId;
        return setlistsWithSongs[0]?.id || null;
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      setLoadError(message);
      showError(`Failed to load data: ${message}`);
    } finally {
      if (isInitial) setLoading(false);
    }
    })();
    fetchInFlightRef.current = run;
    try { await run; } finally { fetchInFlightRef.current = null; }
  }, [userId]);

  useEffect(() => {
    if (!authLoading && userId) fetchSetlistsAndRepertoire(true);
    else if (!authLoading && !userId) navigate('/landing');
  }, [userId, authLoading, fetchSetlistsAndRepertoire, navigate]);

  // Modal states
  const [isAdminPanelOpen, setIsAdminPanelOpen] = useState(false);
  const { isAdmin } = useIsAdmin();
  // Admin tools act on shared storage and workers: administrators only.
  const openAdminPanel = isAdmin ? () => setIsAdminPanelOpen(true) : undefined;
  const [isPreferencesOpen, setIsPreferencesOpen] = useState(false);
  const [isUserGuideOpen, setIsUserGuideOpen] = useState(false);
  const [isSongStudioModalOpen, setIsSongStudioModalOpen] = useState(false);
  const [songStudioModalSongId, setSongStudioModalSongId] = useState<string | null>(null);
  const [songStudioModalGigId, setSongStudioModalGigId] = useState<string | 'library' | null>(null);
  const [songStudioDefaultTab, setSongStudioDefaultTab] = useState<StudioTab | undefined>(undefined);
  const [isKeyManagementOpen, setIsKeyManagementOpen] = useState(false);
  const [isPerformanceOverlayOpen, setIsPerformanceOverlayOpen] = useState(false);
  const [isSetlistSortModalOpen, setIsSetlistSortModalOpen] = useState(false);
  const [isSetlistSettingsOpen, setIsSetlistSettingsOpen] = useState(false);
  const [isWizardStandaloneOpen, setIsWizardStandaloneOpen] = useState(false);
  const [wizardStandaloneSong, setWizardStandaloneSong] = useState<SetlistSong | null>(null);
  const [isGlobalSearchOpen, setIsGlobalSearchOpen] = useState(false);
  const [isMDAuditOpen, setIsMDAuditOpen] = useState(false);
  const [isGigPlannerOpen, setIsGigPlannerOpen] = useState(false);
  const [defaultSetlistId, setDefaultSetlistId] = useState<string | null>(() => {
    if (typeof window !== 'undefined') return localStorage.getItem('default_setlist_id');
    return null;
  });
  const [isAuditLoading, setIsAuditLoading] = useState(false);
  const [auditData, setAuditData] = useState<Record<string, unknown> | null>(null);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [isStorageAuditOpen, setIsStorageAuditOpen] = useState(false);
  const [isLogViewerOpen, setIsLogViewerOpen] = useState(false);

  // DashboardModals is lazy-loaded: mount it only after a modal has been
  // opened once, then keep it mounted so dialog close animations still run.
  const [hasOpenedModal, setHasOpenedModal] = useState(false);
  const anyModalOpen =
    isAdminPanelOpen || isPreferencesOpen || isUserGuideOpen || isSongStudioModalOpen ||
    isKeyManagementOpen || isPerformanceOverlayOpen || isSetlistSortModalOpen ||
    isSetlistSettingsOpen || isWizardStandaloneOpen || isGlobalSearchOpen ||
    isMDAuditOpen || isGigPlannerOpen || isShortcutSheetOpen || isStorageAuditOpen;
  useEffect(() => {
    if (anyModalOpen) setHasOpenedModal(true);
  }, [anyModalOpen]);

  // Set-level practice states
  const [activeSetGroup, setActiveSetGroup] = useState<number | null>(null);
  const [songStudioVisibleSongs, setSongStudioVisibleSongs] = useState<SetlistSong[] | null>(null);

  const handleOpenRandomReader = useCallback(() => {
    const readableSongs = masterRepertoire.filter(
      s => s.pdfUrl || s.leadsheetUrl || s.ug_chords_text || s.sheet_music_url
    );
    if (readableSongs.length === 0) {
      showWarning("No readable songs in repertoire.");
      return;
    }
    navigate(startReaderSession(
      { kind: 'custom', label: 'All charts · shuffled', ids: readableSongs.map(s => s.id) },
      { shuffle: true },
    ));
  }, [masterRepertoire, navigate]);

  const handleOpenPreferredReader = useCallback(() => {
    const preferredSongs = masterRepertoire.filter(
      s => !!s.preferred_reader && s.preferred_reader !== 'unsure' &&
        (s.pdfUrl || s.leadsheetUrl || s.ug_chords_text || s.sheet_music_url)
    );
    if (preferredSongs.length === 0) {
      showWarning("No songs with a preferred reader yet. Set a Preferred Reader on songs first.");
      return;
    }
    navigate(startReaderSession(
      { kind: 'custom', label: 'Songs with charts · shuffled', ids: preferredSongs.map(s => s.id) },
      { shuffle: true },
    ));
    showSuccess(`Opening reader with ${preferredSongs.length} preferred-reader songs`);
  }, [masterRepertoire, navigate]);

  const handleOpenSetReader = (groupNum: number) => {
    const setSongs = filteredAndSortedSongs.filter(s => s.set_group === groupNum);
    if (setSongs.length > 0) {
      navigate(activeSetlistId
        ? startReaderSession({ kind: 'setlist', setlistId: activeSetlistId, setGroup: groupNum }, { startId: setSongs[0].id })
        : startReaderSession({ kind: 'custom', label: `Set ${groupNum}`, ids: setSongs.map(s => s.master_id || s.id) }));
    } else {
      showWarning("No songs in this set.");
    }
  };

  const handleOpenSetKaraoke = (groupNum: number) => {
    const setSongs = filteredAndSortedSongs.filter(s => s.set_group === groupNum);
    const { playable, skipped } = partitionSongsByAudio(setSongs);
    if (playable.length === 0) {
      showWarning("No songs with audio in this set.");
      return;
    }
    setActiveSetGroup(groupNum);
    playback.playQueue(playable, `${activeSetlist?.name || 'Set'} — ${groupNum === 99 ? 'Surplus' : `Set ${groupNum}`}`);
    setIsPerformanceOverlayOpen(true);
    if (skipped.length > 0) {
      showInfo(`${skipped.length} song${skipped.length === 1 ? '' : 's'} without audio will be skipped.`);
    }
  };

  const handleCompileSetSongs = (groupNum: number) => {
    const setSongs = filteredAndSortedSongs.filter(s => s.set_group === groupNum);
    if (setSongs.length > 0) {
      setSongStudioModalSongId(setSongs[0].master_id || setSongs[0].id);
      setSongStudioModalGigId(activeDashboardView === 'gigs' ? activeSetlistId : 'library');
      setSongStudioVisibleSongs(setSongs);
      setIsSongStudioModalOpen(true);
      setSongStudioDefaultTab('config');
    } else {
      showWarning("No songs in this set.");
    }
  };

  const handlePlaySet = (groupNum: number) => {
    const setSongs = filteredAndSortedSongs.filter(s => s.set_group === groupNum);
    const { playable, skipped } = partitionSongsByAudio(setSongs);
    if (playable.length === 0) {
      showWarning("No songs with audio in this set.");
      return;
    }
    playback.playQueue(playable, `${activeSetlist?.name || 'Set'} — ${groupNum === 99 ? 'Surplus' : `Set ${groupNum}`}`);
    showSuccess(
      skipped.length > 0
        ? `Playing ${playable.length} tracks · ${skipped.length} without audio skipped`
        : `Playing ${playable.length} tracks back-to-back`
    );
  };

  const handleEditSong = (song: SetlistSong, defaultTab?: StudioTab) => {
    if (wizardMode || activeDashboardView === 'gigs') {
      setWizardStandaloneSong(song);
      setIsWizardStandaloneOpen(true);
    } else {
      setSongStudioModalSongId(song.master_id || song.id);
      setSongStudioModalGigId('library');
      setSongStudioVisibleSongs(masterRepertoire);
      setIsSongStudioModalOpen(true);
      setSongStudioDefaultTab(defaultTab || 'config');
    }
  };

  const handleWizardAutoSave = useCallback(async (updates: Partial<SetlistSong>) => {
    if (!userId || !wizardStandaloneSong) return;
    setWizardStandaloneSong(prev => prev ? { ...prev, ...updates } : null);
    try {
      await syncToMasterRepertoire(userId, [{ ...updates, id: wizardStandaloneSong.master_id || wizardStandaloneSong.id, name: wizardStandaloneSong.name, artist: wizardStandaloneSong.artist }]);
      await fetchSetlistsAndRepertoire();
    } catch (err: unknown) { showError(`Save failed: ${err instanceof Error ? err.message : String(err)}`); }
  }, [userId, wizardStandaloneSong, fetchSetlistsAndRepertoire]);

  const handleWizardGoToTab = (tab: string) => {
    setIsWizardStandaloneOpen(false);
    if (wizardStandaloneSong) {
      setSongStudioModalSongId(wizardStandaloneSong.master_id || wizardStandaloneSong.id);
      setSongStudioModalGigId(activeDashboardView === 'gigs' ? activeSetlistId : 'library');
      setSongStudioVisibleSongs(activeDashboardView === 'gigs' ? filteredAndSortedSongs : masterRepertoire);
      setIsSongStudioModalOpen(true);
      setSongStudioDefaultTab(tab as StudioTab);
    }
  };

  const handleUpdateSongInSetlist = useCallback(async (songId: string, updates: Partial<SetlistSong>) => {
    const song = activeSetlist?.songs.find(s => s.id === songId);
    if (!song || !userId) return;
    try {
      const { set_group, ...repertoireUpdates } = updates;
      if (Object.keys(repertoireUpdates).length > 0) {
        await syncToMasterRepertoire(userId, [{ ...repertoireUpdates, id: song.master_id || song.id, name: song.name, artist: song.artist }]);
      }
      if (typeof set_group === 'number') {
        const { error } = await supabase
          .from('setlist_songs')
          .update({ set_group })
          .eq('id', songId);
        if (error) throw new Error(error.message || 'Unknown error');
      }
      await fetchSetlistsAndRepertoire();
    } catch (err: unknown) { showError(`Update failed: ${err instanceof Error ? err.message : String(err)}`); }
  }, [activeSetlist, userId, fetchSetlistsAndRepertoire]);

  const handleReshuffleSubset = async (groupNum: number) => {
    if (!activeSetlist || !activeSetlistId) return;

    const allSongs = [...activeSetlist.songs];
    const subsetSongs = allSongs.filter(s => s.set_group === groupNum);
    if (subsetSongs.length <= 1) {
      showInfo("Add at least 2 songs to this subset to reshuffle its flow!");
      return;
    }

    showInfo(`Reshuffling flow for Set ${groupNum}...`);

    try {
      const { data, error } = await supabase.functions.invoke('ai-setlist-sorter', {
        body: {
          songs: subsetSongs.map((s, idx) => ({
            id: s.id,
            name: s.name,
            artist: s.artist,
            bpm: s.bpm,
            genre: s.genre,
            energy_level: s.energy_level,
            duration_seconds: s.duration_seconds,
            readiness: calculateReadiness(s),
            isLocked: false,
            lockedPosition: null
          })),
          instruction: "Optimize the flow of this subset for a professional live performance, starting with a strong opener, building energy, and ending with a high-energy peak."
        }
      });

      if (error) throw new Error(error.message || "Unknown error");

      if (data?.orderedIds) {
        // Dedupe AI output and append any songs it dropped so every song keeps a unique sort_order
        const uniqueIds = Array.from(new Set(data.orderedIds as string[]));
        const newSubsetOrder = uniqueIds
          .map((id: string) => subsetSongs.find(s => s.id === id))
          .filter(Boolean) as SetlistSong[];
        subsetSongs.forEach(s => {
          if (!newSubsetOrder.includes(s)) newSubsetOrder.push(s);
        });

        const originalSortOrders = subsetSongs
          .map(s => allSongs.findIndex(x => x.id === s.id))
          .filter(idx => idx !== -1)
          .map(idx => allSongs[idx].sort_order || 0)
          .sort((a, b) => a - b);

        for (let i = 0; i < newSubsetOrder.length; i++) {
          const song = newSubsetOrder[i];
          const targetSortOrder = originalSortOrders[i] !== undefined ? originalSortOrders[i] : i;
          await supabase
            .from('setlist_songs')
            .update({ sort_order: targetSortOrder })
            .eq('id', song.id);
        }

        await fetchSetlistsAndRepertoire();
        showSuccess(`Set ${groupNum} flow optimized!`);
      }
    } catch {
      showError("Failed to reshuffle subset flow. Please try again.");
    }
  };

  const handleTogglePlayed = async (songId: string) => {
    const song = activeSetlist?.songs.find(s => s.id === songId);
    if (!song) return;
    try {
      const { error } = await supabase
        .from('setlist_songs')
        .update({ isPlayed: !song.isPlayed })
        .eq('id', songId);
      if (error) throw new Error(error.message || "Unknown error");
      await fetchSetlistsAndRepertoire();
    } catch (err: unknown) {
      showError(`Failed to update status: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleReorderSongs = async (newSongs: SetlistSong[]) => {
    if (!activeSetlistId) return;
    try {
      const updates = newSongs.map((s, i) => ({
        id: s.id,
        sort_order: i
      }));
      
      for (const update of updates) {
        await supabase
          .from('setlist_songs')
          .update({ sort_order: update.sort_order })
          .eq('id', update.id);
      }
      
      await fetchSetlistsAndRepertoire();
      showSuccess("Setlist order saved");
    } catch (err: unknown) {
      showError(`Failed to reorder: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleRemoveSongFromSetlist = async (songId: string) => {
    try {
      const { error } = await supabase
        .from('setlist_songs')
        .delete()
        .eq('id', songId);
      if (error) throw new Error(error.message || "Unknown error");
      await fetchSetlistsAndRepertoire();
      showSuccess("Song removed from setlist");
    } catch (err: unknown) {
      showError(`Failed to remove song: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleDeleteSong = async (songId: string) => {
    try {
      const { error } = await supabase
        .from('repertoire')
        .delete()
        .eq('id', songId);
      if (error) throw new Error(error.message || "Unknown error");
      await fetchSetlistsAndRepertoire();
      showSuccess("Song deleted from library");
    } catch (err: unknown) {
      showError(`Failed to delete song: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleCreateSetlist = async () => {
    if (!userId) return;
    setIsCreateDialogOpen(true);
  };

  const doCreateSetlist = async () => {
    if (!userId || !newSetlistName.trim()) return;
    try {
      const { data, error } = await supabase
        .from('setlists')
        .insert({ user_id: userId, name: newSetlistName.trim() })
        .select()
        .single();
      if (error) throw new Error(error.message || "Unknown error");
      setNewSetlistName("");
      setIsCreateDialogOpen(false);
      await fetchSetlistsAndRepertoire();
      setActiveSetlistId(data.id);
      showSuccess("Setlist created");
    } catch (err: unknown) {
      showError(`Failed to create: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleRenameSetlist = (id: string) => {
    const list = allSetlists.find(s => s.id === id);
    if (!list) return;
    setRenameTarget({ id, currentName: list.name });
  };

  const handleRenameSetGroup = async (groupNum: number, name: string) => {
    if (!activeSetlist || !activeSetlistId || !name.trim()) return;
    const nextNames = { ...(activeSetlist.set_names || {}), [groupNum]: name.trim() };
    try {
      const { error } = await supabase
        .from('setlists')
        .update({ set_names: nextNames })
        .eq('id', activeSetlistId);
      if (error) throw new Error(error.message || 'Unknown error');
      setAllSetlists((previous) => previous.map((setlist) =>
        setlist.id === activeSetlistId ? { ...setlist, set_names: nextNames } : setlist
      ));
      showSuccess('Set name updated');
    } catch (err: unknown) {
      showError(`Failed to rename set: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const doRenameSetlist = async () => {
    if (!renameTarget || !renameTarget.currentName.trim()) return;
    try {
      const { error } = await supabase
        .from('setlists')
        .update({ name: renameTarget.currentName.trim() })
        .eq('id', renameTarget.id);
      if (error) throw new Error(error.message || "Unknown error");
      setRenameTarget(null);
      await fetchSetlistsAndRepertoire();
      showSuccess("Setlist renamed");
    } catch (err: unknown) {
      showError(`Failed to rename: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleDeleteSetlist = (id: string) => {
    setDeleteTarget(id);
  };

  const doDeleteSetlist = async () => {
    if (!deleteTarget) return;
    try {
      const { error } = await supabase
        .from('setlists')
        .delete()
        .eq('id', deleteTarget);
      if (error) throw new Error(error.message || "Unknown error");
      
      if (activeSetlistId === deleteTarget) {
        setActiveSetlistId(null);
        localStorage.removeItem('active_setlist_id');
      }
      setDeleteTarget(null);
      await fetchSetlistsAndRepertoire();
      showSuccess("Setlist deleted");
    } catch (err: unknown) {
      showError(`Failed to delete: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleDuplicateSetlist = async (id: string) => {
    const source = allSetlists.find(s => s.id === id);
    if (!source || !userId) return;
    
    try {
      const { data: newList, error: listError } = await supabase
        .from('setlists')
        .insert({ user_id: userId, name: `${source.name} (Copy)` })
        .select()
        .single();
      
      if (listError) throw listError;
      
      const songUpdates = source.songs.map((s, i) => ({
        setlist_id: newList.id,
        song_id: s.master_id,
        sort_order: i,
        set_group: s.set_group
      }));
      
      if (songUpdates.length > 0) {
        const { error: songsError } = await supabase
          .from('setlist_songs')
          .insert(songUpdates);
        if (songsError) throw songsError;
      }
      
      await fetchSetlistsAndRepertoire();
      setActiveSetlistId(newList.id);
      showSuccess("Setlist duplicated");
    } catch (err: unknown) {
      showError(`Failed to duplicate: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleGlobalSearchAdd = async (url: string, name: string, artist: string, yt?: string, ug?: string, apple?: string, gen?: string) => {
    if (!userId) return;
    const newSong: Partial<SetlistSong> = { name, artist, previewUrl: url, youtubeUrl: yt, ugUrl: ug, appleMusicUrl: apple, genre: gen, originalKey: 'TBC', targetKey: 'TBC', pitch: 0, isMetadataConfirmed: true, is_active: true };
    try {
      const synced = await syncToMasterRepertoire(userId, [newSong]);
      const song = synced[0];
      if (!song) throw new Error("Failed to add song to repertoire");
      autoVibeCheck(userId, song);
      if (activeDashboardView === 'gigs' && activeSetlistId) await handleUpdateSetlistSongs(activeSetlistId, song, 'add');
      else await fetchSetlistsAndRepertoire();
      showSuccess(`"${name}" added to repertoire!`);
    } catch (err: unknown) { showError("Failed to add discovered song."); }
  };

  const handleUpdateSetlistSongs = useCallback(async (setlistId: string, song: SetlistSong, action: 'add' | 'remove', setGroup?: number) => {
    try {
      if (action === 'add') {
        const targetSetlist = allSetlists.find(s => s.id === setlistId);
        const songMasterId = song.master_id || song.id;
        const norm = (str?: string | null) => (str || '').toLowerCase().replace(/[^a-z0-9]/g, '').trim();
        const isDup = targetSetlist?.songs.some(s =>
          s.master_id === songMasterId ||
          (norm(s.name) === norm(song.name) && norm(s.artist) === norm(song.artist))
        );
        if (isDup) {
          showWarning(`"${song.name}" is already in this setlist.`);
          return;
        }
        await supabase.from('setlist_songs').insert({ setlist_id: setlistId, song_id: songMasterId, sort_order: targetSetlist?.songs.length || 0, set_group: setGroup || 1 });
        showSuccess(`"${song.name}" added to setlist.`);
      } else {
        await supabase.from('setlist_songs').delete().eq('setlist_id', setlistId).eq('song_id', song.master_id || song.id);
      }
      await fetchSetlistsAndRepertoire();
    } catch (err: unknown) { showError(`Failed to update setlist: ${err instanceof Error ? err.message : String(err)}`); }
  }, [fetchSetlistsAndRepertoire, allSetlists]);

  const handleBuildGig = useCallback(async (
    proposedName: string,
    librarySongs: { id: string; setGroup: number }[],
    externalSongs: Record<string, unknown>[],
    setNames: Record<string, string>,
    stimulusText: string
  ) => {
    if (!userId) return;

    const { data: newSetlist, error: createError } = await supabase
      .from('setlists')
      .insert({
        user_id: userId,
        name: proposedName,
        set_names: setNames,
        stimulus_text: stimulusText,
      })
      .select()
      .single();

    if (createError) throw new Error(createError.message);
    if (!newSetlist) throw new Error("Failed to create setlist");

    const norm = (str?: string | null) => (str || '').toLowerCase().replace(/[^a-z0-9]/g, '').trim();

    // Dedupe external songs by normalized title+artist
    const seenExt = new Set<string>();
    const uniqueExternalSongs = (externalSongs || []).filter(s => {
      const key = `${norm(s.name as string)}|${norm(s.artist as string)}`;
      if (seenExt.has(key)) return false;
      seenExt.add(key);
      return true;
    });

    // Dedupe library songs by id and by normalized title+artist
    const seenLibIds = new Set<string>();
    const seenLibTitles = new Set<string>();
    const uniqueLibrarySongs = (librarySongs || []).filter(s => {
      if (seenLibIds.has(s.id)) return false;
      seenLibIds.add(s.id);
      const master = masterRepertoire.find(r => r.id === s.id || r.master_id === s.id);
      const key = `${norm(master?.name)}|${norm(master?.artist)}`;
      if (key !== '|' && seenLibTitles.has(key)) return false;
      if (key !== '|') seenLibTitles.add(key);
      return true;
    });

    let sortIndex = 0;

    for (const extSong of uniqueExternalSongs) {
      const synced = await syncToMasterRepertoire(userId, [{
        name: extSong.name as string,
        artist: extSong.artist as string,
      }]);
      if (synced.length > 0) {
        await supabase.from('setlist_songs').insert({
          setlist_id: newSetlist.id,
          song_id: synced[0].master_id || synced[0].id,
          sort_order: sortIndex++,
          set_group: (extSong.setGroup as number) || 1,
        });
      }
    }

    for (const libSong of uniqueLibrarySongs) {
      await supabase.from('setlist_songs').insert({
        setlist_id: newSetlist.id,
        song_id: libSong.id,
        sort_order: sortIndex++,
        set_group: libSong.setGroup || 1,
      });
    }

    await fetchSetlistsAndRepertoire();
    setActiveSetlistId(newSetlist.id);
    showSuccess(`"${proposedName}" gig created with ${uniqueLibrarySongs.length + uniqueExternalSongs.length} songs!`);
  }, [userId, fetchSetlistsAndRepertoire, masterRepertoire]);

  const handleAutoLink = useCallback(async () => {
    const missing = masterRepertoire.filter(s => !s.youtubeUrl || s.youtubeUrl.trim() === "");
    if (missing.length === 0) {
      showInfo("All tracks already have YouTube links.");
      return;
    }
    showInfo(`Initiating YouTube discovery for ${missing.length} tracks...`);
    try {
      const { data, error } = await supabase.functions.invoke('bulk-populate-youtube-links', {
        body: { songIds: missing.map(s => s.master_id || s.id) }
      });
      if (error) throw error;
      showSuccess(`Discovery pipeline active — ${missing.length} tracks queued.`);
      fetchSetlistsAndRepertoire();
    } catch (err: unknown) {
      showError(`Discovery Failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [masterRepertoire, fetchSetlistsAndRepertoire]);

  const retryFailedCount = useMemo(
    () => masterRepertoire.filter(s => s.extraction_status === 'failed').length,
    [masterRepertoire]
  );

  const missingAudioCount = useMemo(
    () => masterRepertoire.filter(s => s.extraction_status !== 'completed').length,
    [masterRepertoire]
  );

  const handleRetryFailed = useCallback(async () => {
    const failed = masterRepertoire.filter(s => s.extraction_status === 'failed' && s.name && s.artist);
    if (failed.length === 0) {
      showInfo("No failed extractions to retry.");
      return;
    }
    showInfo(`Re-discovering YouTube links for ${failed.length} failed tracks...`);
    try {
      const { data, error } = await supabase.functions.invoke('bulk-populate-youtube-links', {
        body: { songIds: failed.map(s => s.master_id || s.id) }
      });
      if (error) throw error;
      showSuccess(`YouTube links updated for ${failed.length} tracks. Re-queuing extraction...`);
      for (const song of failed) {
        const songId = song.master_id || song.id;
        await supabase.from('repertoire').update({ extraction_status: 'queued' }).eq('id', songId);
      }
      showSuccess(`Re-queued extraction for ${failed.length} tracks.`);
      fetchSetlistsAndRepertoire();
    } catch (err: unknown) {
      showError(`Retry failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [masterRepertoire, fetchSetlistsAndRepertoire]);

  const handleBulkRefreshAudio = useCallback(async () => {
    if (!userId) return;
    // Only queue songs that aren't completed AND have a YouTube link the Render worker can download.
    const toQueue = masterRepertoire.filter(
      s => s.extraction_status !== 'completed' && s.youtubeUrl && s.youtubeUrl.trim() !== "" && s.name && s.artist
    );
    const missingLinkCount = masterRepertoire.filter(
      s => s.extraction_status !== 'completed' && (!s.youtubeUrl || s.youtubeUrl.trim() === "")
    ).length;

    if (toQueue.length === 0) {
      if (missingLinkCount > 0) {
        showInfo(`${missingLinkCount} track(s) still need a YouTube link before audio can be queued. Use "YouTube" discovery first.`);
      } else {
        showInfo("All tracks already have audio downloaded.");
      }
      return;
    }

    setIsBulkDownloading(true);
    try {
      const ids = toQueue.map(s => s.master_id || s.id);
      await supabase.from('repertoire').update({ extraction_status: 'queued' }).in('id', ids);
      showSuccess(`Queued ${toQueue.length} track(s) for audio download.`);
      fetchSetlistsAndRepertoire();
    } catch (err) {
      showError(`Failed to queue audio: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsBulkDownloading(false);
    }
  }, [userId, masterRepertoire, fetchSetlistsAndRepertoire]);

  const handleClearAutoLinks = useCallback(async () => {
    const autoLinked = masterRepertoire.filter(s => s.metadata_source === 'auto_populated');
    if (autoLinked.length === 0) {
      showInfo("No auto-populated links to clear.");
      return;
    }
    try {
      const { error } = await supabase.from('repertoire')
        .update({ youtube_url: null, metadata_source: null })
        .eq('metadata_source', 'auto_populated')
        .eq('user_id', userId);
      if (error) throw error;
      showSuccess(`Cleared ${autoLinked.length} auto-populated links.`);
      fetchSetlistsAndRepertoire();
    } catch (err: unknown) {
      showError(`Clear failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [userId, masterRepertoire, fetchSetlistsAndRepertoire]);

  const handleBulkVibeCheck = async () => {
    const songsToVibeCheck = masterRepertoire.filter(s => !s.energy_level && s.name && s.artist);
    if (songsToVibeCheck.length === 0) {
      showInfo("All songs already have an Energy Zone.");
      return;
    }

    showInfo(`Initiating AI Vibe Check for ${songsToVibeCheck.length} tracks...`);
    
    let successCount = 0;
    let failCount = 0;

    for (let i = 0; i < songsToVibeCheck.length; i++) {
      const song = songsToVibeCheck[i];
      try {
        // Rate limiting delay to prevent quota issues
        if (i > 0) await new Promise(resolve => setTimeout(resolve, 2500));

        const { data, error } = await supabase.functions.invoke('vibe-check', {
          body: {
            title: song.name,
            artist: song.artist,
            bpm: song.bpm,
            genre: song.genre,
            userTags: song.user_tags
          }
        });

        if (error) throw new Error(error.message || "Unknown error");

        if (data?.energy_level) {
          await syncToMasterRepertoire(userId!, [{
            id: song.master_id || song.id,
            energy_level: data.energy_level,
            genre: data.refined_genre || song.genre
          }]);
          successCount++;
        }
      } catch (err) {
        failCount++;
      }
    }

    await fetchSetlistsAndRepertoire();
    if (successCount > 0) {
      showSuccess(`Bulk Vibe Check Complete: ${successCount} tracks updated.`);
    } else if (failCount > 0) {
      showError(`Vibe Check failed for ${failCount} tracks.`);
    }
  };

  if (authLoading || isFetchingSettings || loading) {
    return <DashboardSkeleton />;
  }

  if (loadError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-studio-background p-6">
        <div className="max-w-md space-y-4 text-center">
          <h2 className="text-xl font-black tracking-tight text-studio-foreground">Couldn't load your workspace</h2>
          <p className="text-sm text-studio-muted">{loadError}</p>
          <button
            type="button"
            onClick={() => fetchSetlistsAndRepertoire(true)}
            className="h-11 rounded-xl bg-indigo-600 px-5 text-xs font-bold text-white hover:bg-indigo-500"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-studio-background text-studio-foreground flex flex-col relative overflow-hidden">
      <div className="absolute top-0 left-0 w-full h-[420px] bg-gradient-to-b from-indigo-500/[0.06] to-transparent pointer-events-none" />

      <div className="flex-1 flex flex-col w-full max-w-[1600px] mx-auto p-4 md:p-6 lg:p-8 pb-32 md:pb-28 overflow-y-auto custom-scrollbar relative z-10">
        <Tabs value={activeDashboardView} onValueChange={(v) => setSearchParams({ view: v })} className="w-full">
          {/* The header is the top of the page: brand, Reader entry point,
              tools and the Gigs/Repertoire tabs. The old "Welcome Back +
              date" block above it duplicated the brand and pushed the
              primary controls down, so it was removed. */}
          <DashboardHeader
            onOpenReader={() => openReaderAt(null)}
            onOpenStorageAudit={() => setIsStorageAuditOpen(true)}
            onOpenAdmin={openAdminPanel}
            onOpenMDAudit={() => setIsMDAuditOpen(true)}
            onToggleShuffleAll={handleToggleShuffleAll}
            isShuffleAllMode={isShuffleAllMode}
            onOpenKeyMatrix={() => setIsKeyManagementOpen(true)}
            onOpenPreferences={() => setIsPreferencesOpen(true)}
            onOpenUserGuide={() => setIsUserGuideOpen(true)}
          />

          {isMobile ? (
            /* Phone: no metrics, no charts — just two huge, one-tap targets. */
            <div className="mb-6 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={activeDashboardView === 'gigs' ? handlePlayWholeSet : handlePlayAll}
                aria-label={activeDashboardView === 'gigs' ? 'Play all songs in this set' : 'Play all songs'}
                className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-2xl bg-emerald-700 text-white shadow-lg shadow-emerald-700/30 transition-all active:scale-95"
              >
                <Play className="h-8 w-8 fill-current" />
                <span className="text-xs font-black uppercase tracking-widest">
                  {activeDashboardView === 'gigs' ? 'Play Set' : 'Play All'}
                </span>
              </button>
              <button
                type="button"
                onClick={activeDashboardView === 'gigs' ? handleShuffleSetAll : handleShuffleAll}
                aria-label={activeDashboardView === 'gigs' ? 'Shuffle all songs in this set' : 'Shuffle all songs'}
                className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-2xl bg-indigo-600 text-white shadow-lg shadow-indigo-600/30 transition-all active:scale-95"
              >
                <Shuffle className="h-8 w-8" />
                <span className="text-xs font-black uppercase tracking-widest">
                  {activeDashboardView === 'gigs' ? 'Shuffle Set' : 'Shuffle All'}
                </span>
              </button>
            </div>
          ) : (
            <>
              <RepertoireSummary repertoire={masterRepertoire} />

              {isGoalTrackerEnabled && (
                <div className="mb-12 animate-in fade-in slide-in-from-top-6 duration-700 delay-100">
                  <GoalTracker repertoire={masterRepertoire} onFilterApply={(f) => setActiveFilters(prev => ({...prev, ...f}))} />
                </div>
              )}
            </>
          )}

          {activeDashboardView === 'gigs' && !activeSetlistId && !loading && (
            <div className="flex flex-col items-center justify-center py-24 text-center space-y-6 animate-in fade-in zoom-in duration-700">
              <div className="bg-slate-900/50 p-10 rounded-[3rem] border border-white/5 shadow-2xl">
                <Calendar className="w-16 h-16 text-indigo-500 mx-auto mb-6 opacity-50" />
                <h2 className="text-2xl font-black uppercase tracking-tight">No Gigs Found</h2>
                <p className="text-slate-400 max-w-xs mx-auto mt-2 font-medium">
                  Create your first setlist to start managing your performances.
                </p>
                <Button
                  onClick={handleCreateSetlist}
                  className="mt-8 h-14 px-8 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-black uppercase tracking-widest gap-3 shadow-xl shadow-indigo-600/20 transition-all hover:scale-105"
                >
                  <Plus className="w-5 h-5" /> Create Setlist
                </Button>
              </div>
            </div>
          )}

          {activeSong && (
            <div className="mb-12 animate-in fade-in slide-in-from-top-8 duration-700 delay-200">
              <ActiveSongBanner 
                song={activeSong} 
                isPlaying={audio.isPlaying} 
                onTogglePlayback={async () => {
                  const audioUrl = activeSong.audio_url || activeSong.previewUrl;
                  if (!audio.isPlaying && audioUrl && !audio.currentUrl) {
                    await audio.loadFromUrl(audioUrl, activeSong.pitch || 0, false);
                    await new Promise(r => setTimeout(r, 300));
                  }
                  await audio.togglePlayback();
                }} 
                onClear={() => playback.clear()} 
                isLoadingAudio={audio.isLoadingAudio} 
                nextSongName={filteredAndSortedSongs[filteredAndSortedSongs.findIndex(s => s.id === activeSong.id) + 1]?.name}
                onNext={() => playNext(true)} 
                onPrevious={() => {
                  const songs = activeDashboardView === 'gigs' ? filteredAndSortedSongs : masterRepertoire;
                  const idx = songs.findIndex(s => s.id === activeSong.id || s.master_id === activeSong.id);
                  if (idx > 0) handleSelectSong(songs[idx - 1], true);
                }}
                onSongClick={(song) => {
                  setWizardStandaloneSong(song);
                  setIsWizardStandaloneOpen(true);
                }}
              />
            </div>
          )}

          <TabsContent value="gigs" className="mt-0 space-y-10 animate-in fade-in duration-700 delay-400">
            {activeSetlistId && (
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
                <SetlistSelector 
                  setlists={allSetlists} 
                  currentId={activeSetlistId} 
                  onSelect={(id) => { setActiveSetlistId(id); localStorage.setItem('active_setlist_id', id); }} 
                  onCreate={handleCreateSetlist} 
                  onDelete={handleDeleteSetlist} 
                  onDuplicate={handleDuplicateSetlist}
                  onRename={handleRenameSetlist}
                  onOpenGigPlanner={() => setIsGigPlannerOpen(true)}
                  defaultSetlistId={defaultSetlistId}
                  onSetDefault={(id) => {
                    if (defaultSetlistId === id) {
                      setDefaultSetlistId(null);
                      localStorage.removeItem('default_setlist_id');
                    } else {
                      setDefaultSetlistId(id);
                      localStorage.setItem('default_setlist_id', id);
                    }
                  }}
                />
              </div>
            )}
            {activeSetlist && (
              <>
                {!isMobile && (
                  <SetlistStats songs={filteredAndSortedSongs} goalSeconds={activeSetlist.time_goal} onPlayAll={handlePlayVisible} onShuffleAll={handleShuffleSet} onShuffleReader={handleShuffleReader} isAutoplayActive={isAutoplayActive} />
                )}
                <SetlistManager
                  songs={filteredAndSortedSongs}
                  totalSongCount={activeSetlist.songs.length}
                  onSelect={handleSelectSong}
                  onEdit={handleEditSong}
                  onUpdateKey={async (id, targetKey) => {
                    const song = activeSetlist.songs.find(s => s.id === id);
                    if (song) {
                      const newPitch = calculateSemitones(song.originalKey || 'C', targetKey);
                      await handleUpdateSongInSetlist(id, { targetKey, pitch: newPitch });
                    }
                  }}
                  onUpdateSong={handleUpdateSongInSetlist}
                  onTogglePlayed={handleTogglePlayed}
                  onReorder={handleReorderSongs}
                  onUpdateSetlistSongs={handleUpdateSetlistSongs}
                  onOpenSortModal={() => setIsSetlistSortModalOpen(true)}
                  onBulkVibeCheck={handleBulkVibeCheck}
                  masterRepertoire={masterRepertoire}
                  activeSetlistId={activeSetlistId}
                  isFilterOpen={isFilterOpen}
                  setIsFilterOpen={setIsFilterOpen}
                  sortMode={gigSortMode}
                  setSortMode={setSortMode}
                  activeFilters={activeFilters}
                  setActiveFilters={setActiveFilters}
                  searchTerm={searchTerm}
                  setSearchTerm={setSearchTerm}
                  showHeatmap={showHeatmap}
                  allSetlists={allSetlists}
                  onRemove={handleRemoveSongFromSetlist}
                  onLinkAudio={() => {}}
                  onSyncProData={async () => {}}
                  onOpenSetReader={handleOpenSetReader}
                  onOpenSetKaraoke={handleOpenSetKaraoke}
                  onPlaySet={handlePlaySet}
                  onCompileSetSongs={handleCompileSetSongs}
                  onReshuffleSubset={handleReshuffleSubset}
                  onRenameSet={handleRenameSetGroup}
                  onRefresh={fetchSetlistsAndRepertoire}
                  onAddSongs={() => setIsGlobalSearchOpen(true)}
                  onOpenWizard={(song) => { setWizardStandaloneSong(song); setIsWizardStandaloneOpen(true); }}
                />
              </>
            )}
          </TabsContent>
          
          <TabsContent value="repertoire" className="mt-0 space-y-10 animate-in fade-in duration-700 delay-400">
            <div className="flex items-center justify-between gap-4 mb-2">
              <div>
                <h3 className="text-sm font-black uppercase tracking-widest text-indigo-400">Reader</h3>
                <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest">Open the reader with all songs that have a preferred reader set.</p>
              </div>
              <Button onClick={handleOpenPreferredReader} className="h-11 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-[10px] uppercase tracking-widest gap-2">
                <FileText className="w-4 h-4" /> Open Reader
              </Button>
            </div>
            <Suspense fallback={<LoadingSpinner />}>
            <RepertoireView 
              repertoire={masterRepertoire} 
              onEditSong={handleEditSong} 
              allSetlists={allSetlists} 
              onRefreshRepertoire={() => fetchSetlistsAndRepertoire()} 
              searchTerm={searchTerm} 
              setSearchTerm={setSearchTerm} 
              sortMode={repertoireSortMode}
              setSortMode={setSortMode}
              activeFilters={activeFilters} 
              setActiveFilters={setActiveFilters} 
              onUpdateSetlistSongs={handleUpdateSetlistSongs} 
              onDeleteSong={handleDeleteSong} 
              onAddSong={async (s) => { if (!userId) return undefined; const synced = await syncToMasterRepertoire(userId, [s]); await fetchSetlistsAndRepertoire(); return synced[0]; }} 
              onOpenAdmin={openAdminPanel} 
              activeSetlistId={activeSetlistId} 
              userId={userId} 
              onBulkVibeCheck={handleBulkVibeCheck} 
              onAutoLink={handleAutoLink}
              onClearAutoLinks={handleClearAutoLinks}
              onRetryFailed={handleRetryFailed}
              retryFailedCount={retryFailedCount}
              onBulkRefreshAudio={handleBulkRefreshAudio}
              missingAudioCount={missingAudioCount}
              isBulkDownloading={isBulkDownloading}
            />
            </Suspense>
          </TabsContent>
        </Tabs>
      </div>

      <FloatingCommandDock 
        onOpenSearch={() => setIsGlobalSearchOpen(true)} 
        onOpenPractice={() => {}} 
        onOpenReader={(id) => openReaderAt(id || null)} 
        onOpenRandomReader={handleOpenRandomReader}
        onOpenAdmin={openAdminPanel} 
        onOpenPreferences={() => setIsPreferencesOpen(true)} 
        onToggleHeatmap={() => setShowHeatmap(!showHeatmap)} 
        onOpenUserGuide={() => setIsUserGuideOpen(true)} 
        showHeatmap={showHeatmap} 
        viewMode={activeDashboardView} 
        hasPlayableSong={!!activeSong} 
        isPlaying={audio.isPlaying} 
        onTogglePlayback={audio.togglePlayback} 
        activeSongId={activeSong?.master_id || activeSong?.id} 
        onSetMenuOpen={setFloatingDockMenuOpen} 
        isMenuOpen={floatingDockMenuOpen} 
        onOpenPerformance={() => setIsPerformanceOverlayOpen(true)} 
        hasReadableChart={!!activeSong} 
        onToggleLogViewer={() => setIsLogViewerOpen(prev => !prev)} 
        onShuffleAll={handleShuffleAll}
      />

      <LogViewer isOpen={isLogViewerOpen} onClose={() => setIsLogViewerOpen(false)} />

      <Dialog open={isCreateDialogOpen} onOpenChange={(open) => { if (!open) setIsCreateDialogOpen(false); }}>
        <DialogContent className="max-w-md bg-studio-surface border-studio-border text-studio-foreground rounded-[2rem] p-8 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-xl font-black uppercase tracking-tight">Create Setlist</DialogTitle>
            <DialogDescription className="text-studio-muted font-medium">Enter a name for your new setlist.</DialogDescription>
          </DialogHeader>
          <Input
            value={newSetlistName}
            onChange={(e) => setNewSetlistName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && doCreateSetlist()}
            placeholder="Setlist name..."
            className="bg-studio-raised border-studio-border h-11 px-5 rounded-xl text-studio-foreground placeholder:text-studio-muted mt-2"
            autoFocus
          />
          <DialogFooter className="mt-4">
            <Button onClick={() => setIsCreateDialogOpen(false)} variant="ghost" className="h-11 px-6 rounded-xl text-studio-muted hover:text-studio-foreground">Cancel</Button>
            <Button onClick={doCreateSetlist} disabled={!newSetlistName.trim()} className="h-11 px-6 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-[10px] uppercase tracking-widest">Create</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!renameTarget} onOpenChange={(open) => { if (!open) setRenameTarget(null); }}>
        <DialogContent className="max-w-md bg-studio-surface border-studio-border text-studio-foreground rounded-[2rem] p-8 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-xl font-black uppercase tracking-tight">Rename Setlist</DialogTitle>
            <DialogDescription className="text-studio-muted font-medium">Enter a new name for this setlist.</DialogDescription>
          </DialogHeader>
          <Input
            value={renameTarget?.currentName || ""}
            onChange={(e) => setRenameTarget(prev => prev ? { ...prev, currentName: e.target.value } : null)}
            onKeyDown={(e) => e.key === 'Enter' && doRenameSetlist()}
            placeholder="Setlist name..."
            className="bg-studio-raised border-studio-border h-11 px-5 rounded-xl text-studio-foreground placeholder:text-studio-muted mt-2"
            autoFocus
          />
          <DialogFooter className="mt-4">
            <Button onClick={() => setRenameTarget(null)} variant="ghost" className="h-11 px-6 rounded-xl text-studio-muted hover:text-studio-foreground">Cancel</Button>
            <Button onClick={doRenameSetlist} disabled={!renameTarget?.currentName.trim()} className="h-11 px-6 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-[10px] uppercase tracking-widest">Rename</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}>
        <AlertDialogContent className="max-w-md bg-studio-surface border-studio-border text-studio-foreground rounded-[2rem] p-8 shadow-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-xl font-black uppercase tracking-tight">Delete Setlist?</AlertDialogTitle>
            <AlertDialogDescription className="text-studio-muted font-medium">
              This will permanently delete this setlist and all its song associations. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-6">
            <AlertDialogCancel className="h-11 px-6 rounded-xl bg-studio-raised text-studio-foreground hover:bg-studio-border border-none font-black text-[10px] uppercase tracking-widest">Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={doDeleteSetlist} className="h-11 px-6 rounded-xl bg-red-600 hover:bg-red-700 text-white font-black text-[10px] uppercase tracking-widest">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {hasOpenedModal && (
        <Suspense fallback={<LoadingSpinner />}>
        <DashboardModals
          userId={userId}
          activeSetlist={activeSetlist}
          activeSong={activeSong}
          playbackQueue={playback.queue}
          filteredAndSortedSongs={filteredAndSortedSongs}
          masterRepertoire={masterRepertoire}
          allSetlists={allSetlists}
          audio={audio}
          globalKeyPreference={globalKeyPreference}
          preventStageKeyOverwrite={preventStageKeyOverwrite}
          isSongStudioModalOpen={isSongStudioModalOpen}
          setIsSongStudioModalOpen={setIsSongStudioModalOpen}
          songStudioModalSongId={songStudioModalSongId}
          songStudioModalGigId={songStudioModalGigId}
          songStudioDefaultTab={songStudioDefaultTab}
          songStudioVisibleSongs={songStudioVisibleSongs}
          isPerformanceOverlayOpen={isPerformanceOverlayOpen}
          setIsPerformanceOverlayOpen={setIsPerformanceOverlayOpen}
          isAdminPanelOpen={isAdminPanelOpen}
          setIsAdminPanelOpen={setIsAdminPanelOpen}
          isPreferencesOpen={isPreferencesOpen}
          setIsPreferencesOpen={setIsPreferencesOpen}
          isUserGuideOpen={isUserGuideOpen}
          setIsUserGuideOpen={setIsUserGuideOpen}
          isKeyManagementOpen={isKeyManagementOpen}
          setIsKeyManagementOpen={setIsKeyManagementOpen}
          isGlobalSearchOpen={isGlobalSearchOpen}
          setIsGlobalSearchOpen={setIsGlobalSearchOpen}
          isSetlistSortModalOpen={isSetlistSortModalOpen}
          setIsSetlistSortModalOpen={setIsSetlistSortModalOpen}
          isSetlistSettingsOpen={isSetlistSettingsOpen}
          setIsSetlistSettingsOpen={setIsSetlistSettingsOpen}
          isMDAuditOpen={isMDAuditOpen}
          setIsMDAuditOpen={setIsMDAuditOpen}
          isGigPlannerOpen={isGigPlannerOpen}
          setIsGigPlannerOpen={setIsGigPlannerOpen}
          isShortcutSheetOpen={isShortcutSheetOpen}
          setIsShortcutSheetOpen={setIsShortcutSheetOpen}
          isStorageAuditOpen={isStorageAuditOpen}
          setIsStorageAuditOpen={setIsStorageAuditOpen}
          activeSetGroup={activeSetGroup}
          setActiveSetGroup={setActiveSetGroup}
          auditData={auditData}
          isAuditLoading={isAuditLoading}
          isWizardStandaloneOpen={isWizardStandaloneOpen}
          wizardStandaloneSong={wizardStandaloneSong}
          onWizardClose={() => { setIsWizardStandaloneOpen(false); setWizardStandaloneSong(null); }}
          onWizardAutoSave={handleWizardAutoSave}
          onWizardGoToTab={handleWizardGoToTab}
          onNextTrack={playback.next}
          onPreviousTrack={playback.previous}
          onShuffleQueue={handleShufflePerformanceQueue}
          onUpdateSongInSetlist={handleUpdateSongInSetlist}
          onUpdateSetlistSongs={handleUpdateSetlistSongs}
          onDeleteSetlist={handleDeleteSetlist}
          onRenameSetlist={handleRenameSetlist}
          onReorderSongs={handleReorderSongs}
          onRefreshRepertoire={() => fetchSetlistsAndRepertoire()}
          onAddExistingSong={async (s) => { if (userId) { await syncToMasterRepertoire(userId, [s]); await fetchSetlistsAndRepertoire(); } }}
          onGlobalSearchAdd={handleGlobalSearchAdd}
          onBuildGig={handleBuildGig}
          onSetSongStudioVisibleSongs={setSongStudioVisibleSongs}
          onSetSongStudioModalGigId={setSongStudioModalGigId}
          onSetSongStudioModalSongId={setSongStudioModalSongId}
          onSetSongStudioDefaultTab={setSongStudioDefaultTab}
        />
        </Suspense>
      )}
    </div>
  );
};

export default Index;