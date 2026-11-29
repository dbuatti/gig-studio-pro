"use client";
import { safeJsonParse } from '@/utils/safeJson';

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/components/AuthProvider';
import { SetlistSong, UGChordsConfig, EnergyZone } from '@/components/SetlistManager';
import { Button } from '@/components/ui/button';
import { Loader2, Sparkles, Frown, Meh, Smile, Shuffle, SlidersHorizontal, Play, Pause, SkipBack, SkipForward, FileText, AlertTriangle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { DEFAULT_UG_CHORDS_CONFIG } from '@/utils/constants';
import { DEFAULT_FILTERS } from '@/components/SetlistFilters';
import { useSettings, KeyPreference } from '@/hooks/use-settings';
import { calculateReadiness, syncToMasterRepertoire } from '@/utils/repertoireSync';
import { normalizeSearch } from '@/utils/searchUtils';
import { showError, showSuccess, showInfo } from '@/utils/toast';
import UGChordsReader from '@/components/UGChordsReader';
import { useToneAudio } from '@/hooks/use-tone-audio';
import { usePlaybackActions } from '@/components/PlaybackProvider';
import { calculateSemitones } from '@/utils/keyUtils';
import { useReaderSettings } from '@/hooks/use-reader-settings';
import PreferencesModal from '@/components/PreferencesModal';
import SheetReaderHeader from '@/components/SheetReaderHeader';
import SheetReaderSidebar from '@/components/SheetReaderSidebar';
import { useHarmonicSync } from '@/hooks/use-harmonic-sync';
import RepertoireSearchModal from '@/components/RepertoireSearchModal';
import ReadinessWizardModal from '@/components/ReadinessWizardModal';
import { AnimatePresence, motion } from 'framer-motion';
import { Document, Page, pdfjs } from 'react-pdf';
import { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';
import { useDrag } from '@use-gesture/react';
import { animated } from '@react-spring/web';
import SheetReaderAudioPlayer from '@/components/SheetReaderAudioPlayer';
import LinkEditorOverlay from '@/components/LinkEditorOverlay';
import LinkDisplayOverlay, { SheetLink } from '@/components/LinkDisplayOverlay';
import LinkSizeModal from '@/components/LinkSizeModal';
import { sortSongsByStrategy } from '@/utils/SetlistGenerator';
import SongInfoOverlay from '@/components/SongInfoOverlay';
import KeyReminderPill from '@/components/KeyReminderPill';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useIsMobile } from '@/hooks/use-mobile';
import { useWakeLock } from '@/hooks/use-wake-lock';

// Ensure worker is configured
pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.js';

export type ChartType = 'pdf' | 'leadsheet' | 'chords';

const SheetReaderMode: React.FC = () => {
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const { songId: routeSongId } = useParams<{ songId?: string }>();
  const [searchParams] = useSearchParams();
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

  const [baseSongs, setBaseSongs] = useState<SetlistSong[]>([]);
  const [readerMode, setReaderMode] = useState<'practice' | 'preferred' | 'live'>(() => {
    const saved = localStorage.getItem('reader_mode');
    return saved === 'practice' || saved === 'preferred' || saved === 'live' ? saved : 'preferred';
  });
  const [fullMasterRepertoire, setFullMasterRepertoire] = useState<SetlistSong[]>([]);
  const [currentSetlistSongs, setCurrentSetlistSongs] = useState<SetlistSong[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isRepertoireSearchModalOpen, setIsRepertoireSearchModalOpen] = useState(false);
  const [isReadinessWizardOpen, setIsReadinessWizardOpen] = useState(false);
  const [isAudioPlayerVisible, setIsAudioPlayerVisible] = useState(true);
  const [isPortrait, setIsPortrait] = useState(window.innerHeight > window.innerWidth);
  const [isZenMode, setIsZenMode] = useState(false); 
  const [showKeyReminder, setShowKeyReminder] = useState(false);
  // Keep the screen awake while the reader is open so the chart never sleeps mid-gig.
  const { isActive: isWakeLockActive } = useWakeLock(true);

  const hasPreferredReader = (s: SetlistSong) => !!s.preferred_reader && s.preferred_reader !== 'unsure';
  const isReadableChart = (s: SetlistSong) => !!(s.pdfUrl || s.leadsheetUrl || s.ug_chords_text || s.sheet_music_url);
  const hasPdf = (s: SetlistSong) => !!(s.pdfUrl || s.sheet_music_url || s.leadsheetUrl);
  const hasChords = (s: SetlistSong) => !!(s.ug_chords_text || s.ugUrl);
  // When a source override is active, hide songs that lack that resource.
  const matchesResource = (s: SetlistSong) => {
    if (forceReaderResource === 'force-pdf') return hasPdf(s);
    if (forceReaderResource === 'force-chords' || forceReaderResource === 'force-ug') return hasChords(s);
    return true;
  };
  const allSongs = useMemo(() => {
    const pool = baseSongs.filter(matchesResource);
    if (readerMode === 'practice') {
      // Surface the songs that need the most work first: no preferred reader,
      // no sheet music / chords, then lowest readiness.
      const needScore = (s: SetlistSong) => {
        let score = 0;
        if (!hasPreferredReader(s)) score += 4;
        if (!s.pdfUrl && !s.sheet_music_url) score += 3;
        if (!s.ug_chords_text) score += 2;
        if (!s.leadsheetUrl) score += 1;
        score += (100 - calculateReadiness(s)) / 100;
        return score;
      };
      return [...pool].sort((a, b) => needScore(b) - needScore(a));
    }
    if (readerMode === 'preferred') return pool.filter(s => hasPreferredReader(s) && isReadableChart(s));
    return pool.filter(s => hasPreferredReader(s) && isReadableChart(s) && calculateReadiness(s) >= 70 && (s.comfort_level || 0) > 0);
  }, [baseSongs, readerMode, forceReaderResource]);

  const currentSong = useMemo(() => allSongs[currentIndex] || null, [allSongs, currentIndex]);

  const totalSets = useMemo(() => {
    const sets = new Set(allSongs.map(s => s.set_group).filter(g => g && g !== 99));
    return sets.size;
  }, [allSongs]);

  const readerKeyPreference = useMemo<'sharps' | 'flats'>(() => {
    if (currentSong?.key_preference && currentSong.key_preference !== 'neutral') {
      return currentSong.key_preference as 'sharps' | 'flats';
    }
    if (globalKeyPreference !== 'neutral') {
      return globalKeyPreference as 'sharps' | 'flats';
    }
    return 'sharps';
  }, [currentSong?.key_preference, globalKeyPreference]);
  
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

  const audioEngine = useToneAudio(true);
  const { isPlaying, stopPlayback, setPitch: setAudioPitch } = audioEngine;

  // The dashboard's background set player owns a separate engine. If the
  // reader starts its own playback, take over so the two never play at once.
  const { stop: stopGlobalPlayback } = usePlaybackActions();
  const stopGlobalRef = useRef(stopGlobalPlayback);
  stopGlobalRef.current = stopGlobalPlayback;
  const readerWasPlayingRef = useRef(false);
  useEffect(() => {
    if (isPlaying && !readerWasPlayingRef.current) stopGlobalRef.current();
    readerWasPlayingRef.current = isPlaying;
  }, [isPlaying]);

  const chartContainerRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const overlayWrapperRef = useRef<HTMLDivElement>(null);
  const swipeThreshold = 40; 
  const navigatedRef = useRef(false);
  const lastSwipeAtRef = useRef(0);
  const reminderTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    const handleResize = () => setIsPortrait(window.innerHeight > window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    const savedPage = sessionStorage.getItem(`reader_pdf_page_${currentSong?.id}`);
    setPdfCurrentPage(savedPage ? Number(savedPage) || 1 : 1);
    setPdfNumPages(null);
    setPdfScale(null);
    setPdfDocument(null);
    setLinks([]);
    if (chartContainerRef.current) {
      chartContainerRef.current.scrollTop = 0;
      chartContainerRef.current.scrollLeft = 0;
    }
    if (pageRef.current?.parentElement) {
      pageRef.current.parentElement.scrollTop = 0;
    }
  }, [currentSong?.id]);

  // Remember which song the user is viewing so an unprompted reload (iOS PWA)
  // can restore it instead of resetting to the first song of the set.
  useEffect(() => {
    if (currentSong?.id) sessionStorage.setItem('reader_current_song_id', currentSong.id);
  }, [currentSong?.id]);

  // Remember the PDF page per song.
  useEffect(() => {
    if (currentSong?.id) sessionStorage.setItem(`reader_pdf_page_${currentSong.id}`, String(pdfCurrentPage));
  }, [currentSong?.id, pdfCurrentPage]);

  const handleLocalSongUpdate = useCallback((songId: string, updates: Partial<SetlistSong>) => {
    setBaseSongs(prev => prev.map(s => s.id === songId ? { ...s, ...updates } : s));
    setFullMasterRepertoire(prev => prev.map(s => (s.master_id || s.id) === (updates.master_id || songId) ? { ...s, ...updates } : s));
    setCurrentSetlistSongs(prev => prev.map(s => s.id === songId ? { ...s, ...updates } : s));
  }, []);

  const handleAutoSave = useCallback(async (updates: Partial<SetlistSong>): Promise<boolean> => {
    if (!currentSong || !userId) return false;
    try {
      const masterId = currentSong.master_id || currentSong.id;
      const result = await syncToMasterRepertoire(user.id, [{
        ...updates,
        id: masterId,
        name: currentSong.name,
        artist: currentSong.artist
      }]);
      if (result[0]) handleLocalSongUpdate(currentSong.id, { ...result[0], master_id: masterId });
      return true;
    } catch (err) {
      showError(`Auto-save failed: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }, [currentSong, user, handleLocalSongUpdate]);

  const harmonicSync = useHarmonicSync({
    formData: {
      id: currentSong?.master_id || currentSong?.id,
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

  useEffect(() => {
    if (!currentSong || (selectedChartType !== 'pdf' && selectedChartType !== 'leadsheet')) {
      setShowKeyReminder(false);
      return;
    }
    setShowKeyReminder(true);
    if (reminderTimeoutRef.current) clearTimeout(reminderTimeoutRef.current);
    reminderTimeoutRef.current = setTimeout(() => setShowKeyReminder(false), 4000);
    return () => { if (reminderTimeoutRef.current) clearTimeout(reminderTimeoutRef.current); };
  }, [currentSong?.id, effectiveTargetKey, effectivePitch, selectedChartType]);

  const handleUpdateKey = useCallback(async (newTargetKey: string) => {
    if (!currentSong || !userId) return;
    setTargetKey(newTargetKey); 
    setAudioPitch(calculateSemitones(currentSong.originalKey || 'C', newTargetKey));
    if (isStageKeyLocked) showInfo(`Stage Key temporarily set to ${newTargetKey}`);
    else showSuccess(`Stage Key set to ${newTargetKey}`);
  }, [currentSong, user, isStageKeyLocked, setTargetKey, setAudioPitch]);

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
  }, [currentSong?.id]);

  const fetchSongs = useCallback(async () => {
    if (!userId) return;
    setInitialLoading(true);
    setLoadError(null);
    try {
      const readerViewMode = sessionStorage.getItem('reader_view_mode');
      const readerSetlistId = sessionStorage.getItem('reader_setlist_id');
      // On a normal (fresh) open the URL carries the starting song. After an
      // unprompted reload (iOS PWA) we restore the song the user was actually
      // viewing instead of jumping back to the first song of the set.
      const isFreshOpen = sessionStorage.getItem('reader_fresh_open') === '1';
      if (isFreshOpen) sessionStorage.removeItem('reader_fresh_open');
      let targetId = routeSongId || searchParams.get('id');
      const savedFilters = localStorage.getItem('gig_active_filters');
      const activeFilters = { ...DEFAULT_FILTERS, ...safeJsonParse(savedFilters, {}) };
      const searchTerm = (localStorage.getItem('gig_search_term') || "").toLowerCase();
      const sortMode = (localStorage.getItem('gig_sort_mode') as string) || 'none';

      const { data: masterData, error: masterError } = await supabase.from('repertoire').select('*').eq('user_id', userId).order('title');
      if (masterError) throw masterError;
      
      const masterRepertoireList: SetlistSong[] = (masterData || []).map((d: Record<string, unknown>) => ({
        id: d.id, master_id: d.id, name: d.title, artist: d.artist,
        originalKey: d.original_key ?? 'TBC', targetKey: d.target_key ?? d.original_key ?? 'TBC',
        pitch: d.pitch ?? 0, previewUrl: d.extraction_status === 'completed' && d.audio_url ? d.audio_url : d.preview_url,
        youtubeUrl: d.youtube_url, ugUrl: d.ug_url, appleMusicUrl: d.apple_music_url,
        pdfUrl: d.pdf_url, leadsheetUrl: d.leadsheet_url, bpm: d.bpm, genre: d.genre,
        isSyncing: false, isMetadataConfirmed: d.is_metadata_confirmed, isKeyConfirmed: d.is_key_confirmed,
        notes: d.notes, lyrics: d.lyrics, resources: d.resources || [], user_tags: d.user_tags || [],
        is_pitch_linked: d.is_pitch_linked ?? true, duration_seconds: d.duration_seconds,
        key_preference: d.key_preference, is_active: d.is_active, isApproved: d.is_approved,
        is_ready_to_sing: d.is_ready_to_sing, preferred_reader: d.preferred_reader,
        ug_chords_text: d.ug_chords_text, ug_chords_config: d.ug_chords_config || DEFAULT_UG_CHORDS_CONFIG,
        is_ug_chords_present: d.is_ug_chords_present, highest_note_original: d.highest_note_original,
        audio_url: d.audio_url, extraction_status: d.extraction_status,
        fineTune: d.fineTune, tempo: d.tempo, volume: d.volume,
        energy_level: d.energy_level as EnergyZone,
        comfort_level: d.comfort_level ?? 0,
        needs_improvement: d.needs_improvement ?? false,
        readiness_checklist: d.readiness_checklist || [],
        sheet_music_url: d.sheet_music_url,
      }));
      setFullMasterRepertoire(masterRepertoireList);

      // Restore the song the user was viewing after an unprompted reload.
      if (!isFreshOpen) {
        const persistedCurrent = sessionStorage.getItem('reader_current_song_id');
        if (persistedCurrent && masterRepertoireList.some(s => s.id === persistedCurrent || s.master_id === persistedCurrent)) {
          targetId = persistedCurrent;
        }
      }

      // Handle random shuffle mode
      const shuffleParam = searchParams.get('shuffle');
      if (shuffleParam === '1') {
        const shuffledIdsJson = sessionStorage.getItem('reader_random_ids');
        if (shuffledIdsJson) {
          const shuffledIds = safeJsonParse<string[]>(shuffledIdsJson, []);
          const shuffledSongs = shuffledIds
            .map(id => masterRepertoireList.find(s => s.id === id))
            .filter(Boolean) as SetlistSong[];
          const readableShuffled = shuffledSongs.filter(s => s.pdfUrl || s.leadsheetUrl || s.ug_chords_text || s.sheet_music_url);
          setBaseSongs(readableShuffled);
          if (targetId) {
            const idx = readableShuffled.findIndex(s => s.id === targetId || s.master_id === targetId);
            if (idx !== -1) setCurrentIndex(idx);
          }
          return;
        }
      }

      let currentViewSongs: SetlistSong[] = masterRepertoireList;
      const setParam = searchParams.get('set');
      if (readerViewMode === 'gigs' && readerSetlistId) {
        const { data: junctionData } = await supabase.from('setlist_songs').select('song_id, id, isPlayed, sort_order, set_group').eq('setlist_id', readerSetlistId).order('sort_order', { ascending: true });
        if (junctionData) {
          currentViewSongs = junctionData.map((j: Record<string, unknown>) => {
            const master = masterRepertoireList.find(m => m.id === j.song_id);
            return master ? { ...master, id: j.id, master_id: master.id, isPlayed: j.isPlayed || false, set_group: j.set_group || 1 } : null;
          }).filter(Boolean) as SetlistSong[];
          
          if (setParam) {
            const setNum = Number(setParam);
            currentViewSongs = currentViewSongs.filter(s => s.set_group === setNum);
          }
          
          setCurrentSetlistSongs(currentViewSongs);
        }
      }

      let filteredSongs: SetlistSong[] = currentViewSongs.filter(s => {
        if (searchTerm && !normalizeSearch(s.name).includes(normalizeSearch(searchTerm)) && !normalizeSearch(s.artist || '').includes(normalizeSearch(searchTerm))) return false;
        const readiness = calculateReadiness(s);
        if (readerMode !== 'practice' && activeFilters.readiness > 0 && readiness < activeFilters.readiness) return false;
        return true;
      });

      if (sortMode === 'ready') filteredSongs.sort((a, b) => calculateReadiness(b) - calculateReadiness(a));
      else if (sortMode === 'work') filteredSongs.sort((a, b) => calculateReadiness(a) - calculateReadiness(b));
      else if (sortMode.startsWith('energy') || sortMode === 'zig-zag' || sortMode === 'wedding-ramp') filteredSongs = sortSongsByStrategy(filteredSongs, sortMode as any);

      // Keep the full filtered set; mode-specific filtering happens in allSongs useMemo.
      setBaseSongs(filteredSongs);

      if (targetId) {
        const idx = filteredSongs.findIndex(s => s.id === targetId || s.master_id === targetId);
        if (idx !== -1) setCurrentIndex(idx);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      setLoadError(message);
      showError(`Failed to load songs: ${message}`);
    } finally {
      setInitialLoading(false);
    }
  }, [userId, routeSongId, searchParams]);

  useEffect(() => { fetchSongs(); }, [fetchSongs]);

  // Keep the current index in range when the reader mode filters the list.
  useEffect(() => {
    if (currentIndex >= allSongs.length && allSongs.length > 0) setCurrentIndex(0);
  }, [allSongs.length, currentIndex]);

  const handleReaderModeChange = useCallback((mode: 'practice' | 'preferred' | 'live') => {
    setReaderMode(mode);
    localStorage.setItem('reader_mode', mode);
    setCurrentIndex(0);
  }, []);

  const handleShuffleReaderList = useCallback(() => {
    if (allSongs.length < 2) { showInfo("Not enough songs to shuffle."); return; }
    // Fisher–Yates: unbiased, unlike sort(() => Math.random() - 0.5).
    const shuffled = [...allSongs];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    setBaseSongs(shuffled);
    setCurrentIndex(0);
    showSuccess(`Shuffled ${shuffled.length} tracks`);
  }, [allSongs]);

  const handleComfortRate = useCallback(async (level: 'sad' | 'mid' | 'happy') => {
    if (!currentSong) return;
    const updates = level === 'happy'
      ? { comfort_level: 5, is_ready_to_sing: true }
      : level === 'mid'
      ? { comfort_level: 2, is_ready_to_sing: false }
      : { comfort_level: -3, is_ready_to_sing: false };
    const saved = await handleAutoSave(updates);
    if (saved) showSuccess(level === 'happy' ? 'Marked as singable' : level === 'mid' ? 'Marked as unsure' : 'Marked as not ready');
  }, [currentSong, handleAutoSave]);

  // Reader shortcuts: M = cycle mode, S = shuffle, 1/2/3 = rate current song.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || target.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'm') {
        e.preventDefault();
        const next = readerMode === 'practice' ? 'preferred' : readerMode === 'preferred' ? 'live' : 'practice';
        handleReaderModeChange(next);
      } else if (key === 's') {
        e.preventDefault();
        handleShuffleReaderList();
      } else if (key === '1') handleComfortRate('sad');
      else if (key === '2') handleComfortRate('mid');
      else if (key === '3') handleComfortRate('happy');
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [readerMode, handleReaderModeChange, handleShuffleReaderList, handleComfortRate]);

  const fetchLinks = useCallback(async () => {
    if (!userId || !currentSong?.master_id || selectedChartType === 'chords') {
      setLinks([]);
      return;
    }
    try {
      const { data, error } = await supabase.from('sheet_links').select('*').eq('song_id', currentSong.master_id).eq('user_id', userId);
      if (error) throw new Error(error.message || "Unknown error");
      setLinks(data || []);
    } catch (err: unknown) {
      showError(`Failed to load links: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [userId, currentSong?.master_id, selectedChartType]);

  useEffect(() => { fetchLinks(); }, [fetchLinks]);

  const getBestChartType = useCallback((song: SetlistSong): ChartType => {
    if (forceReaderResource === 'force-pdf' && song.pdfUrl) return 'pdf';
    if (forceReaderResource === 'force-ug' && (song.ugUrl || song.ug_chords_text)) return 'chords';
    if (forceReaderResource === 'force-chords' && song.ug_chords_text) return 'chords';
    if (song.preferred_reader === 'ug' && (song.ugUrl || song.ug_chords_text)) return 'chords';
    if (song.preferred_reader === 'ls' && song.leadsheetUrl) return 'leadsheet';
    if (song.preferred_reader === 'fn' && (song.pdfUrl || song.sheet_music_url)) return 'pdf';
    if (song.pdfUrl || song.sheet_music_url) return 'pdf';
    if (song.leadsheetUrl) return 'leadsheet';
    if (song.ug_chords_text) return 'chords';
    return 'pdf';
  }, [forceReaderResource]);

  const currentChartDisplayUrl = useMemo(() => {
    if (!currentSong) return null;
    switch (selectedChartType) {
      case 'pdf': return currentSong.pdfUrl || currentSong.sheet_music_url || (forceReaderResource === 'force-pdf' ? currentSong.leadsheetUrl : undefined);
      case 'leadsheet': return currentSong.leadsheetUrl;
      default: return null;
    }
  }, [currentSong, selectedChartType, forceReaderResource]);

  useEffect(() => {
    if (currentSong) {
      const bestType = getBestChartType(currentSong);
      if (selectedChartType !== bestType) {
        setSelectedChartType(bestType);
        setIsChartContentLoading(true);
      }
    }
  }, [currentSong?.id, getBestChartType]);

  // Clear a stale load error whenever the current song or its resource changes.
  useEffect(() => { setChartError(false); }, [currentSong?.id, currentChartDisplayUrl]);

  const handleNext = useCallback(() => {
    if (allSongs.length > 0) {
      const nextIndex = (currentIndex + 1) % allSongs.length;
      const nextSong = allSongs[nextIndex];
      stopPlayback();
      if (currentSong?.set_group && nextSong.set_group && currentSong.set_group !== nextSong.set_group) {
        setIsSetTransitionOpen(true);
        return;
      }
      setCurrentIndex(nextIndex);
    }
  }, [allSongs, currentIndex, stopPlayback, currentSong]);

  const handleForceNext = useCallback(() => {
    if (allSongs.length > 0) {
      stopPlayback();
      setCurrentIndex((prevIndex) => (prevIndex + 1) % allSongs.length);
      setIsSetTransitionOpen(false);
    }
  }, [allSongs, stopPlayback]);

  const handleJumpToSurplus = useCallback(() => {
    const surplusIndex = allSongs.findIndex(s => s.set_group === 99);
    if (surplusIndex !== -1) {
      stopPlayback();
      setCurrentIndex(surplusIndex);
      setIsSetTransitionOpen(false);
    } else {
      showInfo("No surplus songs found.");
      handleForceNext();
    }
  }, [allSongs, stopPlayback, handleForceNext]);

  const handlePrev = useCallback(() => {
    if (allSongs.length > 0) {
      stopPlayback();
      setCurrentIndex((prevIndex) => (prevIndex - 1 + allSongs.length) % allSongs.length);
    }
  }, [allSongs, stopPlayback]);

  // Page navigation that respects the two-page spread: in spread mode we move
  // by whole spreads (2 pages) starting on an odd page, and only advance to
  // the next/previous song once the last/first spread has been passed. This
  // prevents pages being skipped or the reader getting stuck on a trailing
  // page (which previously happened when an even page became the spread start).
  const handlePageNext = useCallback(() => {
    if (selectedChartType === 'chords') { handleNext(); return; }
    const num = pdfNumPages || 1;
    const start = (showTwoPages && pdfCurrentPage % 2 === 0) ? pdfCurrentPage - 1 : pdfCurrentPage;
    const step = showTwoPages ? 2 : 1;
    const next = start + step;
    if (next > num) {
      handleNext();
    } else {
      setPdfCurrentPage(next);
    }
  }, [selectedChartType, pdfCurrentPage, pdfNumPages, showTwoPages, handleNext]);

  const handlePagePrev = useCallback(() => {
    if (selectedChartType === 'chords') { handlePrev(); return; }
    const start = (showTwoPages && pdfCurrentPage % 2 === 0) ? pdfCurrentPage - 1 : pdfCurrentPage;
    const step = showTwoPages ? 2 : 1;
    const prev = start - step;
    if (prev < 1) {
      handlePrev();
    } else {
      setPdfCurrentPage(prev);
    }
  }, [selectedChartType, pdfCurrentPage, showTwoPages, handlePrev]);

  // Keep link jumps aligned to the spread so the target page is always visible.
  const handleNavigateToPage = useCallback((pageNumber: number, _x?: number, _y?: number) => {
    let p = pageNumber || 1;
    if (p < 1) p = 1;
    if (pdfNumPages && p > pdfNumPages) p = pdfNumPages;
    if (showTwoPages && p % 2 === 0) p = Math.max(1, p - 1);
    setPdfCurrentPage(p);
  }, [pdfNumPages, showTwoPages]);

  const toggleZenMode = useCallback(() => {
    setIsZenMode(prev => !prev);
    setIsAudioPlayerVisible(isZenMode);
  }, [isZenMode]);

  const showTwoPages = useMemo(() => {
    // Phones always use the minimal single-page reader, even in landscape.
    if (isMobile) return false;
    if (isPortrait) return false;
    if (typeof window === 'undefined') return false;
    if (window.innerWidth < 800) return false;
    return selectedChartType === 'pdf' || selectedChartType === 'leadsheet';
  }, [isMobile, isPortrait, selectedChartType]);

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
      const gap = twoPage ? 16 : 0;
      // In Zen (full-screen) mode, maximize the PDF to fill the container
      // instead of leaving the small safety margins used in the normal view.
      const fitFactor = isZenMode ? 1 : 0.98;
      const scaleX = (container.clientWidth * fitFactor - gap) / totalWidth;
      const scaleY = (container.clientHeight * fitFactor) / maxHeight;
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
    return () => ro.unobserve(container);
  }, [pdfDocument, pdfCurrentPage, showTwoPages, calculatePdfScale]);

  // Clamp the restored page to the actual page count once a new chart loads.
  useEffect(() => {
    if (pdfNumPages && pdfCurrentPage > pdfNumPages) {
      setPdfCurrentPage(pdfNumPages);
    }
  }, [pdfNumPages, pdfCurrentPage]);

  // Keep the first page of a spread on an odd page in two-page view, both when
  // the view toggles and whenever the current page changes (e.g. restored
  // sessions, link jumps), so spreads never start on an even page.
  useEffect(() => {
    if (showTwoPages && pdfCurrentPage % 2 === 0) {
      setPdfCurrentPage((p) => Math.max(1, p - 1));
    }
  }, [showTwoPages, pdfCurrentPage]);

  const bind = useDrag(({ first, down, movement: [mx], direction: [dx], velocity: [vx], cancel }) => {
    if (first) navigatedRef.current = false;
    if (!down || navigatedRef.current) return;
    const isFastSwipe = Math.abs(vx) > 0.15;
    const isLongSwipe = Math.abs(mx) > swipeThreshold;
    if (isLongSwipe || isFastSwipe) {
      navigatedRef.current = true;
      lastSwipeAtRef.current = Date.now();
      if (typeof cancel === 'function') cancel();
      if (dx < 0) {
        handlePageNext();
      } else {
        handlePagePrev();
      }
      // Guarantee the guard resets even if the gesture's `last` event is
      // dropped (some browsers skip it after cancel()), which previously left
      // every subsequent swipe ignored and made pages appear to be skipped.
      window.setTimeout(() => { navigatedRef.current = false; }, 300);
    }
  }, { threshold: 5, filterTaps: true, axis: 'x' });

  const effectiveConfig = useMemo(() => {
    if (!currentSong) return DEFAULT_UG_CHORDS_CONFIG;
    const baseConfig: UGChordsConfig = {
      fontFamily: ugChordsFontFamily,
      fontSize: ugChordsFontSize + 1, 
      chordBold: ugChordsChordBold,
      chordColor: ugChordsChordColor,
      lineSpacing: ugChordsLineSpacing,
      textAlign: ugChordsTextAlign as React.CSSProperties['textAlign'],
    };
    if (currentSong.ug_chords_config) {
      return { ...baseConfig, ...currentSong.ug_chords_config, fontSize: (currentSong.ug_chords_config.fontSize || ugChordsFontSize) + 1 };
    }
    return baseConfig;
  }, [currentSong, ugChordsFontFamily, ugChordsFontSize, ugChordsChordBold, ugChordsChordColor, ugChordsLineSpacing, ugChordsTextAlign]);

  const shouldDisableScroll = disablePortraitPdfScroll && isPortrait && (selectedChartType === 'pdf' || selectedChartType === 'leadsheet');

  // Keyboard navigation for PDF pages / songs
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || target instanceof HTMLButtonElement || target instanceof HTMLAnchorElement || target.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (selectedChartType !== 'pdf' && selectedChartType !== 'leadsheet') return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        handlePageNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePagePrev();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [selectedChartType, pdfCurrentPage, pdfNumPages, showTwoPages, handlePageNext, handlePagePrev]);

  if (initialLoading) return <div className="h-screen bg-slate-950 flex items-center justify-center"><Loader2 className="w-12 h-12 animate-spin text-indigo-500" /></div>;

  if (loadError && baseSongs.length === 0) {
    return (
      <div className="h-screen w-screen bg-slate-950 text-white flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl border border-red-500/20 bg-slate-900 p-8 text-center shadow-2xl">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-red-500/10 text-red-400">
            <AlertTriangle className="h-7 w-7" />
          </div>
          <h2 className="text-lg font-black uppercase tracking-tight">Couldn't load your songs</h2>
          <p className="mt-2 text-xs leading-relaxed text-slate-400">{loadError}</p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Button onClick={() => fetchSongs()} className="h-11 rounded-xl bg-indigo-600 px-5 text-xs font-bold text-white hover:bg-indigo-500">
              Try again
            </Button>
            <Button variant="outline" onClick={() => navigate('/')} className="h-11 rounded-xl border-white/10 bg-slate-800 px-5 text-xs font-bold text-slate-200">
              Back to dashboard
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-950 text-white relative">
      {isSidebarOpen && !isZenMode && (
        <button
          type="button"
          aria-label="Close sidebar"
          onClick={() => setIsSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm md:hidden"
        />
      )}
      <div className={cn("fixed left-0 top-0 h-full w-[300px] z-50 transition-transform duration-300", isSidebarOpen && !isZenMode ? "translate-x-0" : "-translate-x-full")}>
        <SheetReaderSidebar songs={allSongs} currentIndex={currentIndex} onSelectSong={(idx) => { stopPlayback(); setCurrentIndex(idx); }} isFullScreen={isZenMode} isOpen={isSidebarOpen && !isZenMode} onToggleSidebar={() => setIsSidebarOpen(!isSidebarOpen)} />
      </div>

      <main className={cn("flex-1 flex flex-col overflow-hidden transition-all duration-300", isSidebarOpen && !isZenMode && !isMobile && "ml-[300px]")}>
        {isZenMode && <SongInfoOverlay song={currentSong} />}
        <AnimatePresence>
          {!isZenMode && (
            <SheetReaderHeader
              currentSong={currentSong}
              onClose={() => navigate(`/?view=${sessionStorage.getItem('reader_view_mode') || 'gigs'}`)} 
              onOpenRepertoireSearch={() => setIsRepertoireSearchModalOpen(true)}
              onOpenCurrentSongStudio={() => setIsReadinessWizardOpen(true)}
              isLoading={!currentSong}
              keyPreference={globalKeyPreference} 
              onUpdateKey={handleUpdateKey}
              isFullScreen={isZenMode} 
              setIsOverlayOpen={() => {}}
              pitch={effectivePitch}
              setPitch={setPitch}
              readerKeyPreference={readerKeyPreference}
              isSidebarOpen={isSidebarOpen && !isZenMode}
              onToggleSidebar={() => setIsSidebarOpen(!isSidebarOpen)}
              effectiveTargetKey={effectiveTargetKey}
              isAudioPlayerVisible={isAudioPlayerVisible}
              onToggleAudioPlayer={() => setIsAudioPlayerVisible(prev => !prev)}
              onAddLink={() => currentChartDisplayUrl && pdfDocument && setIsLinkEditorOpen(true)} 
              onToggleLinkEditMode={() => setIsEditingLinksMode(prev => !prev)} 
              onOpenLinkSizeModal={() => setIsLinkSizeModalOpen(true)}
              isEditingLinksMode={isEditingLinksMode}
              onToggleFullScreen={toggleZenMode}
              setGroup={currentSong?.set_group}
              totalSets={totalSets}
              onOpenReadinessWizard={() => setIsReadinessWizardOpen(true)}
              readiness={currentSong ? calculateReadiness(currentSong) : undefined}
              readerMode={readerMode}
              onReaderModeChange={handleReaderModeChange}
              readerResource={forceReaderResource === 'force-ug' ? 'force-chords' : forceReaderResource === 'simulation' ? 'default' : forceReaderResource}
              onReaderResourceChange={(resource) => updateReaderSetting('forceReaderResource', resource)}
              onShuffle={handleShuffleReaderList}
              onComfortRate={handleComfortRate}
              isPlaying={isPlaying}
              onTogglePlayback={audioEngine.togglePlayback}
            />
          )}
        </AnimatePresence>

        <div
          ref={chartContainerRef}
          className={cn(
            "flex-1 bg-black relative transition-all duration-500",
            isZenMode ? "mt-0" : "mt-14 md:mt-[72px]", 
            isAudioPlayerVisible && currentSong && !isZenMode ? "pb-20 md:pb-24" : "pb-0", 
            isZenMode || shouldDisableScroll ? "overflow-hidden" : "overflow-auto",
            "cursor-pointer"
          )}
          onClick={(e) => {
            // Fallback for browsers where the gesture library doesn't report
            // `tap` (e.g. some desktop/Safari pointer setups). Ignore clicks
            // that follow a swipe and clicks on real controls.
            if (Date.now() - lastSwipeAtRef.current < 400) return;
            const target = e.target as HTMLElement | null;
            if (target?.closest('button, a, input, textarea, select, [role="button"]')) return;
            toggleZenMode();
          }}
        >
          <KeyReminderPill isVisible={showKeyReminder} targetKey={effectiveTargetKey} pitch={effectivePitch} />

          {!isZenMode && (selectedChartType === 'pdf' || selectedChartType === 'leadsheet') && (pdfNumPages || 0) > 1 && (
            <div className="pointer-events-none absolute bottom-3 left-1/2 z-20 -translate-x-1/2 rounded-full border border-white/10 bg-slate-900/80 px-3 py-1 text-[10px] font-black tabular-nums tracking-widest text-slate-300 backdrop-blur-md" aria-live="polite">
              {pdfCurrentPage} <span className="text-slate-500">/</span> {pdfNumPages}
            </div>
          )}

          <animated.div 
            {...bind()}  
            style={{ touchAction: 'pan-y', width: '100%', height: '100%', display: 'flex', justifyContent: 'center', alignItems: 'center', padding: isZenMode ? '0' : isMobile ? '10px' : '20px' }} 
            className="relative"
          >
            {currentSong && readerMode === 'practice' && !isReadableChart(currentSong) ? (
              <div className="max-w-md w-full rounded-3xl bg-slate-900/90 border border-amber-500/30 p-8 text-center space-y-5 shadow-2xl">
                <div className="mx-auto w-16 h-16 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center">
                  <Sparkles className="w-8 h-8" />
                </div>
                <div>
                  <h3 className="text-lg font-black uppercase tracking-tight text-white">This song needs work</h3>
                  <p className="text-xs text-slate-400 font-medium mt-2 leading-relaxed">
                    No reader chart is attached yet. Open the readiness wizard to add a preferred reader, chords, or sheet music so this song becomes performance-ready.
                  </p>
                </div>
                <div className="flex items-center justify-center gap-3">
                  <Button onClick={() => setIsReadinessWizardOpen(true)} className="h-12 px-6 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-black text-[10px] uppercase tracking-widest">
                    Open Wizard
                  </Button>
                  <Button variant="outline" onClick={handleNext} className="h-12 px-6 rounded-xl border-white/10 bg-slate-800 text-slate-300 font-black text-[10px] uppercase tracking-widest">
                    Next Song
                  </Button>
                </div>
              </div>
            ) : currentSong ? (
              selectedChartType === 'chords' ? (
                <UGChordsReader key={currentSong.master_id || currentSong.id} chordsText={currentSong.ug_chords_text || ""} config={effectiveConfig} isMobile={isMobile} originalKey={currentSong.originalKey} targetKey={effectiveTargetKey} readerKeyPreference={readerKeyPreference} onChartReady={() => setIsChartContentLoading(false)} isFullScreen={isZenMode} />
              ) : (
                <div className="w-full h-full flex justify-center items-center relative"> 
                  {currentChartDisplayUrl && !chartError ? (
                    <Document
                      file={currentChartDisplayUrl}
                      onLoadSuccess={(pdf) => { setPdfNumPages(pdf.numPages); setPdfDocument(pdf); setChartError(false); setIsChartContentLoading(false); }}
                      onLoadError={() => { setChartError(true); setIsChartContentLoading(false); }}
                      loading={<Loader2 className="w-12 h-12 animate-spin text-indigo-500" />}
                      className="flex items-center justify-center gap-4" 
                    >
                      <Page pageNumber={pdfCurrentPage} scale={pdfScale || 1} renderAnnotationLayer={true} renderTextLayer={true} loading={<Loader2 className="w-8 h-8 animate-spin text-indigo-400" />} onRenderSuccess={() => setIsChartContentLoading(false)} inputRef={pageRef} />
                      {showTwoPages && pdfNumPages && pdfCurrentPage + 1 <= pdfNumPages && (
                        <Page pageNumber={pdfCurrentPage + 1} scale={pdfScale || 1} renderAnnotationLayer={true} renderTextLayer={true} loading={<Loader2 className="w-8 h-8 animate-spin text-indigo-400" />} />
                      )}
                    </Document>
                  ) : (
                    <div className="max-w-md w-full rounded-3xl border border-white/10 bg-slate-900/90 p-8 text-center shadow-2xl">
                      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-700/40 text-slate-300">
                        <FileText className="h-7 w-7" />
                      </div>
                      <h3 className="text-base font-black uppercase tracking-tight text-white">
                        {chartError ? 'Couldn’t load this chart' : 'No chart asset linked'}
                      </h3>
                      <p className="mt-2 text-xs leading-relaxed text-slate-400">
                        {chartError
                          ? 'The PDF may be unavailable or the link may be broken. Try reloading it, or attach a different sheet in the studio.'
                          : 'Attach a full score or lead sheet in the studio to see it here.'}
                      </p>
                      <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                        {chartError && (
                          <Button onClick={() => { setChartError(false); setIsChartContentLoading(true); }} className="h-11 rounded-xl bg-indigo-600 px-5 text-xs font-bold text-white hover:bg-indigo-500">
                            Retry
                          </Button>
                        )}
                        <Button variant="outline" onClick={() => setIsReadinessWizardOpen(true)} className="h-11 rounded-xl border-white/10 bg-slate-800 px-5 text-xs font-bold text-slate-200">
                          Open Studio
                        </Button>
                      </div>
                    </div>
                  )}
                  <div className="absolute inset-0 z-30 pointer-events-none" ref={overlayWrapperRef}> 
                    <LinkDisplayOverlay links={links} currentPage={pdfCurrentPage} onNavigateToPage={handleNavigateToPage} onLinkDeleted={fetchLinks} isEditingMode={isEditingLinksMode} onEditLink={() => {}} pageContainerRef={pageRef} pdfScale={pdfScale || 1} overlayWrapperRef={overlayWrapperRef} />
                  </div>
                </div>
              )
            ) : (
              <div className="max-w-md w-full rounded-3xl bg-slate-900/90 border border-white/10 p-8 text-center space-y-5 shadow-2xl">
                <div className="mx-auto w-16 h-16 rounded-2xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center">
                  <SlidersHorizontal className="w-8 h-8" />
                </div>
                <div>
                  <h3 className="text-lg font-black uppercase tracking-tight text-white">
                    {forceReaderResource !== 'default'
                      ? `No songs with ${forceReaderResource === 'force-pdf' ? 'PDFs' : 'chords'}`
                      : readerMode === 'live' ? 'No live-ready songs' : readerMode === 'preferred' ? 'No preferred-reader songs' : 'No songs in this view'}
                  </h3>
                  <p className="text-xs text-slate-400 font-medium mt-2 leading-relaxed">
                    {forceReaderResource !== 'default'
                      ? `The reader is set to show only ${forceReaderResource === 'force-pdf' ? 'PDFs / lead sheets' : 'chord charts'}. Songs without that resource are hidden. Switch the Source control back to Preferred to see everything.`
                      : readerMode === 'live'
                      ? 'Rate songs with the green happy face and reach 70% readiness to see them here.'
                      : readerMode === 'preferred'
                      ? 'Set a Preferred Reader on songs in the repertoire to build this queue.'
                      : 'Try a different search or filter.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  {forceReaderResource !== 'default' && (
                    <Button onClick={() => updateReaderSetting('forceReaderResource', 'default')} className="h-12 px-6 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-[10px] uppercase tracking-widest">
                      Reset to Preferred
                    </Button>
                  )}
                  {readerMode !== 'practice' && forceReaderResource === 'default' && (
                    <Button onClick={() => handleReaderModeChange('practice')} className="h-12 px-6 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-[10px] uppercase tracking-widest">
                      Switch to Practice
                    </Button>
                  )}
                  {readerMode === 'preferred' && forceReaderResource === 'default' && (
                    <Button onClick={() => setIsReadinessWizardOpen(true)} className="h-12 px-6 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-black text-[10px] uppercase tracking-widest">
                      Set Preferred Reader
                    </Button>
                  )}
                </div>
              </div>
            )}
          </animated.div>
          {isChartContentLoading && <div className="absolute inset-0 flex items-center justify-center bg-slate-900/80 z-20"><Loader2 className="w-12 h-12 animate-spin text-indigo-500" /></div>}
        </div>
      </main>

      <RepertoireSearchModal isOpen={isRepertoireSearchModalOpen} onClose={() => setIsRepertoireSearchModalOpen(false)} masterRepertoire={fullMasterRepertoire} currentSetlistSongs={currentSetlistSongs} onSelectSong={(s) => { const idx = allSongs.findIndex(x => x.id === s.id || x.master_id === s.master_id); stopPlayback(); if (idx !== -1) setCurrentIndex(idx); else { sessionStorage.setItem('reader_fresh_open', '1'); sessionStorage.removeItem('reader_current_song_id'); navigate(`/sheet-reader/${s.id}`); } setIsRepertoireSearchModalOpen(false); }} />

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

      {isZenMode && currentSong && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[80] flex items-center gap-1.5 rounded-full border border-white/10 bg-slate-900/85 backdrop-blur-xl px-2 py-1.5 shadow-2xl">
          <button type="button" onClick={handlePrev} aria-label="Previous song" className="h-11 w-11 rounded-full flex items-center justify-center text-slate-300 hover:bg-white/10 transition-all">
            <SkipBack className="w-4 h-4" />
          </button>
          <button type="button" onClick={audioEngine.togglePlayback} aria-label={isPlaying ? 'Pause audio' : 'Play audio'} className={cn("h-11 w-11 rounded-full flex items-center justify-center transition-all", isPlaying ? "bg-red-600 text-white" : "bg-emerald-600 text-white")}>
            {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
          </button>
          <button type="button" onClick={handleNext} aria-label="Next song" className="h-11 w-11 rounded-full flex items-center justify-center text-slate-300 hover:bg-white/10 transition-all">
            <SkipForward className="w-4 h-4" />
          </button>
          <span className="max-w-[160px] truncate text-[9px] font-black uppercase tracking-widest text-slate-400 pl-1 pr-2">{currentSong.name}</span>
          <span
            className="mr-1 flex items-center gap-1 text-[8px] font-black uppercase tracking-widest text-slate-500"
            title={isWakeLockActive ? 'Screen will stay on while the reader is open' : 'Screen-awake lock unavailable on this device'}
          >
            <span className={cn("h-1.5 w-1.5 rounded-full", isWakeLockActive ? "bg-emerald-400" : "bg-slate-600")} />
            Awake
          </span>
        </div>
      )}

      {currentChartDisplayUrl && pdfDocument && currentSong && (
        <LinkEditorOverlay isOpen={isLinkEditorOpen} onClose={() => setIsLinkEditorOpen(false)} songId={currentSong.master_id || currentSong.id} chartUrl={currentChartDisplayUrl} onLinkCreated={fetchLinks} />
      )}

      <LinkSizeModal isOpen={isLinkSizeModalOpen} onClose={() => setIsLinkSizeModalOpen(false)} onLinkSizeUpdated={fetchLinks} />

      <AlertDialog open={isSetTransitionOpen} onOpenChange={(setIsSetTransitionOpen)}>
        <AlertDialogContent className="bg-slate-950 border-white/10 text-white rounded-[2rem] p-8 shadow-2xl max-w-lg">
          <AlertDialogHeader>
            <div className="bg-indigo-600/20 w-20 h-20 rounded-[1.5rem] flex items-center justify-center text-indigo-400 mb-6 mx-auto shadow-lg shadow-indigo-900/10"><Sparkles className="w-10 h-10" /></div>
            <AlertDialogTitle className="text-3xl font-black uppercase tracking-tight text-center">Set Complete!</AlertDialogTitle>
            <AlertDialogDescription className="text-slate-400 font-medium text-lg text-center leading-relaxed">You've reached the end of <span className="text-indigo-400 font-bold">{currentSong?.set_group === 99 ? 'Surplus' : `Set ${currentSong?.set_group}`}</span>. Ready for the next phase?</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-10 flex-col sm:flex-row gap-4">
            <Button variant="outline" onClick={handleJumpToSurplus} className="flex-1 rounded-2xl border-white/5 bg-slate-900 hover:bg-slate-800 text-slate-300 font-black uppercase text-[11px] tracking-widest h-16 px-8">Jump to Surplus</Button>
            <Button onClick={handleForceNext} className="flex-1 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white font-black uppercase text-[11px] tracking-widest h-16 px-8 shadow-xl shadow-indigo-600/20">Start Next Set</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default SheetReaderMode;
