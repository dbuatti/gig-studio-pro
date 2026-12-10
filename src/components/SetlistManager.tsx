"use client";
import React, { useState, useMemo, useCallback, useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { DragDropContext, Droppable, Draggable, DropResult } from 'react-beautiful-dnd';
import { Button } from "@/components/ui/button";
import {
  CheckCircle2, CircleDashed, CloudDownload, AlertTriangle,
  ShieldCheck, Clock, ArrowRight, Check, ChevronDown,
  ChevronUp, Edit3, MoreVertical, ListMusic, Settings2, Trash2, LayoutList, Library,
  BookOpen, Tv, Sliders, Loader2, RotateCcw, Plus, Sparkles, Search, Music, GripVertical, FileWarning, PlayCircle, ShieldAlert
} from 'lucide-react';

import { ALL_KEYS_SHARP, ALL_KEYS_FLAT, formatKey, transposeKey, calculateSemitones } from '@/utils/keyUtils';
import { cn } from '@/lib/utils';
import { showSuccess, showError, showInfo, showWarning } from '@/utils/toast';
import { cleanSetlistDuplicates } from '@/utils/setlistCleanup';
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from "@/components/ui/tooltip";
import { Badge } from "@/components/ui/badge";
import { SubsetSongSuggesterModal } from './SubsetSongSuggesterModal';
import { useSettings, KeyPreference } from '@/hooks/use-settings';
import { RESOURCE_TYPES, DEFAULT_UG_CHORDS_CONFIG } from '@/utils/constants';
import { useIsMobile } from '@/hooks/use-mobile';
import SetlistFilters from './SetlistFilters';
import { DEFAULT_FILTERS, type FilterState } from '@/utils/setlistFilterState';
import { calculateReadiness, syncToMasterRepertoire, getReadinessBreakdown as buildReadinessBreakdown } from '@/utils/repertoireSync';
import { getChartStatus } from '@/utils/chartStatus';
import { matchesSearch } from '@/utils/searchUtils';
import ActiveFilterChips from '@/components/ActiveFilterChips';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { SheetLink } from './LinkDisplayOverlay';
import { sortSongsByStrategy, analyzeEnergyFatigue } from '@/utils/SetlistGenerator';
import SongRecommender from './SongRecommender';
import { supabase } from '@/integrations/supabase/client';
import SetlistRow from './SetlistRow';
import SetlistMobileCard from './SetlistMobileCard';
import SetlistControls from './SetlistControls';
import { EmptyState } from '@/components/ui/empty-state';
import InlineSetName from './InlineSetName';
import { reorderById } from '@/utils/setlistGrouping';
import { songAudioUrl } from '@/utils/playbackQueue';

export interface UGChordsConfig {
  fontFamily: string;
  fontSize: number;
  chordBold: boolean;
  chordColor: string;
  lineSpacing: number;
  textAlign: "left" | "center" | "right";
}

export type EnergyZone = 'Ambient' | 'Pulse' | 'Groove' | 'Peak';

export interface SetlistSong {
  id: string;
  master_id?: string;
  name: string;
  artworkUrl?: string;
  set_number?: number;
  artist?: string;
  previewUrl: string;
  youtubeUrl?: string;
  ugUrl?: string;
  appleMusicUrl?: string;
  pdfUrl?: string;
  leadsheetUrl?: string;
  originalKey?: string;
  targetKey?: string;
  pitch: number;
  isPlayed?: boolean;
  bpm?: string;
  genre?: string;
  isSyncing?: boolean;
  isMetadataConfirmed?: boolean;
  isKeyConfirmed?: boolean;
  notes?: string;
  lyrics?: string;
  resources?: string[];
  user_tags?: string[];
  is_pitch_linked?: boolean; 
  duration_seconds?: number;
  key_preference?: KeyPreference;
  is_active?: boolean;
  fineTune?: number;
  tempo?: number;
  volume?: number;
  isApproved?: boolean;
  is_ready_to_sing?: boolean;
  preferred_reader?: 'ug' | 'ls' | 'fn' | 'fs' | 'unsure' | null;
  ug_chords_text?: string;
  ug_chords_config?: UGChordsConfig;
  is_ug_chords_present?: boolean;
  highest_note_original?: string;
  is_ug_link_verified?: boolean; 
  metadata_source?: string; 
  sync_status?: 'IDLE' | 'SYNCING' | 'COMPLETED' | 'ERROR'; 
  last_sync_log?: string;
  auto_synced?: boolean;
  is_sheet_verified?: boolean;
  sheet_music_url?: string;
  extraction_status?: 'idle' | 'PENDING' | 'queued' | 'processing' | 'completed' | 'failed';
  extraction_error?: string;
  audio_url?: string;
  comfort_level?: number;
  needs_improvement?: boolean;
  last_extracted_at?: string;
  source_type?: string;
  is_in_library?: boolean;
  lyrics_updated_at?: string;
  chords_updated_at?: string;
  ug_link_updated_at?: string;
  highest_note_updated_at?: string;
  original_key_updated_at?: string;
  target_key_updated_at?: string;
  pdf_updated_at?: string;
  links?: SheetLink[];
  energy_level?: EnergyZone;
  set_group?: number;
  sort_order?: number;
  readiness_checklist?: string[];
}

export interface Setlist {
  id: string;
  name: string;
  songs: SetlistSong[];
  time_goal?: number;
  set_names?: Record<string, string>;
  stimulus_text?: string;
}

interface SetlistManagerProps {
  songs: SetlistSong[];
  onRemove: (id: string) => void;
  onSelect: (song: SetlistSong, forceAutoplay?: boolean) => void;
  onEdit: (song: SetlistSong) => void;
  onUpdateKey: (id: string, targetKey: string) => void;
  onTogglePlayed: (id: string) => void;
  onLinkAudio: (songName: string) => void;
  onUpdateSong: (id: string, updates: Partial<SetlistSong>) => void;
  onSyncProData: (song: SetlistSong) => Promise<void>;
  onReorder: (newSongs: SetlistSong[]) => void;
  currentSongId?: string;
  onOpenAdmin?: () => void;
  sortMode: 'none' | 'ready' | 'work' | 'manual' | 'energy-asc' | 'energy-desc' | 'zig-zag' | 'wedding-ramp';
  setSortMode: (mode: 'none' | 'ready' | 'work' | 'manual' | 'energy-asc' | 'energy-desc' | 'zig-zag' | 'wedding-ramp') => void;
  activeFilters: FilterState;
  setActiveFilters: (filters: FilterState) => void;
  searchTerm: string;
  setSearchTerm: (term: string) => void;
  showHeatmap: boolean;
  allSetlists: Setlist[];
  onUpdateSetlistSongs: (setlistId: string, song: SetlistSong, action: 'add' | 'remove') => Promise<void>;
  onOpenSortModal: () => void;
  onBulkVibeCheck: () => Promise<void>;
  masterRepertoire?: SetlistSong[];
  activeSetlistId?: string | null;
  isFilterOpen: boolean;
  setIsFilterOpen: (open: boolean) => void;
  onOpenSetReader?: (groupNum: number) => void;
  onOpenSetKaraoke?: (groupNum: number) => void;
  onPlaySet?: (groupNum: number) => void;
  onOpenWizard?: (song: SetlistSong) => void;
  onCompileSetSongs?: (groupNum: number) => void;
  onReshuffleSubset?: (groupNum: number) => void;
  onRenameSet?: (groupNum: number, name: string) => Promise<void>;
  onRefresh?: () => Promise<void>;
  onAddSongs?: () => void;
  /** Unfiltered number of songs in the active setlist. */
  totalSongCount?: number;
}

const SetlistManager: React.FC<SetlistManagerProps> = ({
  songs: rawSongs,
  totalSongCount,
  onRemove,
  onSelect,
  onEdit,
  onUpdateKey,
  onTogglePlayed,
  onUpdateSong,
  onUpdateSetlistSongs,
  onReorder,
  currentSongId,
  sortMode,
  setSortMode,
  activeFilters,
  setActiveFilters,
  searchTerm,
  setSearchTerm,
  showHeatmap,
  allSetlists,
  onOpenSortModal,
  onBulkVibeCheck,
  masterRepertoire = [],
  activeSetlistId,
  isFilterOpen,
  setIsFilterOpen,
  onOpenSetReader,
  onOpenSetKaraoke,
  onPlaySet,
  onCompileSetSongs,
  onReshuffleSubset,
  onRenameSet,
  onRefresh,
  onAddSongs,
  onOpenWizard
}) => {
  const isMobile = useIsMobile();
  const { keyPreference: globalPreference } = useSettings();
  
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [isVibeChecking, setIsVibeChecking] = useState(false);
  const [vibeCheckProgress, setVibeCheckProgress] = useState(0);
  
  // Subset practice & discovery states
  const [reshufflingGroup, setReshufflingGroup] = useState<number | null>(null);
  const [suggesterGroup, setSuggesterGroup] = useState<number | null>(null);
  const [repoQuery, setRepoQuery] = useState('');
  const [repoAdding, setRepoAdding] = useState<string | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<number>>(() => new Set());

  useEffect(() => {
    if (!activeSetlistId) {
      setCollapsedGroups(new Set());
      return;
    }
    try {
      const stored = localStorage.getItem(`gsp_collapsed_sets_${activeSetlistId}`);
      setCollapsedGroups(new Set(stored ? JSON.parse(stored) as number[] : []));
    } catch {
      setCollapsedGroups(new Set());
    }
  }, [activeSetlistId]);

  const toggleGroupCollapsed = (groupNum: number) => {
    setCollapsedGroups((previous) => {
      const next = new Set(previous);
      if (next.has(groupNum)) next.delete(groupNum);
      else next.add(groupNum);
      if (activeSetlistId) localStorage.setItem(`gsp_collapsed_sets_${activeSetlistId}`, JSON.stringify([...next]));
      return next;
    });
  };

  const hasActiveFilters = Object.entries(activeFilters).some(([key, value]) =>
    key === 'readiness' ? value !== 0 : value !== 'all'
  );
  const canReorder = (sortMode === 'manual' || sortMode === 'none') && !searchTerm && !hasActiveFilters && collapsedGroups.size === 0;

  const handleReshuffle = async (groupNum: number) => {
    if (onReshuffleSubset) {
      setReshufflingGroup(groupNum);
      try {
        await onReshuffleSubset(groupNum);
      } finally {
        setReshufflingGroup(null);
      }
    }
  };

  const [isCleaningDuplicates, setIsCleaningDuplicates] = useState(false);
  const handleCleanDuplicates = async () => {
    if (!activeSetlistId) return;
    const name = allSetlists.find(s => s.id === activeSetlistId)?.name || 'Current Setlist';
    setIsCleaningDuplicates(true);
    try {
      const removed = await cleanSetlistDuplicates(activeSetlistId, name);
      if (removed > 0 && onRefresh) await onRefresh();
    } finally {
      setIsCleaningDuplicates(false);
    }
  };

  const normalize = (str: string) => str.toLowerCase().replace(/[^a-z0-9]/g, '').trim();

  const handleAddFromRepo = async (song: SetlistSong, targetGroup: number) => {
    const norm = (str?: string | null) => (str || '').toLowerCase().replace(/[^a-z0-9]/g, '').trim();
    const isDup = rawSongs.some(s =>
      norm(s.name) === norm(song.name) && norm(s.artist) === norm(song.artist)
    );
    if (isDup) {
      showWarning(`"${song.name}" is already in this setlist.`);
      return;
    }
    setRepoAdding(song.id);
    try {
      const songIdToInsert = song.master_id || song.id;
      const { error } = await supabase.from('setlist_songs').insert({
        setlist_id: activeSetlistId,
        song_id: songIdToInsert,
        sort_order: rawSongs.filter(s => s.set_group === targetGroup).length,
        set_group: targetGroup,
      });
      if (error) throw error;
      showSuccess(`"${song.name}" added to ${getSetLabel(targetGroup)}!`);
      setRepoQuery('');
      if (onRefresh) await onRefresh();
    } catch (err) {
      showError(`Failed to add: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setRepoAdding(null);
    }
  };

  const processedSongs = useMemo(() => {
    let songs = [...rawSongs];
    if (searchTerm.trim()) {
      songs = songs.filter(s => matchesSearch([s.name, s.artist], searchTerm));
    }

    if (sortMode === 'ready') {
      songs.sort((a, b) => calculateReadiness(b) - calculateReadiness(a));
    } else if (sortMode === 'work') {
      songs.sort((a, b) => calculateReadiness(a) - calculateReadiness(b));
    } else if (sortMode.startsWith('energy') || sortMode === 'zig-zag' || sortMode === 'wedding-ramp') {
      songs = sortSongsByStrategy(songs, sortMode);
    }

    return songs;
  }, [rawSongs, searchTerm, sortMode]);

  const hasSongsInSetlist = (totalSongCount ?? rawSongs.length) > 0;

  const groupedBySet = useMemo(() => {
    if (sortMode !== 'manual' && sortMode !== 'none') return { 1: processedSongs };
    
    const groups: Record<number, SetlistSong[]> = {};
    processedSongs.forEach(song => {
      const group = song.set_group || 1;
      if (!groups[group]) groups[group] = [];
      groups[group].push(song);
    });
    return groups;
  }, [processedSongs, sortMode]);

  const sortedSetGroups = useMemo(() => {
    return Object.keys(groupedBySet).map(Number).sort((a, b) => {
      if (a === 99) return 1;
      if (b === 99) return -1;
      return a - b;
    });
  }, [groupedBySet]);

  // Sorted views intentionally collapse groups; hiding subset actions prevents
  // "Play Set" from targeting a synthetic group that does not exist.
  const hasMultipleSets = (sortMode === 'manual' || sortMode === 'none') && sortedSetGroups.length > 0;

  const energyFatigueIndices = useMemo(() => {
    if (sortMode !== 'manual' && sortMode !== 'none') return [];
    return analyzeEnergyFatigue(processedSongs);
  }, [processedSongs, sortMode]);

  // Songs whose PREFERRED reader format has no material in the system yet
  // (e.g. prefers UG Chords but no chords saved, prefers Full Score but no PDF).
  // Deliberately ignores generic "no sheet music" — that is not what a UG /
  // chords-based reader needs, and it produced false alarms for songs that are
  // perfectly readable in the format they're set to.
  const chartIssueSongs = useMemo(
    () => processedSongs.filter(s => getChartStatus(s).needsPreferred),
    [processedSongs]
  );

  const chartIssueCounts = useMemo(() => {
    const byFormat: Record<string, number> = {};
    chartIssueSongs.forEach(s => {
      const label = getChartStatus(s).needsPreferredLabel;
      if (label) byFormat[label] = (byFormat[label] || 0) + 1;
    });
    const plural = (label: string, n: number) => (n === 1 || label.endsWith('s') ? label : `${label}s`);
    const breakdown = Object.entries(byFormat)
      .map(([label, n]) => `${n} ${plural(label, n)}`)
      .join(', ');
    return { needsFormat: chartIssueSongs.length, breakdown };
  }, [chartIssueSongs]);

  const rebuildOrderedSongs = (groupNum: number, reorderedGroup: SetlistSong[]) =>
    sortedSetGroups.flatMap((group) => group === groupNum ? reorderedGroup : groupedBySet[group] || []);

  const handleMove = (id: string, direction: 'up' | 'down') => {
    if (!canReorder) return;
    const song = processedSongs.find((item) => item.id === id);
    if (!song) return;
    const groupNum = song.set_group || 1;
    const groupSongs = groupedBySet[groupNum] || [];
    const index = groupSongs.findIndex((item) => item.id === id);
    if (index === -1) return;
    if (direction === 'up' && index === 0) return;
    if (direction === 'down' && index === groupSongs.length - 1) return;
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    const reorderedGroup = reorderById(groupSongs, id, groupSongs[targetIndex].id);
    onReorder(rebuildOrderedSongs(groupNum, reorderedGroup));
    showSuccess("Setlist reordered!");
  };

  const handleMoveToTop = (id: string) => {
    if (!canReorder) return;
    const song = processedSongs.find((item) => item.id === id);
    if (!song) return;
    const groupNum = song.set_group || 1;
    const groupSongs = groupedBySet[groupNum] || [];
    if (groupSongs.length === 0 || groupSongs[0].id === id) return;
    const reorderedGroup = reorderById(groupSongs, id, groupSongs[0].id);
    onReorder(rebuildOrderedSongs(groupNum, reorderedGroup));
    showSuccess("Song moved to top!");
  };

  const handleMoveToBottom = (id: string) => {
    if (!canReorder) return;
    const song = processedSongs.find((item) => item.id === id);
    if (!song) return;
    const groupNum = song.set_group || 1;
    const groupSongs = groupedBySet[groupNum] || [];
    const last = groupSongs[groupSongs.length - 1];
    if (!last || last.id === id) return;
    const reorderedGroup = reorderById(groupSongs, id, last.id);
    onReorder(rebuildOrderedSongs(groupNum, reorderedGroup));
    showSuccess("Song moved to bottom!");
  };

  const handleDragEnd = useCallback((result: DropResult) => {
    const { source, destination } = result;
    if (!destination || !canReorder) return;
    if (source.index === destination.index) return;

    const flatSongs = sortedSetGroups.flatMap((group) => groupedBySet[group] || []);
    const sourceSong = flatSongs[source.index];
    const destinationSong = flatSongs[destination.index];
    if (!sourceSong || !destinationSong) return;

    const sourceGroup = sourceSong.set_group || 1;
    const destinationGroup = destinationSong.set_group || 1;
    if (sourceGroup !== destinationGroup) return;

    const reorderedGroup = reorderById(groupedBySet[sourceGroup] || [], sourceSong.id, destinationSong.id);
    const newSongs = sortedSetGroups.flatMap((group) =>
      group === sourceGroup ? reorderedGroup : groupedBySet[group] || []
    );
    onReorder(newSongs);
  }, [canReorder, groupedBySet, sortedSetGroups, onReorder]);

  const getSetLabel = (group: number) => {
    if (activeSetlistId) {
      const activeSetlist = allSetlists.find(s => s.id === activeSetlistId);
      if (activeSetlist?.set_names?.[group.toString()]) {
        return activeSetlist.set_names[group.toString()];
      }
    }
    if (group === 99) return "Surplus / Backup";
    return `Set ${group}`;
  };

  const getHeatmapClass = (song: SetlistSong) => {
    if (!showHeatmap) return "";
    const readiness = calculateReadiness(song);
    const hasAudio = !!song.audio_url;
    const hasYoutubeLink = !!song.youtubeUrl && song.youtubeUrl.trim() !== "";
    const hasUgLink = !!song.ugUrl && song.ugUrl.trim() !== "";
    const hasUgChordsText = !!song.ug_chords_text && song.ug_chords_text.trim().length > 0;
    const hasSheetLink = !!(song.pdfUrl || song.leadsheetUrl || song.sheet_music_url);
    if (!hasAudio || !hasYoutubeLink || (hasUgLink && !hasUgChordsText) || readiness < 40) return "bg-red-500/10 border-red-500/20";
    if ((hasUgLink && !song.is_ug_link_verified) || (hasSheetLink && !song.is_sheet_verified) || !song.isMetadataConfirmed) return "bg-orange-500/10 border-orange-500/20";
    return "";
  };

  const getEnergyBarClass = (energyLevel: EnergyZone | undefined) => {
    switch (energyLevel) {
      case 'Ambient': return 'bg-blue-400 w-1/4';
      case 'Pulse': return 'bg-emerald-400 w-2/4';
      case 'Groove': return 'bg-amber-400 w-3/4';
      case 'Peak': return 'bg-red-500 w-full';
      default: return 'bg-slate-700 w-1/4';
    }
  };

  const handleVibeCheckAction = async () => {
    const songsToVibeCheck = rawSongs.filter(s => !s.energy_level && s.name && s.artist);
    if (songsToVibeCheck.length === 0) {
      showInfo("All songs already have an Energy Zone.");
      return;
    }

    setIsVibeChecking(true);
    setVibeCheckProgress(0);
    
    let successCount = 0;
    let failCount = 0;

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Not authenticated");

      for (let i = 0; i < songsToVibeCheck.length; i++) {
        const song = songsToVibeCheck[i];
        try {
          if (i > 0) await new Promise(resolve => setTimeout(resolve, 4000));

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
            await syncToMasterRepertoire(user.id, [{
              id: song.master_id || song.id,
              energy_level: data.energy_level,
              genre: data.refined_genre || song.genre
            }]);
            successCount++;
          }
        } catch (err) {
          failCount++;
        }
        setVibeCheckProgress(Math.round(((i + 1) / songsToVibeCheck.length) * 100));
      }

      if (successCount > 0) {
        showSuccess(`Vibe Check Complete: ${successCount} updated, ${failCount} failed.`);
        await onBulkVibeCheck(); 
      } else if (failCount > 0) {
        showError(`Vibe Check failed for ${failCount} songs.`);
      }
    } catch (err: unknown) {
      showError(`Vibe Check Error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsVibeChecking(false);
      setVibeCheckProgress(0);
    }
  };

  const getReadinessBreakdown = (song: SetlistSong) => buildReadinessBreakdown(song);

  const flatSongIndices = useMemo(() => {
    const map = new Map<string, number>();
    let idx = 0;
    for (const gn of sortedSetGroups) {
      for (const s of (groupedBySet[gn] || [])) {
        map.set(s.id, idx++);
      }
    }
    return map;
  }, [sortedSetGroups, groupedBySet]);

  return (
    <div className="space-y-8">
      <SetlistControls 
        sortMode={sortMode}
        setSortMode={setSortMode}
        onOpenSortModal={onOpenSortModal}
        isFilterOpen={isFilterOpen}
        setIsFilterOpen={setIsFilterOpen}
        handleVibeCheck={handleVibeCheckAction}
        isVibeChecking={isVibeChecking}
        vibeCheckProgress={vibeCheckProgress}
        vibeCheckCount={rawSongs.filter(s => !s.energy_level && s.name && s.artist).length}
        searchTerm={searchTerm}
        setSearchTerm={setSearchTerm}
      />

      <ActiveFilterChips
        filters={activeFilters}
        onChange={setActiveFilters}
        searchTerm={searchTerm}
        onClearSearch={() => setSearchTerm('')}
      />

      <AnimatePresence>
        {isFilterOpen && (
          <motion.div
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -16 }}
            transition={{ duration: 0.2 }}
          >
            <SetlistFilters activeFilters={activeFilters} onFilterChange={setActiveFilters} />
          </motion.div>
        )}
      </AnimatePresence>

      {energyFatigueIndices.length > 0 && (
        <div className="p-6 bg-red-600/10 border border-red-500/20 rounded-[2.5rem] flex items-start gap-6 shadow-2xl shadow-red-900/10">
          <div className="bg-red-600 p-3 rounded-2xl shadow-lg shadow-red-900/20">
            <AlertTriangle className="w-6 h-6 text-white" />
          </div>
          <div>
            <p className="text-base font-black uppercase tracking-tight text-red-400">Energy Fatigue Warning</p>
            <p className="text-sm text-slate-400 mt-2 font-medium leading-relaxed max-w-3xl">
              You have {energyFatigueIndices.length} high-energy clusters (3+ 'Peak' songs in a row). Consider adding a 'Pulse' or 'Ambient' track to prevent audience burnout.
            </p>
          </div>
        </div>
      )}

      {chartIssueSongs.length > 0 && (
        <div className="p-6 bg-amber-600/10 border border-amber-500/20 rounded-[2.5rem] flex items-start gap-6 shadow-2xl shadow-amber-900/10">
          <div className="bg-amber-600 p-3 rounded-2xl shadow-lg shadow-amber-900/20 shrink-0">
            <FileWarning className="w-6 h-6 text-white" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-base font-black uppercase tracking-tight text-amber-400">
              {chartIssueSongs.length} {chartIssueSongs.length === 1 ? 'Song Missing Its' : 'Songs Missing Their'} Reader Format
            </p>
            <p className="text-sm text-slate-400 mt-2 font-medium leading-relaxed max-w-3xl">
              <span className="text-amber-400 font-bold">{chartIssueCounts.breakdown}</span> missing. These songs are set to read in that format, but it hasn't been added to the system yet. Tap a song to add it.
            </p>
            <div className="flex flex-wrap gap-2 mt-4">
              {chartIssueSongs.slice(0, 10).map(s => {
                const st = getChartStatus(s);
                return (
                  <button
                    key={s.id}
                    onClick={() => onEdit(s)}
                    title={`Preferred reader is ${st.preferredLabel} — no ${st.needsPreferredLabel} added yet`}
                    className="group inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-black/20 border border-white/10 hover:border-amber-500/40 hover:bg-amber-500/10 transition-all max-w-full"
                  >
                    <span className="text-[10px] font-bold text-slate-200 truncate max-w-[150px]">{s.name}</span>
                    <span className="text-[8px] font-black uppercase tracking-wider text-amber-400 whitespace-nowrap">Needs {st.needsPreferredLabel}</span>
                  </button>
                );
              })}
              {chartIssueSongs.length > 10 && (
                <span className="self-center text-[10px] font-black uppercase tracking-wider text-slate-500 px-1">
                  +{chartIssueSongs.length - 10} more
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {isMobile ? (
        <div className="space-y-6 px-1 pb-8">
          {processedSongs.length === 0 && (
            <EmptyState
              icon={<Library className="h-5 w-5" />}
              title={!hasSongsInSetlist ? 'This setlist is ready for its first song' : 'No songs match this view'}
              description={!hasSongsInSetlist
                ? 'Add a song from your repertoire, or discover something new for this gig.'
                : 'Try a different search or clear the matrix filters to see the full setlist again.'}
              primaryAction={!hasSongsInSetlist && onAddSongs ? (
                <Button onClick={onAddSongs} className="h-11 rounded-xl bg-indigo-600 px-5 text-xs font-bold text-white hover:bg-indigo-500">
                  <Plus className="h-4 w-4" /> Add songs
                </Button>
              ) : undefined}
              secondaryAction={hasSongsInSetlist ? (
                <Button
                  variant="outline"
                  onClick={() => { setSearchTerm(''); setActiveFilters(DEFAULT_FILTERS); }}
                  className="h-11 rounded-xl border-studio-border bg-white/5 px-5 text-xs font-bold text-white hover:bg-white/10"
                >
                  Clear search & filters
                </Button>
              ) : undefined}
            />
          )}
          {sortedSetGroups.map(groupNum => (
            <React.Fragment key={groupNum}>
              {hasMultipleSets && (
                <div className="flex flex-col gap-2 py-3">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => toggleGroupCollapsed(groupNum)}
                      aria-expanded={!collapsedGroups.has(groupNum)}
                      aria-controls={`mobile-set-${groupNum}`}
                      className="studio-focus inline-flex h-11 shrink-0 items-center gap-2 rounded-xl border border-studio-border bg-studio-raised px-2 text-studio-muted hover:text-white"
                      aria-label={`${collapsedGroups.has(groupNum) ? 'Expand' : 'Collapse'} ${getSetLabel(groupNum)}`}
                    >
                      <ChevronDown className={cn("h-4 w-4 transition-transform", collapsedGroups.has(groupNum) && "-rotate-90")} />
                      <span className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] font-black tabular-nums">{groupedBySet[groupNum]?.length || 0}</span>
                    </button>
                    {onRenameSet ? (
                      <InlineSetName value={getSetLabel(groupNum)} onSave={(name) => onRenameSet(groupNum, name)} className="min-w-0 flex-1" />
                    ) : (
                      <Badge className={cn("h-8 px-4 rounded-full font-black uppercase tracking-widest text-[10px]", groupNum === 99 ? "bg-slate-800 text-slate-400" : "bg-indigo-600 text-white")}>
                        {getSetLabel(groupNum)}
                      </Badge>
                    )}
                  </div>
                  {!collapsedGroups.has(groupNum) && groupNum !== 99 && (
                    <div className="flex items-center gap-1.5 overflow-x-auto py-1 no-scrollbar">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => onOpenSetReader?.(groupNum)}
                        className="h-11 px-3 rounded-xl text-[10px] font-bold uppercase tracking-wider text-indigo-400 border-indigo-500/20 bg-indigo-500/5 hover:bg-indigo-500/10 gap-1.5 shrink-0"
                      >
                        <BookOpen className="w-3 h-3" />
                        Reader
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => onOpenSetKaraoke?.(groupNum)}
                        className="h-11 px-3 rounded-xl text-[10px] font-bold uppercase tracking-wider text-emerald-400 border-emerald-500/20 bg-emerald-500/5 hover:bg-emerald-500/10 gap-1.5 shrink-0"
                      >
                        <Tv className="w-3 h-3" />
                        Karaoke
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => onPlaySet?.(groupNum)}
                        className="h-11 px-3 rounded-xl text-[10px] font-bold uppercase tracking-wider text-rose-400 border-rose-500/20 bg-rose-500/5 hover:bg-rose-500/10 gap-1.5 shrink-0"
                        aria-label={`Play ${groupedBySet[groupNum].filter(songAudioUrl).length} of ${groupedBySet[groupNum].length} tracks in ${getSetLabel(groupNum)}`}
                      >
                        <PlayCircle className="w-3 h-3" />
                        Play {groupedBySet[groupNum].filter(songAudioUrl).length}/{groupedBySet[groupNum].length}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => onCompileSetSongs?.(groupNum)}
                        className="h-11 px-3 rounded-xl text-[10px] font-bold uppercase tracking-wider text-amber-400 border-amber-500/20 bg-amber-500/5 hover:bg-amber-500/10 gap-1.5 shrink-0"
                      >
                        <Sliders className="w-3 h-3" />
                        Compile
                      </Button>
                    </div>
                  )}
                </div>
              )}
              {!collapsedGroups.has(groupNum) && (
                <div id={`mobile-set-${groupNum}`}>
              {groupedBySet[groupNum].map((song) => (
                <SetlistMobileCard
                  key={song.id}
                  song={song}
                  isSelected={currentSongId === song.id}
                  readinessScore={calculateReadiness(song)}
                  isFullyReady={calculateReadiness(song) === 100}
                  currentPref={globalPreference}
                  onTogglePlayed={onTogglePlayed}
                  onEdit={onEdit}
                  onSelect={onSelect}
                  onUpdateSong={onUpdateSong}
                  onUpdateKey={onUpdateKey}
                  setDeleteConfirmId={setDeleteConfirmId}
                  getHeatmapClass={getHeatmapClass}
                  getEnergyBarClass={getEnergyBarClass}
                  getSetLabel={getSetLabel}
                  currentGroup={groupNum}
                  onOpenWizard={onOpenWizard}
                />
              ))}
              {groupNum !== 99 && (
                <div className="px-3 pt-2 pb-1">
                  <div className="relative">
                    <div className="flex items-center gap-3 bg-white/5 border border-white/10 rounded-xl px-3 py-2 focus-within:border-indigo-500/30 transition-colors">
                      <Search className="w-3 h-3 text-slate-500 shrink-0" />
                      <input
                        type="text"
                        placeholder={`Add to ${getSetLabel(groupNum)}...`}
                        value={repoQuery}
                        onChange={(e) => setRepoQuery(e.target.value)}
                        className="flex-1 bg-transparent text-[11px] text-white placeholder:text-slate-600 outline-none"
                      />
                      {repoAdding && <Loader2 className="w-3 h-3 animate-spin text-indigo-400" />}
                    </div>
                    {repoQuery.trim().length >= 1 && masterRepertoire && (
                      <div className="absolute z-50 left-0 right-0 mt-1 bg-slate-900 border border-white/10 rounded-xl overflow-hidden shadow-xl max-h-48 overflow-y-auto">
                        {masterRepertoire
                          .filter(s => {
                            const q = normalize(repoQuery);
                            const inSubset = groupedBySet[groupNum]?.some(gs => normalize(gs.name) === normalize(s.name));
                            return !inSubset && (normalize(s.name).includes(q) || normalize(s.artist || '').includes(q));
                          })
                          .slice(0, 6)
                          .map(song => (
                            <button
                              key={song.id}
                              onClick={() => handleAddFromRepo(song, groupNum)}
                              disabled={repoAdding !== null}
                              className="w-full flex min-h-11 items-center gap-3 px-3 py-2 hover:bg-white/5 transition-colors text-left disabled:opacity-50"
                            >
                              <div className="w-6 h-6 rounded-lg bg-white/5 border border-white/10 shrink-0 flex items-center justify-center overflow-hidden">
                                {song.artworkUrl ? (
                                  <img src={song.artworkUrl} alt={song.name} className="w-full h-full object-cover" />
                                ) : (
                                  <Music className="w-3 h-3 text-slate-600" />
                                )}
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="text-[11px] font-bold text-white truncate">{song.name}</p>
                                <p className="text-[9px] text-slate-500 truncate">{song.artist}</p>
                              </div>
                              <Plus className="w-3 h-3 text-slate-500 shrink-0" />
                            </button>
                          ))
                        }
                      </div>
                    )}
                  </div>
                </div>
              )}
              {groupNum !== 99 && (
                <div className="flex items-center gap-2 px-2 pt-1 pb-4">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setSuggesterGroup(groupNum)}
                    className="flex-1 h-11 rounded-xl text-[10px] font-bold uppercase tracking-wider text-indigo-400 border-indigo-500/20 bg-indigo-500/5 hover:bg-indigo-500/10 gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Discover
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={reshufflingGroup === groupNum}
                    onClick={() => handleReshuffle(groupNum)}
                    className="flex-1 h-11 rounded-xl text-[10px] font-bold uppercase tracking-wider text-emerald-400 border-emerald-500/20 bg-emerald-500/5 hover:bg-emerald-500/10 gap-1.5"
                  >
                    {reshufflingGroup === groupNum ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="w-3.5 h-3.5" />
                    )}
                    Reshuffle
                  </Button>
                </div>
              )}
                </div>
              )}
            </React.Fragment>
          ))}
        </div>
      ) : (
        <DragDropContext onDragEnd={handleDragEnd}>
        <Droppable droppableId="setlist-all">
          {(dropProvided) => (
        <div ref={dropProvided.innerRef} {...dropProvided.droppableProps} className="overflow-hidden rounded-2xl border border-studio-border bg-studio-surface shadow-sm">
          <div className="max-h-[70vh] overflow-auto custom-scrollbar">
            <table className="w-full border-collapse min-w-[1160px]" aria-label="Setlist songs">
              <thead className="sticky top-0 z-20 bg-studio-raised/95 backdrop-blur-md">
                <tr className="border-b border-studio-border">
                  <th className="py-3 px-3 text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 w-8 text-center"></th>
                  <th className="py-3 px-3 text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 w-12 text-center">#</th>
                  <th className="py-3 px-3 text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 text-left">Song</th>
                  <th className="py-3 px-3 text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 w-28 text-center">Reader</th>
                  <th className="w-20 px-3 py-3 text-center text-[10px] font-bold uppercase tracking-[0.16em] text-studio-muted">Energy</th>
                  <th className="w-24 px-3 py-3 text-center text-[10px] font-bold uppercase tracking-[0.16em] text-studio-muted">Mastery</th>
                  <th
                    className="w-24 px-3 py-3 text-center text-[10px] font-bold uppercase tracking-[0.16em] text-studio-muted"
                    aria-sort={sortMode === 'ready' ? 'ascending' : sortMode === 'work' ? 'descending' : 'none'}
                  >
                    <button
                      type="button"
                      onClick={() => setSortMode(sortMode === 'ready' ? 'work' : 'ready')}
                      className="inline-flex min-h-11 w-full items-center justify-center gap-1 rounded-lg transition-colors hover:text-indigo-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                    >
                      Readiness
                      {sortMode === 'ready' && <ChevronDown className="h-3 w-3" />}
                      {sortMode === 'work' && <ChevronUp className="h-3 w-3" />}
                    </button>
                  </th>
                  <th className="w-28 px-3 py-3 text-center text-[10px] font-bold uppercase tracking-[0.16em] text-studio-muted">Order</th>
                  <th className="w-32 px-3 py-3 text-center text-[10px] font-bold uppercase tracking-[0.16em] text-studio-muted">Key</th>
                  <th className="w-44 px-3 py-3 text-right text-[10px] font-bold uppercase tracking-[0.16em] text-studio-muted">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {processedSongs.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="p-6 text-center">
                      <EmptyState
                        icon={<Library className="h-5 w-5" />}
                        title={!hasSongsInSetlist ? 'This setlist is ready for its first song' : 'No songs match this view'}
                        description={!hasSongsInSetlist
                          ? 'Add a song from your repertoire, or discover something new for this gig.'
                          : 'Try a different search or clear the matrix filters to see the full setlist again.'}
                        primaryAction={!hasSongsInSetlist && onAddSongs ? (
                          <Button onClick={onAddSongs} className="h-11 rounded-xl bg-indigo-600 px-5 text-xs font-bold text-white hover:bg-indigo-500">
                            <Plus className="h-4 w-4" /> Add songs
                          </Button>
                        ) : undefined}
                        secondaryAction={hasSongsInSetlist ? (
                          <Button
                            variant="outline"
                            onClick={() => { setSearchTerm(''); setActiveFilters(DEFAULT_FILTERS); }}
                            className="h-11 rounded-xl border-studio-border bg-white/5 px-5 text-xs font-bold text-white hover:bg-white/10"
                          >
                            Clear search & filters
                          </Button>
                        ) : undefined}
                      />
                    </td>
                  </tr>
                ) : (
                  sortedSetGroups.map(groupNum => (
                    <React.Fragment key={groupNum}>
                      {hasMultipleSets && (
                        <tr className="sticky top-12 z-10 border-y border-white/10 bg-slate-900/95 backdrop-blur-md">
                          <td colSpan={10} className="py-3 px-6">
                            <div className="flex items-center justify-between gap-4">
                              <div className="flex min-w-0 items-center gap-3">
                                <button
                                  type="button"
                                  onClick={() => toggleGroupCollapsed(groupNum)}
                                  aria-expanded={!collapsedGroups.has(groupNum)}
                                  aria-controls={`desktop-set-${groupNum}`}
                                  className="studio-focus inline-flex h-11 shrink-0 items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-2 text-slate-400 hover:text-white"
                                  aria-label={`${collapsedGroups.has(groupNum) ? 'Expand' : 'Collapse'} ${getSetLabel(groupNum)}`}
                                >
                                  <ChevronDown className={cn("h-4 w-4 transition-transform", collapsedGroups.has(groupNum) && "-rotate-90")} />
                                  <span className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] font-black tabular-nums">{groupedBySet[groupNum]?.length || 0}</span>
                                </button>
                                {onRenameSet ? (
                                  <InlineSetName value={getSetLabel(groupNum)} onSave={(name) => onRenameSet(groupNum, name)} className="min-w-0 max-w-[280px]" />
                                ) : (
                                  <Badge className={cn("h-8 px-4 rounded-full font-black uppercase tracking-widest text-[10px]", groupNum === 99 ? "bg-slate-800 text-slate-400" : "bg-indigo-600 text-white")}>
                                    {getSetLabel(groupNum)}
                                  </Badge>
                                )}

                                {!collapsedGroups.has(groupNum) && groupNum !== 99 && (
                                  <div className="flex items-center gap-2">
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => onOpenSetReader?.(groupNum)}
                                      className="h-11 px-3 rounded-xl text-xs font-bold uppercase tracking-wider text-indigo-400 hover:text-indigo-300 hover:bg-indigo-500/10 gap-1.5 transition-all"
                                    >
                                      <BookOpen className="w-3.5 h-3.5" />
                                      Set Reader
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => onOpenSetKaraoke?.(groupNum)}
                                      className="h-11 px-3 rounded-xl text-xs font-bold uppercase tracking-wider text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/10 gap-1.5 transition-all"
                                    >
                                      <Tv className="w-3.5 h-3.5" />
                                      Set Karaoke
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => onPlaySet?.(groupNum)}
                                      className="h-11 px-3 rounded-xl text-xs font-bold uppercase tracking-wider text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 gap-1.5 transition-all"
                                      aria-label={`Play ${groupedBySet[groupNum].filter(songAudioUrl).length} of ${groupedBySet[groupNum].length} tracks in ${getSetLabel(groupNum)}`}
                                    >
                                      <PlayCircle className="w-3.5 h-3.5" />
                                      Play {groupedBySet[groupNum].filter(songAudioUrl).length}/{groupedBySet[groupNum].length}
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => onCompileSetSongs?.(groupNum)}
                                      className="h-11 px-3 rounded-xl text-xs font-bold uppercase tracking-wider text-amber-400 hover:text-amber-300 hover:bg-amber-500/10 gap-1.5 transition-all"
                                    >
                                      <Sliders className="w-3.5 h-3.5" />
                                      Compile Set
                                    </Button>
                                  </div>
                                )}
                              </div>
                              <div className="h-px flex-1 bg-white/10" />
                            </div>
                          </td>
                        </tr>
                      )}
                      {!collapsedGroups.has(groupNum) && (
                        <>
                      {groupedBySet[groupNum].map((song, idx) => {
                        const songDragIdx = flatSongIndices.get(song.id) ?? 0;
                        return (
                          <Draggable key={song.id} draggableId={song.id} index={songDragIdx} isDragDisabled={!canReorder}>
                          {(dragProvided, dragSnapshot) => (
                            <tr
                              id={idx === 0 ? `desktop-set-${groupNum}` : undefined}
                              ref={dragProvided.innerRef}
                              {...dragProvided.draggableProps}
                              onClick={() => onEdit(song)}
                              className={cn(
                                "transition-colors cursor-pointer",
                                dragSnapshot.isDragging ? "bg-indigo-500/10 z-50" : "",
                                currentSongId === song.id ? 'bg-indigo-500/[0.04]' : 'hover:bg-white/[0.01]',
                                getHeatmapClass(song)
                              )}
                            >
                              <td className="py-2 px-2 w-12 text-center">
                                {canReorder ? (
                                  <button
                                    type="button"
                                    {...dragProvided.dragHandleProps}
                                    className="studio-focus inline-flex h-11 w-11 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-white/5 hover:text-indigo-300 active:cursor-grabbing"
                                    aria-label={`Drag to reorder ${song.name} within ${getSetLabel(groupNum)}`}
                                    title="Drag to reorder within this set"
                                  >
                                    <GripVertical className="h-4 w-4" />
                                  </button>
                                ) : (
                                  <span className="inline-flex h-11 w-11 items-center justify-center text-slate-700" title="Expand all sets and clear filters to reorder">
                                    <GripVertical className="h-4 w-4" />
                                  </span>
                                )}
                              </td>
                              <SetlistRow
                                song={song}
                                isSelected={currentSongId === song.id}
                                readinessScore={calculateReadiness(song)}
                                isFullyReady={calculateReadiness(song) === 100}
                                currentPref={globalPreference}
                                idx={idx}
                                onTogglePlayed={onTogglePlayed}
                                onEdit={onEdit}
                                onSelect={onSelect}
                                onUpdateSong={onUpdateSong}
                                onUpdateKey={onUpdateKey}
                                onRemove={onRemove}
                                allSetlists={allSetlists}
                                onUpdateSetlistSongs={onUpdateSetlistSongs}
                                isReorderingEnabled={canReorder}
                                handleMove={handleMove}
                                handleMoveToTop={handleMoveToTop}
                                handleMoveToBottom={handleMoveToBottom}
                                setDeleteConfirmId={setDeleteConfirmId}
                                getHeatmapClass={() => ''}
                                getEnergyBarClass={getEnergyBarClass}
                                getReadinessBreakdown={getReadinessBreakdown}
                                getSetLabel={getSetLabel}
                                currentGroup={groupNum}
                                isDraggableRow
                                onOpenWizard={onOpenWizard}
                              />
                            </tr>
                          )}
                        </Draggable>
                        );
                      })}
                      {groupNum !== 99 && (
                        <tr className="bg-slate-950/20 border-b border-white/5">
                          <td colSpan={10} className="pt-3 pb-2 px-10">
                            <div className="relative">
                              <div className="flex items-center gap-3 bg-white/5 border border-white/10 rounded-xl px-4 py-2 focus-within:border-indigo-500/30 transition-colors">
                                <Search className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                <input
                                  type="text"
                                  placeholder={`Add to ${getSetLabel(groupNum)} — type to search repertoire...`}
                                  value={repoQuery}
                                  onChange={(e) => setRepoQuery(e.target.value)}
                                  className="flex-1 bg-transparent text-xs text-white placeholder:text-slate-600 outline-none"
                                />
                                {repoAdding && <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-400" />}
                              </div>
                              {repoQuery.trim().length >= 1 && masterRepertoire && (
                                <div className="absolute z-50 left-0 right-0 mt-1 bg-slate-900 border border-white/10 rounded-xl overflow-hidden shadow-xl max-h-60 overflow-y-auto">
                                  {masterRepertoire
                                    .filter(s => {
                                      const q = normalize(repoQuery);
                                      const inSetlist = rawSongs.some(gs => normalize(gs.name) === normalize(s.name) && normalize(gs.artist || '') === normalize(s.artist || ''));
                                      return !inSetlist && (normalize(s.name).includes(q) || normalize(s.artist || '').includes(q));
                                    })
                                    .slice(0, 6)
                                    .map(song => (
                                      <button
                                        key={song.id}
                                        onClick={() => handleAddFromRepo(song, groupNum)}
                                        disabled={repoAdding !== null}
                                        className="w-full flex min-h-11 items-center gap-3 px-4 py-2 hover:bg-white/5 transition-colors text-left disabled:opacity-50"
                                      >
                                        <div className="w-7 h-7 rounded-lg bg-white/5 border border-white/10 shrink-0 flex items-center justify-center overflow-hidden">
                                          {song.artworkUrl ? (
                                            <img src={song.artworkUrl} alt={song.name} className="w-full h-full object-cover" />
                                          ) : (
                                            <Music className="w-3.5 h-3.5 text-slate-600" />
                                          )}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                          <p className="text-xs font-bold text-white truncate">{song.name}</p>
                                          <p className="text-[10px] text-slate-500 truncate">{song.artist}</p>
                                        </div>
                                        <Plus className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                      </button>
                                    ))
                                  }
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                      {groupNum !== 99 && (
                        <tr className="bg-slate-950/20 border-b border-white/5">
                          <td colSpan={10} className="py-3 px-10">
                            <div className="flex items-center gap-3">
                                <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setSuggesterGroup(groupNum)}
                                className="h-11 px-4 rounded-xl text-xs font-bold uppercase tracking-wider text-indigo-400 border-indigo-500/20 bg-indigo-500/5 hover:bg-indigo-500/10 gap-2 transition-all"
                              >
                                <Sparkles className="w-4 h-4" />
                                Discover for {getSetLabel(groupNum)}
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={reshufflingGroup === groupNum}
                                onClick={() => handleReshuffle(groupNum)}
                                className="h-11 px-4 rounded-xl text-xs font-bold uppercase tracking-wider text-emerald-400 border-emerald-500/20 bg-emerald-500/5 hover:bg-emerald-500/10 gap-2 transition-all"
                              >
                                {reshufflingGroup === groupNum ? (
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                ) : (
                                  <RotateCcw className="w-4 h-4" />
                                )}
                                Reshuffle Flow
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={isCleaningDuplicates}
                                onClick={handleCleanDuplicates}
                                className="h-11 px-4 rounded-xl text-xs font-bold uppercase tracking-wider text-amber-400 border-amber-500/20 bg-amber-500/5 hover:bg-amber-500/10 gap-2 transition-all"
                              >
                                {isCleaningDuplicates ? (
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                ) : (
                                  <ShieldAlert className="w-4 h-4" />
                                )}
                                Fix Duplicates
                              </Button>
                            </div>
                          </td>
                        </tr>
                      )}
                        </>
                      )}
                    </React.Fragment>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
          )}
        </Droppable>
        </DragDropContext>
      )}

      {activeSetlistId && masterRepertoire.length > 0 && (
        <div className="mt-12">
          <SongRecommender currentSongs={rawSongs} repertoire={masterRepertoire} onAddSong={(song) => onUpdateSetlistSongs(activeSetlistId, song, 'add')} />
        </div>
      )}

      <AlertDialog open={!!deleteConfirmId} onOpenChange={(open) => !open && setDeleteConfirmId(null)}>
        <AlertDialogContent className="bg-slate-950 border-white/10 text-white rounded-[2.5rem] p-10 shadow-2xl">
          <AlertDialogHeader>
            <div className="bg-red-600/10 w-20 h-20 rounded-[2rem] flex items-center justify-center text-red-500 mb-8 shadow-lg shadow-red-900/10">
              <AlertTriangle className="w-10 h-10" />
            </div>
            <AlertDialogTitle className="text-3xl font-black uppercase tracking-tight">Remove Track?</AlertDialogTitle>
            <AlertDialogDescription className="text-slate-400 font-medium text-lg leading-relaxed">
              This will remove the song from your active setlist. The master record will remain in your library.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-12 gap-4">
            <AlertDialogCancel className="rounded-2xl border-white/5 bg-slate-900 hover:bg-slate-800 text-white font-black uppercase text-xs tracking-widest h-16 px-10">Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (deleteConfirmId) { onRemove(deleteConfirmId); setDeleteConfirmId(null); showSuccess("Track Removed"); } }} className="rounded-2xl bg-red-600 hover:bg-red-500 text-white font-black uppercase text-xs tracking-widest h-16 px-10 shadow-xl shadow-red-600/20">Confirm Removal</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <SubsetSongSuggesterModal
        isOpen={suggesterGroup !== null}
        onClose={() => setSuggesterGroup(null)}
        subsetName={suggesterGroup !== null ? getSetLabel(suggesterGroup) : ""}
        subsetSongs={suggesterGroup !== null ? groupedBySet[suggesterGroup] || [] : []}
        allSetlistSongs={rawSongs}
        repertoire={masterRepertoire}
        setlistId={activeSetlistId || ""}
        setGroup={suggesterGroup || 1}
        onSongAdded={async () => {
          if (onRefresh) await onRefresh();
        }}
      />
    </div>
  );
};

export default SetlistManager;