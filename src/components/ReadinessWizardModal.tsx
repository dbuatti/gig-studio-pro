"use client";

import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import * as Tone from 'tone';
import { useDropzone } from 'react-dropzone';
import { motion, AnimatePresence } from 'framer-motion';
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  Check, ArrowRight, Target, ShieldCheck,
  FileText, Music, Mic2, Music2, X, Upload, Loader2, FileType, Search, Play, Pause, Download, Clock, Lock, Unlock, ChevronDown, ListChecks, Eye, ExternalLink
} from 'lucide-react';
import { cn } from "@/lib/utils";
import ReaderPreview from './ReaderPreview';
import MasteryRating from './MasteryRating';
import { SetlistSong } from './SetlistManager';
import { useAuth } from '@/components/auth-context';
import { supabase } from '@/integrations/supabase/client';
import { r2Storage } from '@/utils/r2Storage';
import { showError, showSuccess, showInfo } from '@/utils/toast';
import { Document, Page, pdfjs } from 'react-pdf';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';

pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.js';
import { ALL_KEYS_SHARP, ALL_KEYS_FLAT, calculateSemitones, formatKey } from '@/utils/keyUtils';
import { transposeChords } from '@/utils/chordUtils';
import { cleanLyrics } from '@/utils/lyricsCleaner';
import { cleanYoutubeUrl, searchYoutubeVideos, type YoutubeVideo } from '@/utils/youtubeUtils';

type StudioTab = 'config' | 'audio' | 'details' | 'visual' | 'lyrics' | 'charts' | 'library';

interface SubTaskDef {
  id: string;
  label: string;
  isDone: (f: Partial<SetlistSong>) => boolean;
}

interface StepConfig {
  id: string;
  tab: StudioTab;
  icon: React.ReactNode;
  title: string;
  instructions: string;
  subtasks: SubTaskDef[];
}

const NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const OCTAVES = [0, 1, 2, 3, 4, 5, 6, 7, 8];
const READER_OPTIONS = [
  { value: 'ug', label: 'UG Chords' },
  { value: 'ls', label: 'Lead Sheet' },
  { value: 'fn', label: 'Full Score' },
  { value: 'unsure', label: 'Unsure' },
];

const STEPS: StepConfig[] = [
  {
    id: 'reader_ready', tab: 'details',
    icon: <FileText className="w-5 h-5" />,
    title: 'Get Sheet Music',
    instructions: 'Drop a PDF here or paste a URL. Then choose how you want to read it on stage.',
    subtasks: [
      { id: 'reader_ready.1', label: 'Upload sheet music / PDF', isDone: f => !!(f.pdfUrl || f.leadsheetUrl) },
      { id: 'reader_ready.2', label: 'Set preferred reader format', isDone: f => !!f.preferred_reader },
    ],
  },
  {
    id: 'key_and_range_confirmed', tab: 'config',
    icon: <Music className="w-5 h-5" />,
    title: 'Key & Range',
    instructions: 'Set the original key, enter your highest note, then pick and confirm your stage key.',
    subtasks: [
      { id: 'key.1', label: 'Set original key', isDone: f => !!f.originalKey && f.originalKey !== 'TBC' },
      { id: 'key.2', label: 'Set stage key', isDone: f => !!f.targetKey },
      { id: 'key.3', label: 'Enter highest note', isDone: f => !!f.highest_note_original && /^[A-G][#b]?[0-8]$/.test(f.highest_note_original) },
      { id: 'key.4', label: 'Confirm stage key', isDone: f => !!f.isKeyConfirmed },
    ],
  },
  {
    id: 'every_section_checked', tab: 'lyrics',
    icon: <Mic2 className="w-5 h-5" />,
    title: 'Review Lyrics',
    instructions: 'Paste the full lyrics so you can scroll through every verse and bridge.',
    subtasks: [
      { id: 'lyrics.1', label: 'Add full lyrics', isDone: f => !!(f.lyrics && f.lyrics.length > 20) },
    ],
  },
  {
    id: 'structure_marked', tab: 'charts',
    icon: <Music2 className="w-5 h-5" />,
    title: 'Mark Structure',
    instructions: 'Paste chord chart and add section labels so you know where you are at a glance.',
    subtasks: [
      { id: 'structure.1', label: 'Add chords or upload chart', isDone: f => !!(f.ug_chords_text && f.ug_chords_text.length > 10) },
    ],
  },
  {
    id: 'final_checks', tab: 'details',
    icon: <Check className="w-5 h-5" />,
    title: 'Final Checks',
    instructions: 'Add performance notes, set how confident you feel, and mark the song ready. This is the last step to reach 100%.',
    subtasks: [
      { id: 'final.notes', label: 'Add performance notes', isDone: f => !!(f.notes && f.notes.length > 5) },
      { id: 'final.confidence', label: 'Rate confidence +5 (full credit)', isDone: f => (f.comfort_level || 0) >= 5 },
      { id: 'final.ready', label: 'Mark ready to sing live', isDone: f => f.is_ready_to_sing === true },
    ],
  },
];

const TAB_LABELS: Record<StudioTab, string> = {
  config: 'Config', audio: 'Audio', details: 'Details',
  visual: 'Visual', lyrics: 'Lyrics', charts: 'Charts', library: 'Library',
};

interface ReadinessWizardModalProps {
  isOpen: boolean;
  onClose: () => void;
  formData: Partial<SetlistSong>;
  handleAutoSave: (updates: Partial<SetlistSong>) => void;
  onSwitchTab: (tab: string) => void;
  defaultToSummary?: boolean;
  allSetlists?: { id: string; name: string; songs: SetlistSong[]; set_names?: Record<string, string> }[];
  gigId?: string | 'library';
}

const ReadinessWizardModal: React.FC<ReadinessWizardModalProps> = ({
  isOpen,
  onClose,
  formData: formDataProp,
  handleAutoSave,
  onSwitchTab,
  defaultToSummary,
  allSetlists = [],
  gigId,
}) => {
  const { user } = useAuth();
  // Keep an optimistic local copy so edits (ratings, toggles, text) respond
  // instantly even while the background save is still in flight.
  const [formData, setFormData] = useState<Partial<SetlistSong>>(formDataProp);
  useEffect(() => { setFormData(formDataProp); }, [formDataProp]);
  const updateForm = useCallback((updates: Partial<SetlistSong>) => {
    setFormData(prev => ({ ...prev, ...updates }));
    handleAutoSave(updates);
  }, [handleAutoSave]);
  const checked = useMemo(() => formData.readiness_checklist || [], [formData.readiness_checklist]);
  const [justCompletedId, setJustCompletedId] = useState<string | null>(null);
  const [showCelebration, setShowCelebration] = useState(false);
  const [showSummary, setShowSummary] = useState(defaultToSummary ?? false);
  const [activeView, setActiveView] = useState<'summary' | 'lyrics' | 'chords' | 'pdf'>('summary');
  const [isReaderPreview, setIsReaderPreview] = useState(false);
  const [chordsLocked, setChordsLocked] = useState(true);
  const [navigateToStepId, setNavigateToStepId] = useState<string | null>(null);
  const [manuallyUndone, setManuallyUndone] = useState<Set<string>>(new Set());
  const undoSkipNextRef = useRef(false);
  const [pdfUploading, setPdfUploading] = useState<'score' | 'leadsheet' | null>(null);
  const [pdfPreviewScale, setPdfPreviewScale] = useState<number | null>(null);
  const [pdfPreviewDocument, setPdfPreviewDocument] = useState<PDFDocumentProxy | null>(null);
  const [pdfPreviewPage, setPdfPreviewPage] = useState(1);
  const [pdfPreviewNumPages, setPdfPreviewNumPages] = useState<number | null>(null);
  const [previewPdfType, setPreviewPdfType] = useState<'score' | 'leadsheet'>('score');
  const pdfPreviewRef = useRef<HTMLDivElement>(null);
  const [chordsText, setChordsText] = useState(formData.ug_chords_text || '');
  const chordsSaveTimerRef = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => { setChordsText(formData.ug_chords_text || ''); }, [formData.ug_chords_text]);
  // Always return to the wizard view when the modal is closed.
  useEffect(() => { if (!isOpen) setIsReaderPreview(false); }, [isOpen]);
  useEffect(() => { setPdfPreviewPage(1); setPdfPreviewNumPages(null); setPdfPreviewDocument(null); setPdfPreviewScale(null); }, [previewPdfType]);
  const handleChordsChange = useCallback((value: string) => {
    setChordsText(value);
    clearTimeout(chordsSaveTimerRef.current);
    chordsSaveTimerRef.current = setTimeout(() => updateForm({ ug_chords_text: value }), 400);
  }, [updateForm]);

  // Clear manual undo flags when user makes real data changes (so auto-complete can re-fire)
  const prevFormDataRef = useRef(formData);
  useEffect(() => {
    if (prevFormDataRef.current !== formData && manuallyUndone.size > 0) {
      if (undoSkipNextRef.current) {
        undoSkipNextRef.current = false;
      } else {
        setManuallyUndone(new Set());
      }
    }
    prevFormDataRef.current = formData;
  }, [formData, manuallyUndone.size]);

  const uncheckedStep = navigateToStepId
    ? STEPS.find(s => s.id === navigateToStepId) || STEPS.find(s => !checked.includes(s.id)) || null
    : STEPS.find(s => !checked.includes(s.id)) || null;
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [displayTime, setDisplayTime] = useState(0);
  const grainPlayerRef = useRef<Tone.GrainPlayer | null>(null);
  const toneStartedRef = useRef(false);
  const isToneBusyRef = useRef(false);
  const currentPitchRef = useRef(0);
  const rafRef = useRef<number>(0);
  const playStartRef = useRef(0);
  const elapsedBeforePauseRef = useRef(0);
  const isDraggingRef = useRef(false);
  const loadedAudioUrlRef = useRef('');
  const [isSearchingYt, setIsSearchingYt] = useState(false);
  const [ytResults, setYtResults] = useState<YoutubeVideo[]>([]);
  const [showYtResults, setShowYtResults] = useState(false);
  const [isQueuingExtraction, setIsQueuingExtraction] = useState(false);
  const [extractionPollStatus, setExtractionPollStatus] = useState<string | null>(null);
  const ytSearchInitiated = useRef(false);
  const extractionPollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // ── Set Assignment Dropdown ──
  const [isSetDropdownOpen, setIsSetDropdownOpen] = useState(false);
  const [isAddingToSet, setIsAddingToSet] = useState(false);
  const [localSetAdditions, setLocalSetAdditions] = useState<Set<string>>(new Set());
  const setDropdownRef = useRef<HTMLDivElement>(null);

  const getSetLabel = (setlist: { set_names?: Record<string, string> }, group: number) => {
    if (setlist.set_names?.[group.toString()]) return setlist.set_names[group.toString()];
    if (group === 99) return 'Surplus / Backup';
    return `Set ${group}`;
  };

  const getSetGroupsForSetlist = (setlist: { songs: SetlistSong[] }) => {
    const groups = new Set<number>();
    setlist.songs.forEach(s => groups.add(s.set_group || 1));
    return Array.from(groups).sort((a, b) => {
      if (a === 99) return 1;
      if (b === 99) return -1;
      return a - b;
    });
  };

  const isSongInSet = (setlistId: string, setGroup: number) => {
    const key = `${setlistId}:${setGroup}`;
    if (localSetAdditions.has(key)) return true;
    return allSetlists.some(sl =>
      sl.id === setlistId && sl.songs.some(s =>
        (s.master_id || s.id) === (formData.master_id || formData.id) && (s.set_group || 1) === setGroup
      )
    );
  };

  const handleAddToSet = async (setlistId: string, setGroup: number) => {
    if (!user?.id) return;
    const songId = formData.master_id || formData.id;
    if (!songId) return;

    const alreadyIn = isSongInSet(setlistId, setGroup);

    setIsAddingToSet(true);
    try {
      if (alreadyIn) {
        const targetSetlist = allSetlists.find(sl => sl.id === setlistId);
        const junction = targetSetlist?.songs.find(s =>
          (s.master_id || s.id) === songId && (s.set_group || 1) === setGroup
        );
        if (junction?.id) {
          await supabase.from('setlist_songs').delete().eq('id', junction.id);
        }
        setLocalSetAdditions(prev => {
          const next = new Set(prev);
          next.delete(`${setlistId}:${setGroup}`);
          return next;
        });
        showSuccess(`Removed from ${getSetLabel(targetSetlist || { set_names: {} }, setGroup)}!`);
      } else {
        const targetSetlist = allSetlists.find(sl => sl.id === setlistId);
        const songCount = targetSetlist?.songs.filter(s => (s.set_group || 1) === setGroup).length || 0;

        const { error } = await supabase.from('setlist_songs').insert({
          setlist_id: setlistId,
          song_id: songId,
          sort_order: songCount,
          set_group: setGroup,
        });
        if (error) throw error;
        setLocalSetAdditions(prev => new Set([...prev, `${setlistId}:${setGroup}`]));
        showSuccess(`Added to ${getSetLabel(targetSetlist || { set_names: {} }, setGroup)}!`);
      }
    } catch (err) {
      showError(`Failed to update set: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsAddingToSet(false);
    }
  };

  const hasYoutube = !!(formData.youtubeUrl || formData.ugUrl);
  const ytFailed = hasYoutube && formData.extraction_status === 'failed';
  const hasAudio = formData.extraction_status === 'completed' && !!formData.audio_url;
  const audioUrl = formData.audio_url || formData.previewUrl || '';

  const togglePlay = useCallback(async () => {
    if (!audioUrl || isToneBusyRef.current) return;
    isToneBusyRef.current = true;
    try {
      if (!toneStartedRef.current) {
        await Tone.start();
        toneStartedRef.current = true;
      }
      const targetPitch = formData.pitch || 0;

      // If audio source changed, dispose old player and load fresh
      if (grainPlayerRef.current && loadedAudioUrlRef.current !== audioUrl) {
        grainPlayerRef.current.stop();
        grainPlayerRef.current.dispose();
        grainPlayerRef.current = null;
        loadedAudioUrlRef.current = audioUrl;
        elapsedBeforePauseRef.current = 0;
      }

      if (grainPlayerRef.current) {
        if (grainPlayerRef.current.state === 'started') {
          grainPlayerRef.current.stop();
          elapsedBeforePauseRef.current += (performance.now() - playStartRef.current) / 1000;
          setIsPlaying(false);
          cancelAnimationFrame(rafRef.current);
        } else {
          grainPlayerRef.current.stop();
          grainPlayerRef.current.detune = targetPitch * 100;
          grainPlayerRef.current.start(0, elapsedBeforePauseRef.current);
          playStartRef.current = performance.now();
          setIsPlaying(true);
        }
      } else {
        const resp = await fetch(audioUrl);
        const buffer = await resp.arrayBuffer();
        const audioBuffer = await Tone.getContext().decodeAudioData(buffer);
        setDuration(audioBuffer.duration);
        const player = new Tone.GrainPlayer(audioBuffer).toDestination();
        player.grainSize = 0.18;
        player.overlap = 0.1;
        player.detune = targetPitch * 100;
        player.onstop = () => { setIsPlaying(false); cancelAnimationFrame(rafRef.current); elapsedBeforePauseRef.current = 0; };
        grainPlayerRef.current = player;
        loadedAudioUrlRef.current = audioUrl;
        player.start(0, 0);
        playStartRef.current = performance.now();
        elapsedBeforePauseRef.current = 0;
        setCurrentTime(0);
        setIsPlaying(true);
      }
      currentPitchRef.current = targetPitch;
    } finally {
      isToneBusyRef.current = false;
    }
  }, [audioUrl, formData.pitch]);

  useEffect(() => {
    if (!isPlaying) return;
    const tick = () => {
      const elapsed = (performance.now() - playStartRef.current) / 1000 + elapsedBeforePauseRef.current;
      const t = Math.min(elapsed, duration || Infinity);
      setCurrentTime(t);
      if (!isDraggingRef.current) setDisplayTime(t);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [isPlaying, duration]);

  const seekTo = useCallback((time: number) => {
    if (grainPlayerRef.current) {
      const wasPlaying = grainPlayerRef.current.state === 'started';
      grainPlayerRef.current.stop();
      grainPlayerRef.current.start(0, time);
      elapsedBeforePauseRef.current = time;
      playStartRef.current = performance.now();
      setCurrentTime(time);
      if (!wasPlaying) setIsPlaying(true);
    }
  }, []);

  const formatTime = (t: number) => {
    const m = Math.floor(t / 60);
    const s = Math.floor(t % 60);
    return m + ':' + (s < 10 ? '0' : '') + s;
  };

  const setAudioPitch = useCallback((semitones: number) => {
    currentPitchRef.current = semitones;
    if (grainPlayerRef.current) {
      grainPlayerRef.current.detune = semitones * 100;
    }
  }, []);

  const performYtSearch = useCallback(async () => {
    if (!formData.name) return;
    const searchTerm = `${formData.artist || ''} ${formData.name} official music video`;
    setIsSearchingYt(true);
    setShowYtResults(true);
    ytSearchInitiated.current = true;
    try {
      setYtResults(await searchYoutubeVideos(searchTerm));
    } finally {
      setIsSearchingYt(false);
    }
  }, [formData.name, formData.artist]);

  const handleQueueExtraction = useCallback(async (overrideUrl?: string) => {
    const songId = formData.master_id || formData.id;
    const rawUrl = overrideUrl || formData.youtubeUrl || '';
    if (typeof rawUrl !== 'string') {
      showError('Invalid YouTube URL.');
      return;
    }
    const targetUrl = cleanYoutubeUrl(rawUrl);
    if (!targetUrl || !user?.id || !songId) {
      showError('Link a YouTube URL first.');
      return;
    }
    if (!overrideUrl) updateForm({ youtubeUrl: targetUrl });
    setIsQueuingExtraction(true);
    try {
      const { error } = await supabase
        .from('repertoire')
        .update({
          youtube_url: targetUrl,
          extraction_status: 'queued',
          last_sync_log: 'Queued for background audio extraction.',
          audio_url: hasAudio ? null : undefined,
        })
        .eq('id', songId);
      if (error) throw error;
      showSuccess('Audio extraction queued. It will process in the background.');
      showInfo('You can stay here — the audio will update automatically.');
    } catch (err: unknown) {
      showError(`Failed to queue extraction: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsQueuingExtraction(false);
    }
  }, [formData.youtubeUrl, formData.master_id, formData.id, user?.id, hasAudio, updateForm]);

  // Poll extraction status from DB when recently queued
  const songDbId = formData.master_id || formData.id;
  useEffect(() => {
    if (!user?.id || !songDbId || formData.extraction_status !== 'queued') {
      if (extractionPollRef.current) {
        clearInterval(extractionPollRef.current);
        extractionPollRef.current = null;
      }
      setExtractionPollStatus(null);
      return;
    }
    setExtractionPollStatus('queued');
    extractionPollRef.current = setInterval(async () => {
      try {
        const { data } = await supabase
          .from('repertoire')
          .select('extraction_status, audio_url')
          .eq('id', songDbId)
          .single();
        if (data) {
          setExtractionPollStatus(data.extraction_status);
          if (data.extraction_status === 'completed' || data.extraction_status === 'failed') {
            if (extractionPollRef.current) {
              clearInterval(extractionPollRef.current);
              extractionPollRef.current = null;
            }
          }
        }
      } catch { /* keep polling */ }
    }, 3000);
    return () => {
      if (extractionPollRef.current) {
        clearInterval(extractionPollRef.current);
        extractionPollRef.current = null;
      }
    };
  }, [user?.id, songDbId, formData.extraction_status]);

  useEffect(() => {
    return () => {
      if (grainPlayerRef.current) {
        grainPlayerRef.current.stop();
        grainPlayerRef.current.dispose();
        grainPlayerRef.current = null;
      }
    };
  }, []);

  // Close set dropdown on outside click
  useEffect(() => {
    if (!isSetDropdownOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (setDropdownRef.current && !setDropdownRef.current.contains(e.target as Node)) {
        setIsSetDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isSetDropdownOpen]);

  const currentStepIndex = uncheckedStep ? STEPS.indexOf(uncheckedStep) : Math.max(0, STEPS.length - 1);
  const currentStep = uncheckedStep || null;
  const completedCount = checked.filter(id => STEPS.some(s => s.id === id)).length;
  const totalCount = STEPS.length;
  const allDone = completedCount === totalCount;

  const totalSubtasks = useMemo(() => STEPS.reduce((acc, s) => acc + s.subtasks.length, 0), []);
  const doneSubtasks = useMemo(() =>
    STEPS.reduce((acc, step) => acc + step.subtasks.filter(s => !manuallyUndone.has(s.id) && s.isDone(formData)).length, 0),
  [formData, manuallyUndone]);

  // Full readiness score matching repertoireSync validators
  const readinessScore = useMemo(() => {
    const checks: [string, boolean][] = [
      ['PDF', !!(formData.pdfUrl || formData.leadsheetUrl)],
      ['Reader', !!formData.preferred_reader && formData.preferred_reader !== 'unsure'],
      ['Orig key', !!formData.originalKey && formData.originalKey !== 'TBC'],
      ['Stage key', !!formData.targetKey],
      ['Highest note', !!formData.highest_note_original && /^[A-G][#b]?[0-8]$/.test(formData.highest_note_original)],
      ['Key confirmed', !!formData.isKeyConfirmed],
      ['Lyrics', !!(formData.lyrics && formData.lyrics.length > 20)],
      ['Chords', !!(formData.ug_chords_text && formData.ug_chords_text.length > 10)],
      ['Notes', !!(formData.notes && formData.notes.length > 5)],
      ['Confidence', (formData.comfort_level || 0) > 0], // positive = done
      ['Ready', formData.is_ready_to_sing === true],
    ];
    const weight = 100 / checks.length;
    let earned = 0;
    checks.forEach(([, pass], i) => {
      if (i === 9) earned += weight * Math.max(-1, Math.min(1, (formData.comfort_level || 0) / 5));
      else if (pass) earned += weight;
    });
    return Math.round(Math.min(100, earned));
  }, [formData]);

  const progress = readinessScore;
  const subtaskPct = totalSubtasks > 0 ? Math.round(100 / totalSubtasks) : 0;

  const subtaskStates = useMemo(() => {
    if (!currentStep) return [];
    return currentStep.subtasks.map(s => ({
      ...s,
      done: manuallyUndone.has(s.id) ? false : s.isDone(formData),
    }));
  }, [formData, currentStep, manuallyUndone]);

  const allSubtasksDone = subtaskStates.length > 0 && subtaskStates.every(s => s.done);

  // Auto-show summary when song is over 75% ready. Mount-only on purpose:
  // depending on progress/allDone would reopen the summary over a user who
  // deliberately closed it.
  useEffect(() => {
    if (progress >= 75 && !allDone) setShowSummary(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-complete steps when all sub-tasks are data-complete
  useEffect(() => {
    if (allSubtasksDone && currentStep && !checked.includes(currentStep.id)) {
      const updated = [...checked, currentStep.id];
      updateForm({ readiness_checklist: updated });
    }
  }, [allSubtasksDone, currentStep, checked, updateForm]);

  // Parse highest note — local state so partial selections don't reset the dropdowns
  const noteMatch = (formData.highest_note_original || '').match(/^([A-G][#b]?)([0-8])$/);
  const [pendingNote, setPendingNote] = useState(noteMatch?.[1] || '');
  const [pendingOctave, setPendingOctave] = useState(noteMatch?.[2] || '');
  useEffect(() => {
    const m = (formData.highest_note_original || '').match(/^([A-G][#b]?)([0-8])$/);
    setPendingNote(m?.[1] || '');
    setPendingOctave(m?.[2] || '');
  }, [formData.highest_note_original]);

  const calculatePdfPreviewScale = useCallback(async (pdf: PDFDocumentProxy, container: HTMLDivElement, pageNumber: number) => {
    if (!container || !pdf) return;
    try {
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      const scaleX = (container.clientWidth * 0.98) / viewport.width;
      const scaleY = (container.clientHeight * 0.98) / viewport.height;
      setPdfPreviewScale(Math.min(scaleX, scaleY));
    } catch (error) {
      console.error("[ReadinessWizard] PDF scale error:", error);
    }
  }, []);

  useEffect(() => {
    const container = pdfPreviewRef.current;
    if (!container || !pdfPreviewDocument) return;
    calculatePdfPreviewScale(pdfPreviewDocument, container, pdfPreviewPage);
    const resizeObserver = new ResizeObserver(() => calculatePdfPreviewScale(pdfPreviewDocument, container, pdfPreviewPage));
    resizeObserver.observe(container);
    return () => resizeObserver.unobserve(container);
  }, [pdfPreviewDocument, pdfPreviewPage, calculatePdfPreviewScale]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (activeView !== 'pdf' || isReaderPreview) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); setPdfPreviewPage((p) => (pdfPreviewNumPages && p < pdfPreviewNumPages ? p + 1 : p)); }
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); setPdfPreviewPage((p) => (p > 1 ? p - 1 : p)); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [activeView, isReaderPreview, pdfPreviewNumPages]);

  // PDF upload — one handler per document type so a song can hold both a full score and a lead sheet.
  const uploadPdf = useCallback(async (acceptedFiles: File[], type: 'score' | 'leadsheet') => {
    if (!user || acceptedFiles.length === 0) return;
    const file = acceptedFiles[0];
    if (file.type !== 'application/pdf') { showError('Only PDF files are supported.'); return; }

    setPdfUploading(type);
    try {
      const sanitize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '_').replace(/_+/g, '_').trim();
      const artist = sanitize(formData.artist || 'artist');
      const title = sanitize(formData.name || 'track');
      const songId = formData.master_id || formData.id || 'unsaved';
      const fileName = `${artist}_${title}_${type}.pdf`;
      const folder = `${user.id}/${songId}_${artist}_${title}`;
      const url = await r2Storage.upload(`${folder}/${fileName}`, file);
      updateForm(type === 'score' ? { pdfUrl: url } : { leadsheetUrl: url });
      showSuccess(type === 'score' ? 'Full score uploaded.' : 'Lead sheet uploaded.');
    } catch (err) {
      showError('PDF upload failed.');
    } finally {
      setPdfUploading(null);
    }
  }, [user, formData, updateForm]);

  const scoreDropzone = useDropzone({
    onDrop: (files) => { void uploadPdf(files, 'score'); },
    accept: { 'application/pdf': ['.pdf'] },
    multiple: false,
    disabled: pdfUploading !== null,
  });

  const leadDropzone = useDropzone({
    onDrop: (files) => { void uploadPdf(files, 'leadsheet'); },
    accept: { 'application/pdf': ['.pdf'] },
    multiple: false,
    disabled: pdfUploading !== null,
  });

  const handleGoToTab = () => {
    if (!currentStep) return;
    onClose();
    setTimeout(() => onSwitchTab(currentStep.tab), 100);
  };

  const handleComplete = () => {
    if (!currentStep) return;
    const updated = checked.includes(currentStep.id) ? [...checked] : [...checked, currentStep.id];
    updateForm({ readiness_checklist: updated });
    setJustCompletedId(currentStep.id);
    setNavigateToStepId(null);
    setTimeout(() => setJustCompletedId(null), 700);
    const nextUnchecked = STEPS.find(s => !updated.includes(s.id));
    if (!nextUnchecked) setTimeout(() => setShowCelebration(true), 400);
  };

  const handleClose = () => { onClose(); setShowCelebration(false); };

  const renderStepSummary = () => {
    if (!allSubtasksDone || !currentStep) return null;
    const summaries: Record<string, { label: string; value: string }[]> = {
      reader_ready: [
        { label: 'Full Score', value: formData.pdfUrl ? 'Linked' : 'Not linked' },
        { label: 'Lead Sheet', value: formData.leadsheetUrl ? 'Linked' : 'Not linked' },
        { label: 'Reader', value: formData.preferred_reader === 'ug' ? 'UG Chords' : formData.preferred_reader === 'ls' ? 'Lead Sheet' : (formData.preferred_reader === 'fn' || formData.preferred_reader === 'fs') ? 'Full Score' : formData.preferred_reader === 'unsure' ? 'Unsure' : 'Not set' },
      ],
      key_and_range_confirmed: [
        { label: 'Original key', value: formatKey(formData.originalKey, formData.key_preference || 'sharps') || '–' },
        { label: 'Stage key', value: formatKey(formData.targetKey, formData.key_preference || 'sharps') || '–' },
        { label: 'Pitch', value: (formData.pitch || 0) > 0 ? '+' + (formData.pitch || 0) + ' ST' : (formData.pitch || 0) + ' ST' },
        { label: 'Highest note', value: (formData.highest_note_original || '–').replace('#', '\u266F') },
      ],
      every_section_checked: [
        { label: 'Lyrics', value: formData.lyrics ? formData.lyrics.length + ' chars' : 'Not added' },
      ],
      structure_marked: [
        { label: 'Chords', value: formData.ug_chords_text ? formData.ug_chords_text.length + ' chars' : 'Not added' },
      ],
      final_checks: [
        { label: 'Notes', value: formData.notes && formData.notes.length > 5 ? formData.notes.length + ' chars' : 'Not added' },
        { label: 'Confidence', value: (formData.comfort_level || 0) > 0 ? 'Set' : 'Not set' },
        { label: 'Live ready', value: formData.is_ready_to_sing === true ? 'Yes' : 'No' },
      ],
    };
    const items = summaries[currentStep.id];
    if (!items) return null;
    return (
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
        className="rounded-xl bg-indigo-600/10 border border-indigo-500/20 p-4 space-y-2"
      >
        <p className="text-[9px] font-black uppercase tracking-[0.3em] text-indigo-400">Summary</p>
        <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[10px]">
          {items.map(item => (
            <React.Fragment key={item.label}>
              <span className="text-slate-500 font-bold">{item.label}</span>
              <span className="text-white font-black text-right truncate">{item.value}</span>
            </React.Fragment>
          ))}
        </div>
      </motion.div>
    );
  };

  // ── Reusable upload slot for a single document (full score or lead sheet) ──
  const renderPdfSlot = (
    type: 'score' | 'leadsheet',
    label: string,
    url: string | undefined,
    dz: ReturnType<typeof useDropzone>,
  ) => {
    const isUploading = pdfUploading === type;
    const active = dz.isDragActive;
    return (
      <div
        className={cn(
          "rounded-xl border p-3 transition-all",
          url ? "border-emerald-500/25 bg-emerald-500/[0.04]" : "border-white/10 bg-white/[0.02]"
        )}
      >
        <div className="flex items-center justify-between mb-2">
          <span className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-200">{label}</span>
          {url ? (
            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center gap-1 text-[8px] font-black uppercase tracking-widest text-emerald-400">
                <Check className="w-3 h-3" /> Linked
              </span>
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[8px] font-black uppercase tracking-widest text-indigo-400 hover:text-indigo-300 transition-colors"
                title={`Open ${label}`}
              >
                <ExternalLink className="w-3 h-3" /> Open
              </a>
            </div>
          ) : (
            <span className="text-[8px] font-black uppercase tracking-widest text-slate-600">Not uploaded</span>
          )}
        </div>
        <div
          {...dz.getRootProps()}
          className={cn(
            "flex items-center gap-3 rounded-lg border-2 border-dashed px-3 py-2 cursor-pointer transition-all",
            active
              ? "border-indigo-500 bg-indigo-500/5"
              : url
              ? "border-white/10 hover:border-indigo-500/40"
              : "border-white/15 hover:border-indigo-500/40"
          )}
        >
          <input {...dz.getInputProps()} />
          <div className={cn("p-1.5 rounded-lg transition-all", active ? "bg-indigo-600 text-white" : "bg-white/5 text-slate-500")}>
            {isUploading ? <Loader2 className="w-4 h-4 animate-spin" /> : active ? <Upload className="w-4 h-4" /> : <FileType className="w-4 h-4" />}
          </div>
          <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">
            {isUploading ? `Uploading ${label}…` : url ? `Replace ${label}` : `Drop ${label} PDF or click`}
          </p>
        </div>
      </div>
    );
  };

  // ── Inline inputs ──
  const renderInlineInput = (subId: string, done: boolean) => {
    const editableWhenDone = new Set(['reader_ready.1', 'key.2', 'lyrics.1', 'final.notes', 'final.confidence', 'final.ready']);
    if (done && !editableWhenDone.has(subId)) return null;

    switch (subId) {
      // 1.1 PDF upload
      case 'reader_ready.1': {
        const googleSearch = () => {
          const query = encodeURIComponent(`${formData.name || ''} ${formData.artist || ''} sheet music filetype:pdf`);
          window.open(`https://www.google.com/search?q=${query}`, '_blank');
        };
        return (
          <div className="mt-2 space-y-2">
            <p className="text-[8px] font-bold text-slate-500 leading-relaxed">
              Add <span className="text-slate-300">both</span> if you have them — a <span className="text-slate-300">full score</span> (notation) and a <span className="text-slate-300">lead sheet</span>. The reader shows whichever each song is set to prefer.
            </p>
            {renderPdfSlot('score', 'Full Score', formData.pdfUrl, scoreDropzone)}
            {renderPdfSlot('leadsheet', 'Lead Sheet', formData.leadsheetUrl, leadDropzone)}
            <button onClick={googleSearch} className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-indigo-500/10 text-indigo-400 hover:bg-indigo-500/20 text-[9px] font-black uppercase tracking-widest transition-all w-full">
              <Search className="w-3.5 h-3.5" /> Search Google for "{formData.name || 'song'} {formData.artist || ''} sheet music"
            </button>
          </div>
        );
      }

      // 1.2 Preferred reader
      case 'reader_ready.2':
        return (
          <div className="mt-2 space-y-2">
            <div className="flex gap-1.5 flex-wrap">
              {READER_OPTIONS.map(opt => (
                <button
                  key={opt.value}
                onClick={() => updateForm({ preferred_reader: opt.value as 'ug' | 'ls' | 'fn' | 'fs' | 'unsure' })}
                className={cn(
                    "px-3 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-widest border transition-all",
                    formData.preferred_reader === opt.value
                      ? opt.value === 'unsure'
                        ? "bg-amber-600 border-amber-500 text-white"
                        : "bg-indigo-600 border-indigo-500 text-white"
                      : "bg-white/5 border-white/10 text-slate-500 hover:text-slate-300"
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {formData.preferred_reader === 'unsure' && (
              <p className="text-[8px] text-amber-400 font-bold">
                You'll need to choose before a gig — this will flag songs as unready
              </p>
            )}
          </div>
        );

      // 2.1 Original key
      case 'key.1':
        return (
          <div className="mt-2 space-y-2">
            <select
              value={formData.originalKey || ''}
              onChange={e => {
                const newKey = e.target.value;
                const isConfirmed = newKey && newKey !== 'TBC';
                updateForm({ originalKey: newKey, targetKey: newKey, pitch: 0, isKeyConfirmed: isConfirmed });
              }}
              className="w-28 h-9 bg-black/70 border border-white/10 rounded-xl px-3 text-xs font-black font-mono text-white focus:outline-none focus:border-indigo-500 appearance-none cursor-pointer"
            >
              <option value="" className="text-slate-500">Not set</option>
              <option value="TBC" className="bg-slate-900 text-slate-400">Choose later</option>
              {ALL_KEYS_SHARP.map(k => (
                <option key={k} value={k} className="bg-slate-900">{formatKey(k, formData.key_preference || 'sharps')}</option>
              ))}
            </select>
            {formData.originalKey === 'TBC' && (
              <p className="text-[8px] text-amber-400 font-bold">
                Set the original key when you know it — transposition needs a reference
              </p>
            )}
          </div>
        );

      // 2.3 Highest note
      case 'key.3':
        return (
          <div className="mt-2 flex items-center gap-2">
            <select
              value={pendingNote}
              onChange={e => {
                const n = e.target.value;
                setPendingNote(n);
                if (n && pendingOctave) updateForm({ highest_note_original: `${n}${pendingOctave}` });
              }}
              className="w-20 h-9 bg-black/70 border border-white/10 rounded-xl px-3 text-xs font-black font-mono text-white focus:outline-none focus:border-indigo-500 appearance-none cursor-pointer"
            >
              <option value="" className="bg-slate-900 text-slate-500">Note</option>
              {NOTES.map(n => (
                <option key={n} value={n} className="bg-slate-900">{formatKey(n, formData.key_preference || 'sharps')}</option>
              ))}
            </select>
            <select
              value={pendingOctave}
              onChange={e => {
                const o = e.target.value;
                setPendingOctave(o);
                if (pendingNote && o) updateForm({ highest_note_original: `${pendingNote}${o}` });
              }}
              className="w-16 h-9 bg-black/70 border border-white/10 rounded-xl px-3 text-xs font-black font-mono text-white focus:outline-none focus:border-indigo-500 appearance-none cursor-pointer"
            >
              <option value="" className="bg-slate-900 text-slate-500">8ve</option>
              {OCTAVES.map(o => (
                <option key={o} value={o} className="bg-slate-900">{o}</option>
              ))}
            </select>
          </div>
        );

      // 2.2 Stage key selection
      case 'key.2': {
        const stageKey = formData.targetKey || formData.originalKey || '';
        return (
          <div className="mt-2 flex items-center gap-2">
            <select
              value={stageKey}
              onChange={e => updateForm({ targetKey: e.target.value, isKeyConfirmed: false })}
              className="h-9 min-w-28 rounded-xl border border-white/10 bg-black/70 px-3 font-mono text-xs font-black text-white focus:outline-none focus:border-indigo-500"
            >
              <option value="" disabled className="text-slate-500">Choose stage key</option>
              {ALL_KEYS_SHARP.map(k => (
                <option key={k} value={k} className="bg-slate-900">{formatKey(k, formData.key_preference || 'sharps')}</option>
              ))}
            </select>
            {!formData.targetKey && (
              <span className="text-[8px] font-bold text-amber-400">Pick the key you'll sing in</span>
            )}
          </div>
        );
      }

      // 2.4 Confirm stage key — defaults to original key
      case 'key.4': {
        const stageKey = formData.targetKey || formData.originalKey || '';
        const keyIndex = ALL_KEYS_SHARP.indexOf(stageKey);
        const hasAudio = !!(formData.audio_url || formData.previewUrl);
        const isMinor = stageKey.endsWith('m');
        const shiftKey = (direction: 1 | -1) => {
          if (keyIndex === -1 || formData.originalKey === 'TBC' || !formData.originalKey) return;
          const baseIndex = isMinor ? keyIndex - 12 : keyIndex;
          const newBaseIndex = (baseIndex + direction + 12) % 12;
          const newKey = isMinor ? ALL_KEYS_SHARP[newBaseIndex + 12] : ALL_KEYS_SHARP[newBaseIndex];
          const semitones = calculateSemitones(formData.originalKey, newKey);
          updateForm({ targetKey: newKey, pitch: semitones, isKeyConfirmed: false });
          setAudioPitch(semitones);
        };
        return (
          <div className="mt-2 space-y-1.5">
            <div className="flex items-center gap-1 text-[8px] text-slate-500 font-bold">
              <span>Original:</span>
              <span className="text-white font-black">{formatKey(formData.originalKey, formData.key_preference || 'sharps') || '—'}</span>
              {(formData.pitch || 0) !== 0 && (
                <span className="text-emerald-400 font-mono">· {(formData.pitch || 0) > 0 ? '+' : ''}{formData.pitch || 0} ST</span>
              )}
            </div>
            <div className="flex items-center gap-1">
              <button onClick={() => shiftKey(-1)} className="w-8 h-8 rounded-lg bg-white/5 border border-white/10 text-slate-400 hover:text-white hover:bg-white/10 transition-all flex items-center justify-center text-sm font-black shrink-0" title="Shift down 1 semitone">
                −
              </button>
              <select
                value={stageKey}
                onChange={e => updateForm({ targetKey: e.target.value })}
                className="flex-1 h-8 bg-black/70 border border-white/10 rounded-lg px-2 text-[10px] font-black font-mono text-white focus:outline-none focus:border-indigo-500 appearance-none cursor-pointer text-center"
              >
                <option value="" disabled className="text-slate-500">Key</option>
                {ALL_KEYS_SHARP.map(k => (
                <option key={k} value={k} className="bg-slate-900">{formatKey(k, formData.key_preference || 'sharps')}</option>
              ))}
            </select>
            <button onClick={() => shiftKey(1)} className="w-8 h-8 rounded-lg bg-white/5 border border-white/10 text-slate-400 hover:text-white hover:bg-white/10 transition-all flex items-center justify-center text-sm font-black shrink-0">
              +
              </button>
              {hasAudio && (
                <button
                  onClick={togglePlay}
                  className={cn(
                    "w-8 h-8 rounded-lg border transition-all flex items-center justify-center shrink-0",
                    isPlaying
                      ? "bg-emerald-500/20 border-emerald-500/30 text-emerald-400"
                      : "bg-white/5 border-white/10 text-slate-400 hover:text-white hover:bg-white/10"
                  )}
                  title={isPlaying ? 'Pause' : 'Play song to test key'}
                >
                  {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                </button>
              )}
            </div>
            {formData.isKeyConfirmed && formData.targetKey && (
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-600/10 border border-emerald-500/20">
                <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="text-xs font-black text-emerald-300 uppercase tracking-wider">
                  Stage key: {formatKey(formData.targetKey, formData.key_preference || 'sharps')}
                </span>
                <span className="text-[8px] text-emerald-500/60 ml-auto">Confirmed</span>
              </div>
            )}
            <button
              onClick={() => updateForm({ isKeyConfirmed: !formData.isKeyConfirmed })}
              className={cn(
                "flex items-center gap-2 px-4 py-2 rounded-xl text-[9px] font-black uppercase tracking-widest border transition-all justify-center",
                formData.isKeyConfirmed
                  ? "bg-white/5 border-white/10 text-slate-500 hover:text-slate-300 w-auto mx-auto text-[8px]"
                  : "bg-indigo-600 border-indigo-500 text-white hover:bg-indigo-700 w-full"
              )}
            >
              {formData.isKeyConfirmed ? 'Unconfirm' : 'Tap to confirm stage key'}
            </button>
          </div>
        );
      }

      // 4.1 Lyrics
      case 'lyrics.1':
        return (
          <div className="mt-2 space-y-2">
            <textarea
              placeholder="Paste full lyrics here..."
              value={formData.lyrics || ''}
              onChange={e => updateForm({ lyrics: e.target.value })}
              rows={3}
              className="w-full bg-black/40 border border-white/10 rounded-xl p-3 text-xs text-white font-medium focus:outline-none focus:border-indigo-500 resize-none"
            />
            <div className="flex gap-2">
              <button
                onClick={() => {
                  const cleaned = cleanLyrics(formData.lyrics || '');
                  updateForm({ lyrics: cleaned });
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 text-[8px] font-black uppercase tracking-widest transition-all flex-1 justify-center"
              >
                ✕ Clean
              </button>
              <button
                onClick={() => {
                  const q = encodeURIComponent(`${formData.artist || ''} ${formData.name || ''} lyrics`);
                  window.open(`https://www.google.com/search?q=${q}`, '_blank');
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500/10 text-indigo-400 hover:bg-indigo-500/20 text-[8px] font-black uppercase tracking-widest transition-all flex-1 justify-center"
              >
                <Search className="w-3 h-3" /> Google
              </button>
              <button
                onClick={() => {
                  const slug = ((formData.artist || '') + ' ' + (formData.name || ''))
                    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['']/g, '').toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, '-').replace(/^-|-$/g, '');
                  window.open('https://genius.com/' + slug + '-lyrics', '_blank');
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500/10 text-indigo-400 hover:bg-indigo-500/20 text-[8px] font-black uppercase tracking-widest transition-all flex-1 justify-center"
              >
                Genius
              </button>
            </div>
          </div>
        );

      // 5.1 Chords
      case 'structure.1':
        return (
          <div className="mt-2 space-y-2">
            <textarea
              placeholder="Paste chords or tab here..."
              value={chordsText}
              onChange={e => handleChordsChange(e.target.value)}
              rows={2}
              className="w-full bg-black/40 border border-white/10 rounded-xl p-3 text-xs text-white font-mono focus:outline-none focus:border-indigo-500 resize-none"
            />
            <button
                onClick={() => {
                  const q = ((formData.artist || '') + ' ' + (formData.name || ''))
                    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['']/g, '');
                  window.open(`https://www.ultimate-guitar.com/search.php?search_type=title&value=${encodeURIComponent(q)}`, '_blank');
                }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-500/10 text-orange-400 hover:bg-orange-500/20 text-[8px] font-black uppercase tracking-widest transition-all w-full justify-center"
            >
              <Search className="w-3 h-3" /> Search Ultimate Guitar
            </button>
          </div>
        );

      // 5.1 Final checks — performance notes
      case 'final.notes':
        return (
          <div className="mt-2">
            <textarea
              placeholder="e.g. The bridge has a 7-beat rest — don't come in early..."
              value={formData.notes || ''}
              onChange={e => updateForm({ notes: e.target.value })}
              rows={3}
              className="w-full bg-black/40 border border-white/10 rounded-xl p-3 text-xs text-white font-medium focus:outline-none focus:border-indigo-500 resize-none"
            />
          </div>
        );

      // 5.2 Final checks — confidence
      case 'final.confidence':
        return (
          <div className="mt-2 space-y-2 rounded-xl bg-black/30 border border-white/10 px-3 py-2">
            <div className="flex items-center justify-between">
              <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">How well do you know it?</span>
              <MasteryRating value={formData.comfort_level || 0} onChange={(val) => updateForm({ comfort_level: val })} size="sm" />
            </div>
            {(formData.comfort_level || 0) < 5 && (
              <p className="text-[8px] text-amber-400/80 font-medium">
                Set to +5 for full readiness credit. Lower ratings still count, but reduce the score.
              </p>
            )}
          </div>
        );

      // 5.3 Final checks — ready to sing live
      case 'final.ready':
        return (
          <div className="mt-2">
            <button
              onClick={() => updateForm({ is_ready_to_sing: formData.is_ready_to_sing === true ? false : true })}
              className={cn(
                "flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-all w-full",
                formData.is_ready_to_sing === true
                  ? "bg-emerald-600/20 border-emerald-500/40 text-emerald-300"
                  : "bg-white/5 border-white/10 text-slate-400 hover:border-emerald-500/30 hover:text-emerald-300"
              )}
            >
              <Check className="w-4 h-4" />
              {formData.is_ready_to_sing === true ? 'Marked ready to sing live' : 'Mark as ready to sing live'}
            </button>
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) handleClose(); }}>
      <DialogContent className={cn(
        "bg-slate-950 text-white border-white/10 rounded-[2rem] p-0 overflow-hidden flex flex-col shadow-2xl [&>button:last-child]:hidden",
        isReaderPreview ? "max-w-[97vw] w-[97vw] h-[97vh]" : "max-w-3xl w-[92vw] h-[90vh]"
      )}
        onEscapeKeyDown={(e) => { if (isReaderPreview) { e.preventDefault(); setIsReaderPreview(false); } }}
      >
        <DialogTitle className="sr-only">Readiness Wizard</DialogTitle>

        <AnimatePresence>
          {showCelebration && !isReaderPreview && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 z-[100] flex items-center justify-center bg-slate-950/95 backdrop-blur-md p-6 text-center"
            >
              <motion.div
                initial={{ scale: 0.8, y: 20 }}
                animate={{ scale: 1, y: 0 }}
                transition={{ type: 'spring', stiffness: 260, damping: 20 }}
                className="max-w-sm space-y-4"
              >
                <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-3xl bg-emerald-500/20 text-emerald-400 shadow-[0_0_60px_-15px_rgba(16,185,129,0.6)]">
                  <Check className="h-10 w-10" />
                </div>
                <h3 className="text-2xl font-black uppercase tracking-tight text-white">100% stage ready</h3>
                <p className="text-sm leading-relaxed text-slate-400">
                  {formData.name || 'This song'} is fully prepared. Sheets, key, lyrics, structure and performance checks are all done.
                </p>
                <button
                  onClick={() => setShowCelebration(false)}
                  className="h-12 rounded-xl bg-emerald-600 px-6 text-xs font-black uppercase tracking-widest text-white hover:bg-emerald-500 transition-all"
                >
                  Done
                </button>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {isReaderPreview ? (
          <ReaderPreview song={formData} onExit={() => setIsReaderPreview(false)} />
        ) : (
          <>
        {/* ── Header ── */}
        <div className={cn(
          "shrink-0 relative px-6 md:px-10 py-5 md:py-7",
          allDone ? "bg-gradient-to-r from-emerald-900/60 via-emerald-800/30 to-slate-950" : "bg-gradient-to-r from-indigo-900/60 via-indigo-800/20 to-slate-950"
        )}>
          <div className="absolute top-0 right-0 w-64 h-64 bg-indigo-600/5 blur-[80px] rounded-full pointer-events-none" />
          {/* ── Readiness progress divider ── */}
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/5">
            <div
              className={cn(
                "h-full transition-all duration-700 ease-out",
                progress === 100 ? "bg-gradient-to-r from-blue-500 via-indigo-300 to-white" :
                progress >= 75 ? "bg-gradient-to-r from-emerald-500 to-emerald-400" :
                progress >= 50 ? "bg-gradient-to-r from-amber-500 to-yellow-400" :
                progress >= 25 ? "bg-gradient-to-r from-orange-500 to-amber-400" :
                "bg-gradient-to-r from-red-500 to-red-400"
              )}
              style={{ width: `${progress}%` }}
            />
          </div>
          <button onClick={handleClose} className="absolute top-5 right-5 p-2 rounded-full hover:bg-white/10 text-slate-500 hover:text-white transition-colors z-10">
            <X className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-4">
            <div className="p-2.5 bg-indigo-600/20 rounded-xl">
              <Target className="w-5 h-5 md:w-6 md:h-6 text-indigo-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg md:text-xl font-black uppercase tracking-tight text-white truncate pr-16">
                {formData.name || 'Readiness Wizard'}
              </h2>
              <div className="flex items-center gap-2 text-[9px] md:text-[10px] font-bold text-slate-500 uppercase tracking-[0.2em] mt-0.5">
                <span>{allDone ? 'All steps complete' : `Step ${currentStepIndex + 1} of ${totalCount}`}</span>
                {formData.artist && <><span className="text-slate-700">·</span><span className="truncate">{formData.artist}</span></>}
              </div>
            </div>
          </div>
          {/* ── Header action buttons ── */}
          <div className="flex items-center gap-1.5 mt-4 flex-wrap">
            <div className="relative">
              <button
                onClick={() => {
                  if (showYtResults) {
                    setShowYtResults(false);
                  } else {
                    performYtSearch();
                  }
                }}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[8px] font-black uppercase tracking-widest border transition-all",
                  hasYoutube && !ytFailed
                    ? "bg-emerald-600/20 border-emerald-500/30 text-emerald-400"
                    : "bg-white/5 border-white/10 text-slate-500 hover:text-slate-300"
                )}
                title={ytFailed ? 'YouTube link broken — search again' : hasYoutube ? 'YouTube linked' : 'Find YouTube link'}
              >
                {isSearchingYt ? <Loader2 className="w-3 h-3 animate-spin" /> : <Search className="w-3 h-3" />}
                {ytFailed ? 'Find YT' : hasYoutube ? 'YouTube' : 'Find YT'}
              </button>
              {showYtResults && ytResults.length > 0 && (
                <div className="absolute top-full left-0 mt-1 w-80 bg-slate-900 border border-white/10 rounded-xl shadow-2xl z-50 max-h-48 overflow-y-auto custom-scrollbar">
                  {ytResults.map((r, i) => (
                    <button
                      key={i}
                      onClick={() => {
                        const videoId = r.videoId as string;
                        updateForm({ youtubeUrl: `https://youtube.com/watch?v=${videoId}` });
                        handleQueueExtraction(`https://youtube.com/watch?v=${videoId}`);
                        setShowYtResults(false);
                        setYtResults([]);
                      }}
                      className="w-full flex items-center gap-2 p-2 hover:bg-white/5 text-left text-[10px] font-medium text-slate-300 border-b border-white/5 last:border-0"
                    >
                      {r.videoThumbnails?.[0]?.url && <img src={r.videoThumbnails[0].url} alt="" className="w-8 h-6 rounded object-cover shrink-0" />}
                      <span className="truncate">{r.title as string}</span>
                    </button>
                  ))}
                </div>
              )}
              {showYtResults && !isSearchingYt && ytResults.length === 0 && (
                <div className="absolute top-full left-0 mt-1 w-64 bg-slate-900 border border-white/10 rounded-xl shadow-2xl z-50 p-3 text-[9px] text-slate-500">
                  No results found. Try a different search.
                </div>
              )}
            </div>
            <div className="relative">
              <button
                onClick={() => handleQueueExtraction()}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[8px] font-black uppercase tracking-widest border transition-all",
                  hasAudio
                    ? "bg-emerald-600/20 border-emerald-500/30 text-emerald-400 cursor-default"
                    : extractionPollStatus === 'queued' || extractionPollStatus === 'PENDING'
                    ? "bg-amber-500/20 border-amber-500/30 text-amber-400"
                    : extractionPollStatus === 'processing'
                    ? "bg-blue-500/20 border-blue-500/30 text-blue-400"
                    : extractionPollStatus === 'failed'
                    ? "bg-red-500/20 border-red-500/30 text-red-400"
                    : "bg-white/5 border-white/10 text-slate-500 hover:text-slate-300"
                )}
                title={
                  extractionPollStatus === 'queued' ? 'Waiting in queue...' :
                  extractionPollStatus === 'PENDING' ? 'Download pending...' :
                  extractionPollStatus === 'processing' ? 'Downloading audio...' :
                  extractionPollStatus === 'completed' ? 'Audio extracted' :
                  extractionPollStatus === 'failed' ? 'Extraction failed' :
                  hasAudio ? 'Audio extracted' : 'Extract audio from YouTube'
                }
              >
                {isQueuingExtraction ? <Loader2 className="w-3 h-3 animate-spin" /> :
                 extractionPollStatus === 'processing' ? <Loader2 className="w-3 h-3 animate-spin" /> :
                 extractionPollStatus === 'queued' || extractionPollStatus === 'PENDING' ? <Clock className="w-3 h-3" /> :
                 hasAudio ? <Download className="w-3 h-3" /> : <Download className="w-3 h-3" />}
                {hasAudio ? 'Audio' :
                 isQueuingExtraction ? 'Queuing...' :
                 extractionPollStatus === 'processing' ? 'Downloading' :
                 extractionPollStatus === 'queued' ? 'Queued' :
                 extractionPollStatus === 'PENDING' ? 'Pending' :
                 extractionPollStatus === 'completed' ? 'Complete' :
                 extractionPollStatus === 'failed' ? 'Failed' :
                 'Extract Audio'}
              </button>
              {(extractionPollStatus === 'queued' || extractionPollStatus === 'PENDING' || extractionPollStatus === 'processing') && (
                <div className="absolute top-full left-0 mt-1.5 w-full h-1 bg-slate-800 rounded-full overflow-hidden">
                  <div className={cn(
                    "h-full rounded-full transition-all duration-1000",
                    extractionPollStatus === 'processing' ? "bg-blue-500 w-3/4 animate-pulse" : "bg-amber-500 w-1/3"
                  )} />
                </div>
              )}
            </div>
            {audioUrl && (
              <button
                onClick={togglePlay}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[8px] font-black uppercase tracking-widest border transition-all",
                  isPlaying
                    ? "bg-emerald-600/20 border-emerald-500/30 text-emerald-400 animate-pulse"
                    : "bg-white/5 border-white/10 text-slate-500 hover:text-slate-300"
                )}
                title={isPlaying ? 'Pause' : 'Play song'}
              >
                {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                {isPlaying ? 'Playing' : 'Play'}
              </button>
            )}
            <button
              onClick={() => setIsReaderPreview(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[8px] font-black uppercase tracking-widest border transition-all bg-white/5 border-white/10 text-slate-500 hover:text-white hover:border-indigo-500/40"
              title="Preview exactly what the stage reader shows (lead sheet / full score / chords)"
            >
              <Eye className="w-3 h-3" /> Reader
            </button>
            <button
              onClick={() => { setShowSummary(!showSummary); setActiveView('summary'); }}
              className={cn(
                "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[8px] font-black uppercase tracking-widest border transition-all",
                showSummary
                  ? "bg-indigo-600/20 border-indigo-500/30 text-indigo-400"
                  : "bg-white/5 border-white/10 text-slate-500 hover:text-slate-300"
              )}
              title="Song summary"
            >
              {showSummary ? '✕' : 'ℹ'} Summary
            </button>
          </div>
        </div>

        {/* ── Body ── */}
        <div className={cn("flex-1 overflow-y-auto custom-scrollbar px-6 md:px-10 py-4 md:py-5", (activeView === 'chords' || activeView === 'pdf') && "flex flex-col")}>
          {allDone && !showSummary && !navigateToStepId ? (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="flex flex-col items-center justify-center min-h-[400px] text-center"
            >
              <motion.div
                initial={{ scale: 0, rotate: -180 }}
                animate={{ scale: 1, rotate: 0 }}
                transition={{ type: "spring", stiffness: 150, damping: 12, delay: 0.2 }}
                className="p-4 bg-emerald-500/15 rounded-[2rem] mb-6"
              >
                <ShieldCheck className="w-12 h-12 md:w-16 md:h-16 text-emerald-400" />
              </motion.div>
              <motion.h2 initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 }}
                className="text-2xl md:text-3xl font-black text-emerald-400 uppercase tracking-tight mb-2">
                Gig-Ready
              </motion.h2>
              <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.6 }}
                className="text-sm text-slate-400 max-w-md leading-relaxed mb-8">
                All steps complete. Your readiness score: {progress}%.
              </motion.p>
              <motion.button
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.8 }}
                onClick={() => { setShowSummary(true); setActiveView('summary'); }}
                className="px-6 py-3 bg-indigo-600 hover:bg-indigo-700 rounded-xl text-[10px] font-black uppercase tracking-widest text-white transition-all"
              >
                View Song Summary
              </motion.button>
            </motion.div>
          ) : activeView === 'lyrics' ? (
            <div className="max-w-2xl mx-auto">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-black uppercase tracking-[0.2em] text-pink-400">Lyrics</h3>
                <button onClick={() => setActiveView('summary')}
                  className="text-[8px] font-black uppercase tracking-widest text-indigo-400 hover:text-indigo-300 transition-all">
                  ← Back to Summary
                </button>
              </div>
              <div className="rounded-xl bg-white/5 border border-white/10 p-4">
                <pre className="text-sm text-white font-medium leading-relaxed whitespace-pre-wrap font-sans">
                  {formData.lyrics || 'No lyrics added yet.'}
                </pre>
              </div>
            </div>
          ) : activeView === 'chords' ? (
            <div className="w-full flex flex-col flex-1 min-h-0">
              <div className="flex items-center justify-between mb-4 shrink-0">
                <h3 className="text-sm font-black uppercase tracking-[0.2em] text-orange-400">Transposed Chords</h3>
                <div className="flex items-center gap-2">
                  <button onClick={() => setChordsLocked(!chordsLocked)}
                    className={cn(
                      "flex items-center gap-1.5 text-[8px] font-black uppercase tracking-widest px-2 py-1 rounded transition-all",
                      chordsLocked
                        ? "bg-white/5 text-slate-500 hover:bg-white/10"
                        : "bg-amber-500/10 text-amber-400 hover:bg-amber-500/20"
                    )}>
                    {chordsLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                    {chordsLocked ? 'Locked' : 'Editing'}
                  </button>
                  <button onClick={() => setActiveView('summary')}
                    className="text-[8px] font-black uppercase tracking-widest text-indigo-400 hover:text-indigo-300 transition-all">
                    ← Back to Summary
                  </button>
                </div>
              </div>
              <p className="text-[9px] text-slate-500 font-bold mb-3 shrink-0">
                Displayed in stage key ({formatKey(formData.targetKey, formData.key_preference || 'sharps')}) · {(formData.pitch || 0) > 0 ? '+' : ''}{formData.pitch || 0} ST from original
              </p>
              <div className="rounded-xl bg-white/5 border border-white/10 p-0 overflow-hidden flex-1 min-h-0">
                {chordsLocked ? (
                  <pre className="w-full h-full text-sm text-white font-mono leading-relaxed p-4 whitespace-pre-wrap overflow-y-auto custom-scrollbar">
                    {transposeChords(formData.ug_chords_text || 'No chords added yet.', formData.pitch || 0, formData.key_preference || 'sharps')}
                  </pre>
                ) : (
                  <textarea
                    value={chordsText}
                    onChange={e => handleChordsChange(e.target.value)}
                    placeholder="Paste or type chords here..."
                    className="w-full h-full bg-transparent text-sm text-white font-mono leading-relaxed p-4 focus:outline-none resize-none placeholder:text-slate-600 custom-scrollbar"
                    spellCheck={false}
                  />
                )}
              </div>
            </div>
          ) : activeView === 'pdf' ? (
            <div className="w-full flex flex-col flex-1 min-h-0">
              <div className="flex items-center justify-between mb-4 shrink-0">
                {formData.pdfUrl && formData.leadsheetUrl ? (
                  <div className="flex gap-1">
                    {[
                      { value: 'score' as const, label: 'Full Score' },
                      { value: 'leadsheet' as const, label: 'Lead Sheet' },
                    ].map(opt => (
                      <button key={opt.value} onClick={() => setPreviewPdfType(opt.value)}
                        className={cn(
                          "px-2 py-1 rounded-lg text-[8px] font-black uppercase tracking-widest border transition-all",
                          previewPdfType === opt.value
                            ? "bg-indigo-600 border-indigo-500 text-white"
                            : "bg-white/5 border-white/10 text-slate-500 hover:text-slate-300"
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                ) : <div />}
                <button onClick={() => setActiveView('summary')}
                  className="text-[8px] font-black uppercase tracking-widest text-indigo-400 hover:text-indigo-300 transition-all">
                  ← Back to Summary
                </button>
              </div>
              <div ref={pdfPreviewRef} className="rounded-xl bg-white/5 border border-white/10 overflow-hidden flex-1 min-h-0 flex items-center justify-center relative">
                {(() => {
                  const pdfUrl = previewPdfType === 'leadsheet' ? formData.leadsheetUrl : formData.pdfUrl;
                  return pdfUrl ? (
                    <>
                      <div
                        className="w-full h-full flex items-center justify-center"
                        onClick={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          const x = e.clientX - rect.left;
                          if (x < rect.width / 3) setPdfPreviewPage((p) => (p > 1 ? p - 1 : p));
                          else if (x > (rect.width * 2) / 3) setPdfPreviewPage((p) => (pdfPreviewNumPages && p < pdfPreviewNumPages ? p + 1 : p));
                        }}
                      >
                        <Document
                          file={pdfUrl}
                          onLoadSuccess={(pdf) => { setPdfPreviewDocument(pdf); setPdfPreviewNumPages(pdf.numPages); setPdfPreviewPage(1); }}
                          onLoadError={(error) => console.error("[ReadinessWizard] PDF load error:", error)}
                          loading={<Loader2 className="w-8 h-8 animate-spin text-indigo-400" />}
                          className="flex items-center justify-center"
                        >
                          <Page
                            pageNumber={pdfPreviewPage}
                            scale={pdfPreviewScale || 1}
                            renderAnnotationLayer={false}
                            renderTextLayer={false}
                            loading={<Loader2 className="w-8 h-8 animate-spin text-indigo-400" />}
                          />
                        </Document>
                      </div>
                      {pdfPreviewNumPages && pdfPreviewNumPages > 1 && (
                        <div className="absolute bottom-2 left-1/2 -translate-x-1/2 flex items-center gap-2 px-3 py-1 rounded-full bg-black/70 border border-white/10 text-white text-[9px] font-black uppercase tracking-widest">
                          <button onClick={() => setPdfPreviewPage((p) => (p > 1 ? p - 1 : p))} disabled={pdfPreviewPage <= 1} className="p-0.5 disabled:opacity-30"><ChevronLeft className="w-3.5 h-3.5" /></button>
                          <span>{pdfPreviewPage} / {pdfPreviewNumPages}</span>
                          <button onClick={() => setPdfPreviewPage((p) => (pdfPreviewNumPages && p < pdfPreviewNumPages ? p + 1 : p))} disabled={pdfPreviewPage >= (pdfPreviewNumPages || 1)} className="p-0.5 disabled:opacity-30"><ChevronRight className="w-3.5 h-3.5" /></button>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="flex items-center justify-center h-full text-slate-600 text-xs font-bold uppercase tracking-widest">
                      No {previewPdfType === 'leadsheet' ? 'Lead Sheet' : 'Full Score'} linked yet
                    </div>
                  );
                })()}
              </div>
            </div>
          ) : showSummary ? (
            <div className="max-w-2xl mx-auto space-y-5">
              {/* Resource badges */}
              <div className="flex flex-wrap gap-1 justify-center">
                {[
                  { label: 'PDF', done: !!(formData.pdfUrl || formData.leadsheetUrl) },
                  { label: 'Reader', done: !!formData.preferred_reader && formData.preferred_reader !== 'unsure' },
                  { label: 'YT', done: !!formData.youtubeUrl },
                  { label: 'Audio', done: !!(formData.audio_url || formData.previewUrl) },
                  { label: 'Lyrics', done: !!(formData.lyrics && formData.lyrics.length > 20) },
                  { label: 'Chords', done: !!(formData.ug_chords_text && formData.ug_chords_text.length > 10) },
                  { label: 'Notes', done: !!(formData.notes && formData.notes.length > 5) },
                ].map(b => {
                  const isView = b.label === 'Lyrics' || b.label === 'Chords' || (b.label === 'PDF' && b.done);
                  const isActive = (b.label === 'Lyrics' && (activeView as string) === 'lyrics') || (b.label === 'Chords' && (activeView as string) === 'chords') || (b.label === 'PDF' && (activeView as string) === 'pdf');
                  if (isView) {
                    return (
                      <button key={b.label}
                        onClick={() => {
                          if (b.label === 'PDF') setActiveView((activeView as string) === 'pdf' ? 'summary' : 'pdf');
                          else setActiveView(b.label.toLowerCase() as 'lyrics' | 'chords');
                        }}
                        className={cn(
                          "px-2 py-1 rounded-lg text-[8px] font-black uppercase tracking-widest border transition-all",
                          isActive ? "bg-indigo-600/20 border-indigo-500/30 text-indigo-400" :
                          b.done ? "bg-emerald-600/20 border-emerald-500/30 text-emerald-400" : "bg-white/5 border-white/10 text-slate-600 hover:text-slate-300"
                        )}
                      >
                        {b.label} {b.done ? '✓' : '–'}
                      </button>
                    );
                  }
                  return (
                    <span key={b.label} className={cn(
                      "px-2 py-1 rounded-lg text-[8px] font-black uppercase tracking-widest border",
                      b.done ? "bg-emerald-600/20 border-emerald-500/30 text-emerald-400" : "bg-white/5 border-white/10 text-slate-600"
                    )}>
                      {b.label} {b.done ? '✓' : '–'}
                    </span>
                  );
                })}
              </div>

              {/* ── Set Assignment Dropdown ── */}
              {allSetlists.length > 0 && (
                <div className="relative" ref={setDropdownRef}>
                  <button
                    onClick={() => setIsSetDropdownOpen(!isSetDropdownOpen)}
                    className={cn(
                      "flex items-center gap-2 px-4 py-2.5 rounded-xl border transition-all w-full",
                      isSetDropdownOpen
                        ? "bg-indigo-600/20 border-indigo-500/30 text-indigo-400"
                        : "bg-white/5 border-white/10 text-slate-400 hover:text-slate-300 hover:border-white/20"
                    )}
                  >
                    <ListChecks className="w-4 h-4 shrink-0" />
                    <span className="text-[9px] font-black uppercase tracking-widest">Add to Set</span>
                    <ChevronDown className={cn("w-3.5 h-3.5 ml-auto transition-transform", isSetDropdownOpen && "rotate-180")} />
                  </button>
                  {isSetDropdownOpen && (
                    <div className="absolute top-full left-0 right-0 mt-1 bg-slate-900 border border-white/10 rounded-xl shadow-2xl z-50 max-h-64 overflow-y-auto custom-scrollbar">
                      {allSetlists.map(setlist => {
                        const setGroups = getSetGroupsForSetlist(setlist);
                        if (setGroups.length === 0) return null;
                        return (
                          <div key={setlist.id} className="border-b border-white/5 last:border-0">
                            <div className="px-3 py-2 text-[8px] font-black uppercase tracking-widest text-slate-600">
                              {setlist.name}
                            </div>
                            {/* SET level — adds to group 1 */}
                            {(() => {
                              const setInGroup1 = isSongInSet(setlist.id, 1);
                              return (
                                <button
                                  key={`${setlist.id}-set`}
                                  onClick={() => !setInGroup1 && handleAddToSet(setlist.id, 1)}
                                  disabled={setInGroup1 || isAddingToSet}
                                  className={cn(
                                    "w-full flex items-center gap-2 px-4 py-2 text-left transition-all",
                                    setInGroup1
                                      ? "bg-emerald-500/10 text-emerald-400 cursor-default"
                                      : "hover:bg-white/5 text-slate-300"
                                  )}
                                >
                                  <span className={cn(
                                    "w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-all",
                                    setInGroup1
                                      ? "bg-emerald-500 border-emerald-500"
                                      : "border-white/20"
                                  )}>
                                    {setInGroup1 && <Check className="w-2.5 h-2.5 text-white" />}
                                  </span>
                                  <span className="text-[10px] font-bold">{getSetLabel(setlist, 1)}</span>
                                  <span className="text-[8px] text-slate-600 ml-auto">Set level</span>
                                </button>
                              );
                            })()}
                            {/* SUBSET levels */}
                            {setGroups.filter(g => g !== 1).map(group => {
                              const inSet = isSongInSet(setlist.id, group);
                              return (
                                <button
                                  key={`${setlist.id}-${group}`}
                                  onClick={() => !inSet && handleAddToSet(setlist.id, group)}
                                  disabled={inSet || isAddingToSet}
                                  className={cn(
                                    "w-full flex items-center gap-2 pl-8 pr-4 py-2 text-left transition-all",
                                    inSet
                                      ? "bg-emerald-500/10 text-emerald-400 cursor-default"
                                      : "hover:bg-white/5 text-slate-400"
                                  )}
                                >
                                  <span className={cn(
                                    "w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-all",
                                    inSet
                                      ? "bg-emerald-500 border-emerald-500"
                                      : "border-white/20"
                                  )}>
                                    {inSet && <Check className="w-2.5 h-2.5 text-white" />}
                                  </span>
                                  <span className="text-[10px] font-bold">{getSetLabel(setlist, group)}</span>
                                </button>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* ── Key & Playback ── */}
              <div className="rounded-xl bg-white/5 border border-white/10 p-3 space-y-2">
                <div className="flex items-center justify-center gap-2 flex-wrap">
                  <button onClick={() => {
                    const tk = formData.targetKey || formData.originalKey || '';
                    const isMinor = tk.endsWith('m');
                    const idx = ALL_KEYS_SHARP.indexOf(tk) >= 0 ? ALL_KEYS_SHARP.indexOf(tk) : ALL_KEYS_FLAT.indexOf(tk);
                    if (idx >= 0 && tk && tk !== 'TBC') {
                      const baseIdx = isMinor ? idx - 12 : idx;
                      const newBaseIdx = (baseIdx - 1 + 12) % 12;
                      const newKey = isMinor ? ALL_KEYS_SHARP[newBaseIdx + 12] : ALL_KEYS_SHARP[newBaseIdx];
                      const semitones = calculateSemitones(formData.originalKey, newKey);
                      updateForm({ targetKey: newKey, pitch: semitones, isKeyConfirmed: false });
                      setAudioPitch(semitones);
                    }
                  }} className="w-8 h-8 rounded-lg bg-white/5 border border-white/10 text-slate-400 hover:text-white hover:bg-white/10 transition-all flex items-center justify-center text-sm font-black shrink-0" title="Semitone down">−</button>
                  {hasAudio && (
                    <button onClick={() => seekTo(Math.max(0, currentTime - 10))}
                      className="w-8 h-8 rounded-lg bg-white/5 border border-white/10 text-slate-400 hover:text-white hover:bg-white/10 transition-all flex items-center justify-center shrink-0" title="Skip back 10s">
                      <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="11 17 6 12 11 7"/><polyline points="18 17 13 12 18 7"/></svg>
                    </button>
                  )}
                  <button onClick={togglePlay} className={cn("w-12 h-12 rounded-full flex items-center justify-center transition-all shrink-0", isPlaying ? "bg-emerald-500/20 text-emerald-400" : "bg-indigo-600 text-white hover:bg-indigo-500")}>
                    {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
                  </button>
                  {hasAudio && (
                    <button onClick={() => seekTo(Math.min(duration, currentTime + 10))}
                      className="w-8 h-8 rounded-lg bg-white/5 border border-white/10 text-slate-400 hover:text-white hover:bg-white/10 transition-all flex items-center justify-center shrink-0" title="Skip forward 10s">
                      <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="13 17 18 12 13 7"/><polyline points="6 17 11 12 6 7"/></svg>
                    </button>
                  )}
                  <button onClick={() => {
                    const tk = formData.targetKey || formData.originalKey || '';
                    const isMinor = tk.endsWith('m');
                    const idx = ALL_KEYS_SHARP.indexOf(tk) >= 0 ? ALL_KEYS_SHARP.indexOf(tk) : ALL_KEYS_FLAT.indexOf(tk);
                    if (idx >= 0 && tk && tk !== 'TBC') {
                      const baseIdx = isMinor ? idx - 12 : idx;
                      const newBaseIdx = (baseIdx + 1 + 12) % 12;
                      const newKey = isMinor ? ALL_KEYS_SHARP[newBaseIdx + 12] : ALL_KEYS_SHARP[newBaseIdx];
                      const semitones = calculateSemitones(formData.originalKey, newKey);
                      updateForm({ targetKey: newKey, pitch: semitones, isKeyConfirmed: false });
                      setAudioPitch(semitones);
                    }
                  }} className="w-8 h-8 rounded-lg bg-white/5 border border-white/10 text-slate-400 hover:text-white hover:bg-white/10 transition-all flex items-center justify-center text-sm font-black shrink-0" title="Semitone up">+</button>
                  <div className="flex items-center gap-1.5 ml-1">
                    <span className="text-sm font-black font-mono text-white">{formatKey(formData.targetKey || formData.originalKey, formData.key_preference || 'sharps') || '–'}</span>
                    <button onClick={() => {
                      const current = formData.targetKey || formData.originalKey || '';
                      const sharpIdx = ALL_KEYS_SHARP.indexOf(current);
                      const flatIdx = ALL_KEYS_FLAT.indexOf(current);
                      const newPref = formData.key_preference === 'flats' ? 'sharps' : 'flats';
                      const newKey = newPref === 'sharps'
                        ? (flatIdx >= 0 ? ALL_KEYS_SHARP[flatIdx] : (sharpIdx >= 0 ? ALL_KEYS_SHARP[sharpIdx] : current))
                        : (sharpIdx >= 0 ? ALL_KEYS_FLAT[sharpIdx] : (flatIdx >= 0 ? ALL_KEYS_FLAT[flatIdx] : current));
                      updateForm({ key_preference: newPref, targetKey: newKey });
                    }} className="text-[8px] px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-slate-500 hover:text-white hover:bg-white/10 transition-all font-black font-mono">{formData.key_preference === 'flats' ? '♯' : '♭'}</button>
                    <span className={cn("text-[8px] font-mono font-black", (formData.pitch || 0) !== 0 ? "text-emerald-400" : "text-slate-500")}>
                      {(formData.pitch || 0) > 0 ? '+' : ''}{formData.pitch || 0} ST
                    </span>
                    <div className="flex gap-0.5">
                      <button onClick={() => { const p = (formData.pitch || 0) - 12; updateForm({ pitch: p }); setAudioPitch(p); }}
                        className="px-1 py-0.5 rounded text-[7px] font-black font-mono bg-white/5 border border-white/10 text-slate-500 hover:text-white hover:bg-white/10 transition-all" title="Octave down">−8ve</button>
                      <button onClick={() => { const p = (formData.pitch || 0) + 12; updateForm({ pitch: p }); setAudioPitch(p); }}
                        className="px-1 py-0.5 rounded text-[7px] font-black font-mono bg-white/5 border border-white/10 text-slate-500 hover:text-white hover:bg-white/10 transition-all" title="Octave up">+8ve</button>
                    </div>
                  </div>
                </div>
                {hasAudio && (
                  <div className="flex items-center gap-2">
                    <span className="text-[9px] font-mono font-bold text-slate-500 w-10 text-right">{formatTime(displayTime)}</span>
                    <input type="range" min={0} max={duration || 1} step={0.1} value={displayTime}
                      onPointerDown={() => { isDraggingRef.current = true; }}
                      onPointerUp={(e) => { isDraggingRef.current = false; seekTo(parseFloat(e.currentTarget.value)); }}
                      onChange={e => setDisplayTime(parseFloat(e.target.value))}
                      className="flex-1 h-1 appearance-none bg-white/10 rounded-full cursor-pointer accent-indigo-500 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-indigo-400" />
                    <span className="text-[9px] font-mono font-bold text-slate-500 w-10">{formatTime(duration)}</span>
                  </div>
                )}
                <div className="flex items-center gap-3 text-[9px] text-slate-500 pt-1 border-t border-white/5">
                  <span className="font-bold">Original:</span><span className="text-white font-black font-mono">{formatKey(formData.originalKey, formData.key_preference || 'sharps') || '–'}</span>
                  <span className="text-slate-700">|</span>
                  <span className="font-bold">Stage:</span><span className="text-white font-black font-mono">{formatKey(formData.targetKey || formData.originalKey, formData.key_preference || 'sharps') || '–'}</span>
                  <span className="text-slate-700">|</span>
                  <span className="font-bold">Shift:</span><span className={cn("font-mono font-black", (formData.pitch || 0) !== 0 ? "text-emerald-400" : "text-slate-500")}>{(formData.pitch || 0) > 0 ? '+' : ''}{formData.pitch || 0} ST</span>
                  <span className="text-slate-700">|</span>
                  <span className="font-bold">Top:</span><span className="text-white font-black font-mono">{(formData.highest_note_original || '–').replace('#', '\u266F')}</span>
                </div>
              </div>

              {/* ── Performance section ── */}
              <div className="rounded-xl bg-white/5 border border-white/10 p-4 space-y-4">
                <p className="text-[9px] font-black uppercase tracking-[0.3em] text-indigo-400">Performance</p>
                
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-300">Confidence</span>
                  <MasteryRating
                    value={formData.comfort_level || 0}
                    onChange={(val) => updateForm({ comfort_level: val })}
                    size="lg"
                  />
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-bold text-slate-300">Ready to sing live</span>
                    <p className="text-[8px] text-slate-600 font-medium mt-0.5">Mark as performance-ready for public gigs</p>
                  </div>
                  <button
                    onClick={() => updateForm({ is_ready_to_sing: formData.is_ready_to_sing === true ? false : true })}
                    className={cn(
                      "px-4 py-2 rounded-xl text-[9px] font-black uppercase tracking-widest border transition-all shrink-0",
                      formData.is_ready_to_sing === true
                        ? "bg-emerald-600/20 border-emerald-500/30 text-emerald-400"
                        : "bg-white/5 border-white/10 text-slate-500 hover:border-emerald-500/30 hover:text-emerald-400"
                    )}
                  >
                    {formData.is_ready_to_sing === true ? 'Ready ✓' : 'Mark Ready'}
                  </button>
                </div>

                {(formData.pdfUrl || formData.leadsheetUrl) && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[9px] font-black uppercase tracking-widest text-slate-600 mr-1">Charts</span>
                    {formData.pdfUrl && (
                      <a
                        href={formData.pdfUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[8px] font-black uppercase tracking-widest border transition-all bg-emerald-600/20 border-emerald-500/30 text-emerald-400"
                        title="Open full score in new tab"
                      >
                        <FileType className="w-3 h-3" /> Score
                      </a>
                    )}
                    {formData.leadsheetUrl && (
                      <a
                        href={formData.leadsheetUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[8px] font-black uppercase tracking-widest border transition-all bg-sky-600/20 border-sky-500/30 text-sky-400"
                        title="Open lead sheet in new tab"
                      >
                        <FileType className="w-3 h-3" /> Lead
                      </a>
                    )}
                  </div>
                )}

                <div className="space-y-2">
                  <span className="text-[11px] font-bold text-slate-300">Performance notes</span>
                  <textarea
                    placeholder="e.g. The bridge has a 7-beat rest, don't come in early..."
                    value={formData.notes || ''}
                    onChange={e => updateForm({ notes: e.target.value })}
                    rows={3}
                    className="w-full bg-black/40 border border-white/10 rounded-xl p-3 text-xs text-white font-medium focus:outline-none focus:border-indigo-500 resize-none"
                  />
                </div>
              </div>

              {/* Step checklist summary */}
              <div className="rounded-xl bg-white/5 border border-white/10 p-4 space-y-2">
                <p className="text-[9px] font-black uppercase tracking-[0.3em] text-indigo-400">Steps</p>
                {STEPS.map((step, i) => {
                  const stepChecked = checked.includes(step.id);
                  const doneCount = step.subtasks.filter(s => !manuallyUndone.has(s.id) && s.isDone(formData)).length;
                  const totalSubs = step.subtasks.length;
                  const stepPct = Math.round((doneCount / totalSubs) * 100);
                  const dotColor = stepChecked ? 'bg-emerald-500' :
                    doneCount === 0 ? 'bg-red-500/40' :
                    'bg-amber-500';
                  return (
                      <div key={step.id} className="flex items-center gap-3 text-[10px]">
                      <span className={cn(
                        "w-5 h-5 rounded-full flex items-center justify-center text-[7px] font-black font-mono shrink-0",
                        dotColor,
                        stepChecked || doneCount > 0 ? "text-white" : "text-white/60"
                      )}>
                        {stepChecked ? <Check className="w-3 h-3" /> : doneCount > 0 ? stepPct + '%' : i + 1}
                      </span>
                      <span className={cn("flex-1 font-bold",
                        stepChecked ? "text-emerald-300" : doneCount > 0 ? "text-slate-300" : "text-slate-500"
                      )}>{step.title}</span>
                      {!stepChecked && doneCount > 0 && (
                        <span className="text-[7px] font-mono font-bold text-slate-600">{doneCount}/{totalSubs}</span>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex gap-3">
                <button onClick={() => { setShowSummary(false); setActiveView('summary'); }}
                  className="flex-1 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-[10px] font-black uppercase tracking-widest text-white transition-all">
                  {allDone ? 'Done' : 'Continue steps'}
                </button>
                <button onClick={handleClose}
                  className="flex-1 py-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] font-black uppercase tracking-widest text-slate-400 transition-all">
                  Close
                </button>
              </div>
            </div>
          ) : currentStep ? (
            <AnimatePresence mode="wait">
              <motion.div
                key={currentStep.id}
                initial={{ opacity: 0, x: 30 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -30 }}
                transition={{ duration: 0.3, ease: "easeOut" }}
                className="max-w-2xl mx-auto space-y-8"
              >
                {/* Step title */}
                <div className="space-y-1">
                  <div className="flex items-center gap-3 mb-3">
                    <motion.div
                      key={`num-${currentStep.id}-${justCompletedId}`}
                      animate={justCompletedId === currentStep.id ? { scale: [1, 1.1, 1] } : {}}
                      className="p-3 bg-indigo-600/20 rounded-2xl text-indigo-400"
                    >
                      {currentStep.icon}
                    </motion.div>
                    <div>
                      <p className="text-[10px] font-black text-indigo-400 uppercase tracking-[0.2em]">Step {currentStepIndex + 1} of {totalCount}</p>
                      <h3 className="text-xl md:text-2xl font-black text-white tracking-tight mt-0.5">{currentStep.title}</h3>
                    </div>
                  </div>
                  <p className="text-xs md:text-sm text-slate-400 leading-relaxed">{currentStep.instructions}</p>
                </div>

                {/* Progress */}
                <div className="space-y-2">
                  <div className="flex justify-between text-[9px] font-black font-mono">
                    <span className="text-indigo-400">{doneSubtasks}/{totalSubtasks} done</span>
                    <span className="text-slate-600">
                      {progress}%
                      {totalSubtasks - doneSubtasks > 0 && (
                        <span className="text-amber-400 ml-2">{totalSubtasks - doneSubtasks} remaining</span>
                      )}
                    </span>
                  </div>
                  <div className="h-2 bg-white/5 rounded-full overflow-hidden">
                    <motion.div
                      layout
                      className={cn(
                        "h-full rounded-full",
                        progress === 100 ? "bg-gradient-to-r from-blue-500 via-indigo-300 to-white" :
                        progress >= 75 ? "bg-gradient-to-r from-emerald-500 to-emerald-400" :
                        progress >= 50 ? "bg-gradient-to-r from-amber-500 to-yellow-400" :
                        progress >= 25 ? "bg-gradient-to-r from-orange-500 to-amber-400" :
                        "bg-gradient-to-r from-red-500 to-red-400"
                      )}
                      initial={{ width: 0 }}
                      animate={{ width: `${progress}%` }}
                      transition={{ duration: 0.6, ease: "easeOut" }}
                    />
                  </div>
                </div>

                {/* Sub-tasks */}
                <div className="space-y-3">
                  <p className="text-[9px] font-black uppercase tracking-[0.3em] text-indigo-400">Sub-tasks</p>
                  <div className="space-y-2">
                    {subtaskStates.map((sub, i) => {
                      const subNum = `${currentStepIndex + 1}.${i + 1}`;
                      return (
                        <motion.div
                          key={sub.id}
                          layout
                          initial={{ opacity: 0, x: -10 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: i * 0.08 }}
                          className={cn(
                            "rounded-xl border transition-all duration-500",
                            sub.done ? "bg-emerald-600/10 border-emerald-500/30" : "bg-white/5 border-white/5"
                          )}
                        >
                          <div className="flex items-start gap-4 p-4">
                            <motion.div
                              animate={{ backgroundColor: sub.done ? '#10b981' : 'rgba(255,255,255,0.05)', borderColor: sub.done ? '#10b981' : 'rgba(255,255,255,0.15)' }}
                              className={cn(
                                "w-8 h-8 rounded-xl border-2 flex items-center justify-center shrink-0 font-black font-mono text-xs transition-all duration-300",
                                sub.done ? "bg-emerald-500 border-emerald-500 text-white" : "bg-white/5 border-white/15 text-slate-500"
                              )}
                            >
                              {sub.done ? (
                                <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 400, damping: 20 }}>
                                  <Check className="w-4 h-4" />
                                </motion.div>
                              ) : subNum}
                            </motion.div>
                            <div className="flex-1 min-w-0">
                              <span className={cn("text-xs md:text-sm font-bold transition-colors duration-300", sub.done ? "text-emerald-300" : "text-slate-300")}>
                                {sub.label}
                              </span>
                              {sub.id === 'reader_ready.1' && (
                                <span className="inline-flex items-center gap-1 ml-2">
                                  {formData.pdfUrl && (
                                    <a href={formData.pdfUrl} target="_blank" rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[7px] font-black uppercase tracking-widest bg-emerald-600/20 text-emerald-400 hover:bg-emerald-600/30 transition-all"
                                      title="Open full score">
                                      <FileType className="w-2.5 h-2.5" /> Score
                                    </a>
                                  )}
                                  {formData.leadsheetUrl && (
                                    <a href={formData.leadsheetUrl} target="_blank" rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[7px] font-black uppercase tracking-widest bg-sky-600/20 text-sky-400 hover:bg-sky-600/30 transition-all"
                                      title="Open lead sheet">
                                      <FileType className="w-2.5 h-2.5" /> Lead
                                    </a>
                                  )}
                                </span>
                              )}
                              {sub.id === 'reader_ready.2' && formData.preferred_reader && formData.preferred_reader !== 'unsure' && (
                                <span className="inline-flex items-center gap-1 ml-2 px-1.5 py-0.5 rounded text-[7px] font-black uppercase tracking-widest bg-indigo-600/20 text-indigo-400">
                                  {READER_OPTIONS.find(o => o.value === formData.preferred_reader)?.label || formData.preferred_reader}
                                </span>
                              )}
                              {renderInlineInput(sub.id, sub.done)}
                            </div>
                            <div className="flex items-center gap-1.5 ml-auto shrink-0">
                              {sub.done ? (
                                <button
                                  onClick={() => {
                                    if (currentStep) {
                                      setManuallyUndone(prev => new Set([...prev, sub.id]));
                                      undoSkipNextRef.current = true;
                                      const remainingChecked = subtaskStates.filter(s => s.done && s.id !== sub.id).length;
                                      if (remainingChecked === 0) {
                                        updateForm({
                                          readiness_checklist: checked.filter(id => id !== currentStep.id),
                                        });
                                      }
                                    }
                                  }}
                                  className="shrink-0 text-[8px] font-black uppercase tracking-widest px-2 py-1 rounded self-start bg-red-500/10 text-red-400 hover:bg-red-500/20 cursor-pointer transition-all"
                                >
                                  Undo
                                </button>
                              ) : (
                                <span className="shrink-0 text-[8px] font-black uppercase tracking-widest px-2 py-1 rounded bg-white/5 text-slate-600 self-start">
                                  Pending
                                </span>
                              )}
                              <span className="text-[7px] font-mono font-bold text-slate-600">
                                {subtaskPct}%
                              </span>
                            </div>
                          </div>
                        </motion.div>
                      );
                    })}
                  </div>
                </div>

                {/* ── Step summary ── */}
                {renderStepSummary()}

                {/* Actions */}
                <div className="flex items-center gap-3 pt-4 border-t border-white/5">
                  {currentStep.id === 'final_checks' ? (
                    <span className="flex-1 text-[9px] text-slate-500 font-bold uppercase tracking-widest">
                      Complete all three checks to finish at 100%
                    </span>
                  ) : (
                  <motion.button whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.97 }}
                    onClick={handleGoToTab}
                    className="flex items-center gap-2 px-5 py-3 bg-indigo-600 hover:bg-indigo-700 rounded-xl text-[10px] font-black uppercase tracking-widest text-white transition-all shadow-lg shadow-indigo-600/20">
                    Go to {TAB_LABELS[currentStep.tab]} <ArrowRight className="w-3.5 h-3.5" />
                  </motion.button>
                  )}
                  <motion.button
                    whileHover={allSubtasksDone ? { scale: 1.02 } : {}}
                    whileTap={allSubtasksDone ? { scale: 0.97 } : {}}
                    onClick={handleComplete}
                    disabled={!allSubtasksDone}
                    className={cn(
                      "flex items-center gap-2 px-5 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all",
                      allSubtasksDone
                        ? "bg-emerald-600 hover:bg-emerald-700 text-white shadow-lg shadow-emerald-600/20"
                        : "bg-emerald-600/30 text-emerald-600/50 cursor-not-allowed"
                    )}>
                    <Check className="w-3.5 h-3.5" /> Complete Step <ArrowRight className="w-3.5 h-3.5" />
                  </motion.button>
                </div>
                {allSubtasksDone && (
                  <motion.p initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }}
                    className="text-[9px] text-emerald-500/60 italic text-center">
                    All sub-tasks complete. Tap "Complete Step" to lock it in.
                  </motion.p>
                )}
              </motion.div>
            </AnimatePresence>
          ) : null}
        </div>

        {/* ── Footer dots ── */}
          <div className="shrink-0 px-6 md:px-10 py-4 bg-slate-900/50 border-t border-white/5 flex items-center justify-center gap-2">
            {STEPS.map((step, i) => {
              const isChecked = checked.includes(step.id);
              const isCurrent = step.id === currentStep?.id;
              const doneSubs = step.subtasks.filter(s => !manuallyUndone.has(s.id) && s.isDone(formData)).length;
              const totalSubs = step.subtasks.length;
              const stepPct = Math.round((doneSubs / totalSubs) * 100);
              const hasBadData = step.id === 'reader_ready' && formData.preferred_reader === 'unsure' ||
                step.id === 'key_and_range_confirmed' && formData.originalKey === 'TBC';
              const dotColor = isChecked ? 'bg-emerald-500' :
                hasBadData ? 'bg-amber-500' :
                stepPct === 0 ? 'bg-red-500/40' :
                stepPct === 100 ? 'bg-amber-500' :
                'bg-indigo-500';
              const dotLabel = isChecked ? <Check className="w-4 h-4 md:w-5 md:h-5 text-white" /> :
                hasBadData ? <span className="text-[7px] md:text-[9px] font-black font-mono text-white">!</span> :
                stepPct === 0 ? <span className="text-[7px] md:text-[9px] font-black font-mono text-white/60">{i + 1}</span> :
                <span className="text-[7px] md:text-[9px] font-black font-mono text-white">{stepPct}%</span>;
              return (
                <React.Fragment key={step.id}>
                  {i > 0 && (
                    <motion.div
                      animate={{ backgroundColor: isChecked || (currentStepIndex > i) ? '#22c55e' : 'rgba(255,255,255,0.08)' }}
                      className="h-0.5 w-6 md:w-10 rounded-full transition-colors duration-500"
                    />
                  )}
                  <motion.button
                    whileTap={{ scale: 0.9 }}
                    onClick={() => {
                      setShowSummary(false);
                      setActiveView('summary');
                      setNavigateToStepId(step.id);
                    }}
                    className={cn(
                      "w-8 h-8 md:w-10 md:h-10 rounded-full flex items-center justify-center shrink-0",
                      dotColor,
                      isCurrent ? "border-2 border-white/40" : "border-2 border-transparent"
                    )}
                  >
                    {dotLabel}
                  </motion.button>
                </React.Fragment>
              );
            })}
          </div>
          </>
        )}
        </DialogContent>
    </Dialog>
  );
};

export default ReadinessWizardModal;
