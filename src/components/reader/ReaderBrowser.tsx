"use client";

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check, ChevronDown, ChevronRight, Copy, CornerUpLeft, FileText, History, Library, ListMusic,
  Loader2, Play, Search, Shuffle, SlidersHorizontal, X,
} from 'lucide-react';
import type { SetlistSong } from '@/components/SetlistManager';
import { cn } from '@/lib/utils';
import { calculateReadiness } from '@/utils/repertoireSync';
import { formatKey } from '@/utils/keyUtils';
import {
  LENS_LABELS, findInQueue, formatNightForCopy, groupHistoryByNight, isReadableChart, lensAppliesTo,
  masterIdOf, passesLens, passesFilters, sameSource, searchLibrary, READINESS_BANDS, bandLabel,
  type PlayedEntry, type ReaderLens, type ReaderSource, type ReadinessBand,
} from '@/utils/readerSession';
import { safeJsonParse } from '@/utils/safeJson';

const UI_KEY = 'reader_browser_ui_v1';
interface BrowserUiState {
  query: string;
  expandedSetlist: string | null;
  expandedSet: string | null;
  scroll: Partial<Record<BrowserTab, number>>;
}
const loadUi = (): BrowserUiState => {
  const saved = safeJsonParse<Partial<BrowserUiState>>(localStorage.getItem(UI_KEY), {});
  return {
    query: typeof saved.query === 'string' ? saved.query : '',
    expandedSetlist: typeof saved.expandedSetlist === 'string' ? saved.expandedSetlist : null,
    expandedSet: typeof saved.expandedSet === 'string' ? saved.expandedSet : null,
    scroll: saved.scroll && typeof saved.scroll === 'object' ? saved.scroll : {},
  };
};

export type BrowserTab = 'current' | 'setlists' | 'library' | 'played';
export type ReaderResourceChoice = 'default' | 'force-pdf' | 'force-chords';

export interface SetlistSummary {
  id: string;
  name: string;
  set_names?: Record<string, string> | null;
  created_at?: string | null;
}

interface ReaderBrowserProps {
  isOpen: boolean;
  tab: BrowserTab;
  onTabChange: (tab: BrowserTab) => void;
  /** Incremented to focus the search box (e.g. the header search button). */
  focusSearchToken: number;
  /** Incremented when a specific tab is requested, so an old search doesn't cover it. */
  clearSearchToken: number;
  onClose: () => void;
  library: SetlistSong[];
  queue: SetlistSong[];
  queueLabel: string;
  currentSong: SetlistSong | null;
  currentQueueIndex: number;
  isDetour: boolean;
  source: ReaderSource;
  setlists: SetlistSummary[];
  loadSetlistSongs: (setlistId: string) => Promise<SetlistSong[]>;
  onPlaySource: (source: ReaderSource, startKey?: string | null) => void;
  onOpenSong: (song: SetlistSong) => void;
  onSelectQueueIndex: (index: number) => void;
  lens: ReaderLens;
  onLensChange: (lens: ReaderLens) => void;
  bands: ReadinessBand[];
  onBandsChange: (bands: ReadinessBand[]) => void;
  resource: ReaderResourceChoice;
  onResourceChange: (resource: ReaderResourceChoice) => void;
  isShuffled: boolean;
  onToggleShuffle: () => void;
  history: PlayedEntry[];
  keyPreference: 'sharps' | 'flats' | 'neutral';
}

const RESOURCE_LABEL: Record<ReaderResourceChoice, string> = {
  default: 'Auto',
  'force-pdf': 'All PDFs',
  'force-chords': 'All chords',
};

const setLabel = (group: number, names?: Record<string, string> | null) =>
  names?.[String(group)] || (group === 99 ? 'Spares' : `Set ${group}`);

const TABS: Array<{ id: BrowserTab; label: string; icon: React.ElementType }> = [
  { id: 'current', label: 'Now', icon: Play },
  { id: 'setlists', label: 'Setlists', icon: ListMusic },
  { id: 'library', label: 'Library', icon: Library },
  { id: 'played', label: 'Played', icon: History },
];

const SongRow: React.FC<{
  song: SetlistSong;
  onClick: () => void;
  isCurrent?: boolean;
  index?: number;
  badges?: React.ReactNode;
  keyPreference: 'sharps' | 'flats' | 'neutral';
}> = ({ song, onClick, isCurrent, index, badges, keyPreference }) => {
  const readiness = calculateReadiness(song);
  const key = song.targetKey || song.originalKey;
  return (
    <button
      type="button"
      onClick={onClick}
      data-current={isCurrent ? 'true' : undefined}
      className={cn(
        'flex min-h-[52px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors',
        isCurrent ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:bg-white/5 active:bg-white/10',
      )}
    >
      {typeof index === 'number' && (
        <span className={cn('w-6 shrink-0 text-right font-mono text-[11px] tabular-nums', isCurrent ? 'text-indigo-200' : 'text-slate-600')}>
          {index + 1}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className={cn('block truncate text-[15px] font-semibold leading-tight', isCurrent ? 'text-white' : 'text-slate-100')}>
          {song.name}
        </span>
        <span className={cn('mt-0.5 flex items-center gap-1.5 truncate text-xs', isCurrent ? 'text-indigo-200' : 'text-slate-500')}>
          <span className="truncate">{song.artist || 'Unknown artist'}</span>
          {badges}
        </span>
      </span>
      {key && key !== 'TBC' && (
        <span className={cn('shrink-0 font-mono text-xs', isCurrent ? 'text-indigo-100' : 'text-slate-500')}>
          {formatKey(key, keyPreference)}
        </span>
      )}
      <span
        className={cn(
          'shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[10px] tabular-nums',
          isCurrent ? 'bg-white/20 text-white' : readiness >= 90 ? 'bg-emerald-500/15 text-emerald-400' : 'bg-white/5 text-slate-500',
        )}
      >
        {readiness}%
      </span>
    </button>
  );
};

const Badge: React.FC<{ tone: 'amber' | 'slate' | 'indigo'; children: React.ReactNode }> = ({ tone, children }) => (
  <span
    className={cn(
      'shrink-0 rounded px-1 py-px text-[9px] font-bold uppercase tracking-wide',
      tone === 'amber' && 'bg-amber-500/15 text-amber-400',
      tone === 'slate' && 'bg-white/5 text-slate-400',
      tone === 'indigo' && 'bg-indigo-500/20 text-indigo-300',
    )}
  >
    {children}
  </span>
);

const ReaderBrowser: React.FC<ReaderBrowserProps> = (props) => {
  const {
    isOpen, tab, onTabChange, focusSearchToken, clearSearchToken, onClose, library, queue, queueLabel, currentSong,
    currentQueueIndex, isDetour, source, setlists, loadSetlistSongs, onPlaySource, onOpenSong,
    onSelectQueueIndex, lens, onLensChange, bands, onBandsChange, resource, onResourceChange, isShuffled, onToggleShuffle,
    history, keyPreference,
  } = props;

  // The panel remembers where you were (search, open setlist/set, scroll per
  // tab) across closing it and across reloads.
  const initialUi = useRef<BrowserUiState>(loadUi()).current;
  const [query, setQuery] = useState(initialUi.query);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [expandedSetlist, setExpandedSetlist] = useState<string | null>(
    initialUi.expandedSetlist ?? (source.kind === 'setlist' ? source.setlistId : null),
  );
  const [expandedSet, setExpandedSet] = useState<string | null>(initialUi.expandedSet);
  const scrollRef = useRef<Partial<Record<BrowserTab, number>>>(initialUi.scroll);
  const saveUi = () => {
    try {
      localStorage.setItem(UI_KEY, JSON.stringify({ query, expandedSetlist, expandedSet, scroll: scrollRef.current }));
    } catch { /* ignore */ }
  };
  useEffect(saveUi, [query, expandedSetlist, expandedSet]); // eslint-disable-line react-hooks/exhaustive-deps
  const [setlistSongs, setSetlistSongs] = useState<Record<string, SetlistSong[] | 'loading'>>({});
  const [copiedNight, setCopiedNight] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && focusSearchToken > 0) {
      // Wait for the slide-in so iOS actually raises the keyboard. Select the
      // last search so you can type straight over it.
      const t = window.setTimeout(() => { searchRef.current?.focus(); searchRef.current?.select(); }, 60);
      return () => window.clearTimeout(t);
    }
  }, [focusSearchToken, isOpen]);

  useEffect(() => { if (clearSearchToken > 0) setQuery(''); }, [clearSearchToken]);

  // Save scroll positions when the panel closes.
  useEffect(() => { if (!isOpen) saveUi(); }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reopen where you left off: restore the tab's scroll position, or, the
  // first time, bring the current song into view.
  useEffect(() => {
    if (!isOpen || query) return;
    const t = window.setTimeout(() => {
      const saved = scrollRef.current[tab];
      if (typeof saved === 'number' && listRef.current) listRef.current.scrollTop = saved;
      else listRef.current?.querySelector('[data-current="true"]')?.scrollIntoView({ block: 'center' });
    }, 60);
    return () => window.clearTimeout(t);
  }, [isOpen, tab, query]);

  useEffect(() => {
    if (!expandedSetlist || setlistSongs[expandedSetlist]) return;
    setSetlistSongs(prev => ({ ...prev, [expandedSetlist]: 'loading' }));
    loadSetlistSongs(expandedSetlist)
      .then(songs => setSetlistSongs(prev => ({ ...prev, [expandedSetlist]: songs })))
      .catch(() => setSetlistSongs(prev => ({ ...prev, [expandedSetlist]: [] })));
  }, [expandedSetlist, loadSetlistSongs, setlistSongs]);

  // Guardrails narrow the Library tab always, and the current list when it's a browsing list.
  const filtersApply = tab === 'library' || lensAppliesTo(source);
  const guardrailsActive = lens !== 'practice' && filtersApply;
  const bandsActive = bands.length > 0 && filtersApply;
  const toggleBand = (band: ReadinessBand) =>
    onBandsChange(bands.includes(band) ? bands.filter(b => b !== band) : [...bands, band].sort((a, b) => a - b) as ReadinessBand[]);
  const results = useMemo(() => searchLibrary(library, query), [library, query]);
  const resultGroups = useMemo(() => {
    const inList: SetlistSong[] = [];
    const elsewhere: SetlistSong[] = [];
    for (const song of results) {
      (findInQueue(queue, masterIdOf(song)) !== -1 ? inList : elsewhere).push(song);
    }
    return { inList, elsewhere };
  }, [results, queue]);

  const libraryList = useMemo(
    () => library.filter(s => passesFilters(s, lens, bands)),
    [library, lens, bands],
  );

  const nights = useMemo(() => groupHistoryByNight(history), [history]);

  const copyNight = async (night: string, entries: PlayedEntry[]) => {
    try {
      await navigator.clipboard.writeText(formatNightForCopy(night, entries));
      setCopiedNight(night);
      window.setTimeout(() => setCopiedNight(null), 2000);
    } catch {
      setCopiedNight(null);
    }
  };

  const searchBadges = (song: SetlistSong) => (
    <>
      {!isReadableChart(song) && <Badge tone="slate">No chart</Badge>}
      {lens !== 'practice' && !passesLens(song, lens) && <Badge tone="amber">Outside {LENS_LABELS[lens].short}</Badge>}
    </>
  );

  const renderSearch = () => (
    <div className="space-y-4 p-2">
      {results.length === 0 ? (
        <div className="px-4 py-10 text-center">
          <p className="text-sm text-slate-400">Nothing matches “{query}”.</p>
          <p className="mt-1 text-xs text-slate-600">Searched all {library.length} songs in your library.</p>
        </div>
      ) : (
        <>
          {resultGroups.inList.length > 0 && (
            <section>
              <h4 className="px-3 pb-1 text-[10px] font-bold uppercase tracking-widest text-indigo-400">In {queueLabel}</h4>
              {resultGroups.inList.map(song => (
                <SongRow key={song.id} song={song} keyPreference={keyPreference} isCurrent={currentSong ? masterIdOf(currentSong) === song.id : false}
                  onClick={() => { onOpenSong(song); onClose(); }} />
              ))}
            </section>
          )}
          {resultGroups.elsewhere.length > 0 && (
            <section>
              <h4 className="px-3 pb-1 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                {resultGroups.inList.length > 0 ? 'Rest of library' : 'Library'} · opens as a request, Back returns you
              </h4>
              {resultGroups.elsewhere.map(song => (
                <SongRow key={song.id} song={song} keyPreference={keyPreference} badges={searchBadges(song)}
                  isCurrent={currentSong ? masterIdOf(currentSong) === song.id : false}
                  onClick={() => { onOpenSong(song); onClose(); }} />
              ))}
            </section>
          )}
        </>
      )}
    </div>
  );

  const renderCurrent = () => {
    let lastGroup: number | undefined;
    const showGroups = source.kind === 'setlist' && !isShuffled;
    return (
      <div className="p-2">
        <div className="flex items-center gap-2 px-2 pb-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-white">{queueLabel}</p>
            <p className="text-xs text-slate-500">
              {queue.length} song{queue.length === 1 ? '' : 's'}
              {isShuffled && ' · shuffled'}
              {lensAppliesTo(source) && lens !== 'practice' && ` · ${LENS_LABELS[lens].short} only`}
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleShuffle}
            aria-pressed={isShuffled}
            className={cn(
              'inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition-colors',
              isShuffled ? 'bg-indigo-600 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/10',
            )}
          >
            <Shuffle className="h-4 w-4" /> {isShuffled ? 'Shuffled' : 'Shuffle'}
          </button>
        </div>
        {isDetour && currentSong && (
          <div className="mx-2 mb-2 flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            <CornerUpLeft className="h-4 w-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate">Showing request “{currentSong.name}” (not in this list)</span>
          </div>
        )}
        {queue.length === 0 && (
          <p className="px-4 py-10 text-center text-sm text-slate-500">
            No songs here.{guardrailsActive ? ' Your guardrails may be hiding them — switch to All songs in the Library tab.' : ''}
          </p>
        )}
        {queue.map((song, i) => {
          const header = showGroups && song.set_group !== lastGroup ? (
            <h4 key={`g-${song.set_group}-${i}`} className="px-3 pb-1 pt-3 text-[10px] font-bold uppercase tracking-widest text-slate-500">
              {setLabel(song.set_group || 1, setlists.find(s => source.kind === 'setlist' && s.id === source.setlistId)?.set_names)}
            </h4>
          ) : null;
          lastGroup = song.set_group;
          return (
            <React.Fragment key={song.id}>
              {header}
              <SongRow song={song} index={i} keyPreference={keyPreference} isCurrent={i === currentQueueIndex}
                badges={!isReadableChart(song) ? <Badge tone="slate">No chart</Badge> : undefined}
                onClick={() => { onSelectQueueIndex(i); onClose(); }} />
            </React.Fragment>
          );
        })}
      </div>
    );
  };

  const renderSetlists = () => (
    <div className="space-y-1 p-2">
      {setlists.length === 0 && <p className="px-4 py-10 text-center text-sm text-slate-500">No setlists yet. Build gigs in the dashboard.</p>}
      {setlists.map(setlist => {
        const isExpanded = expandedSetlist === setlist.id;
        const songs = setlistSongs[setlist.id];
        const isActive = source.kind === 'setlist' && source.setlistId === setlist.id;
        const groups = Array.isArray(songs)
          ? Array.from(new Set(songs.map(s => s.set_group || 1))).sort((a, b) => a - b)
          : [];
        return (
          <div key={setlist.id} className={cn('rounded-xl', isExpanded && 'bg-white/[0.03]')}>
            <button
              type="button"
              onClick={() => setExpandedSetlist(isExpanded ? null : setlist.id)}
              className="flex min-h-[52px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-white/5"
            >
              {isExpanded ? <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" /> : <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold text-slate-100">{setlist.name}</span>
                {setlist.created_at && (
                  <span className="text-xs text-slate-500">{new Date(setlist.created_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                )}
              </span>
              {isActive && <Badge tone="indigo">Open</Badge>}
            </button>
            {isExpanded && (
              <div className="pb-2 pl-4 pr-1">
                {songs === 'loading' || songs === undefined ? (
                  <div className="flex items-center gap-2 px-3 py-3 text-xs text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</div>
                ) : songs.length === 0 ? (
                  <p className="px-3 py-3 text-xs text-slate-500">This setlist is empty.</p>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => { onPlaySource({ kind: 'setlist', setlistId: setlist.id, setGroup: null }); onClose(); }}
                      className="mb-1 flex min-h-11 w-full items-center gap-2 rounded-xl bg-indigo-600/15 px-3 text-left text-sm font-semibold text-indigo-300 hover:bg-indigo-600/25"
                    >
                      <Play className="h-4 w-4" /> Whole gig <span className="ml-auto text-xs text-indigo-400/70">{songs.length} songs</span>
                    </button>
                    {groups.map(group => {
                      const groupSongs = songs.filter(s => (s.set_group || 1) === group);
                      const setKey = `${setlist.id}:${group}`;
                      const setOpen = expandedSet === setKey;
                      const isActiveSet = isActive && source.kind === 'setlist' && source.setGroup === group;
                      return (
                        <div key={group}>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setExpandedSet(setOpen ? null : setKey)}
                              className="flex min-h-11 flex-1 items-center gap-2 rounded-xl px-3 text-left text-sm text-slate-300 hover:bg-white/5"
                            >
                              {setOpen ? <ChevronDown className="h-3.5 w-3.5 text-slate-500" /> : <ChevronRight className="h-3.5 w-3.5 text-slate-500" />}
                              <span className="font-semibold">{setLabel(group, setlist.set_names)}</span>
                              <span className="text-xs text-slate-500">{groupSongs.length}</span>
                              {isActiveSet && <Badge tone="indigo">Open</Badge>}
                            </button>
                            <button
                              type="button"
                              onClick={() => { onPlaySource({ kind: 'setlist', setlistId: setlist.id, setGroup: group }); onClose(); }}
                              className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-white/5 px-3 text-xs font-semibold text-slate-200 hover:bg-white/10"
                              aria-label={`Play ${setLabel(group, setlist.set_names)}`}
                            >
                              <Play className="h-3.5 w-3.5" /> Play
                            </button>
                          </div>
                          {setOpen && groupSongs.map((song, i) => (
                            <SongRow key={song.id} song={song} index={i} keyPreference={keyPreference}
                              isCurrent={currentSong?.id === song.id}
                              onClick={() => { onPlaySource({ kind: 'setlist', setlistId: setlist.id, setGroup: group }, song.id); onClose(); }} />
                          ))}
                        </div>
                      );
                    })}
                  </>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  const renderLibrary = () => (
    <div className="p-2">
      <div className="px-2 pb-2">
        <p className="mb-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-500">Guardrails</p>
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-white/5 p-1" role="radiogroup" aria-label="Library guardrails">
          {(['practice', 'preferred', 'live'] as const).map(l => (
            <button
              key={l}
              type="button"
              role="radio"
              aria-checked={lens === l}
              onClick={() => onLensChange(l)}
              title={LENS_LABELS[l].hint}
              className={cn('min-h-10 rounded-lg text-xs font-semibold transition-colors', lens === l ? 'bg-white/15 text-white' : 'text-slate-400 hover:text-white')}
            >
              {LENS_LABELS[l].short}
            </button>
          ))}
        </div>
        <p className="mt-1.5 text-xs text-slate-500">{LENS_LABELS[lens].hint}</p>
        <p className="mb-1.5 mt-3 text-[10px] font-bold uppercase tracking-widest text-slate-500">Readiness <span className="normal-case tracking-normal text-slate-600">(pick any; none = all)</span></p>
        <div className="grid grid-cols-4 gap-1 rounded-xl bg-white/5 p-1" role="group" aria-label="Readiness bands">
          {READINESS_BANDS.map(band => (
            <button
              key={band}
              type="button"
              aria-pressed={bands.includes(band)}
              onClick={() => toggleBand(band)}
              className={cn('min-h-10 rounded-lg font-mono text-xs font-semibold tabular-nums transition-colors', bands.includes(band) ? 'bg-amber-500/25 text-amber-200' : 'text-slate-400 hover:text-white')}
            >
              {bandLabel(band)}
            </button>
          ))}
        </div>
        <p className="mt-1.5 text-xs text-slate-500">Search always looks through everything.</p>
        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={() => { onPlaySource({ kind: 'library' }); onClose(); }}
            className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 text-xs font-semibold text-white hover:bg-indigo-500"
          >
            <Play className="h-4 w-4" /> Read through {libraryList.length} songs
          </button>
        </div>
      </div>
      {libraryList.map(song => (
        <SongRow key={song.id} song={song} keyPreference={keyPreference}
          isCurrent={currentSong ? masterIdOf(currentSong) === song.id : false}
          badges={!isReadableChart(song) ? <Badge tone="slate">No chart</Badge> : undefined}
          onClick={() => { onOpenSong(song); onClose(); }} />
      ))}
    </div>
  );

  const renderPlayed = () => (
    <div className="space-y-4 p-2">
      <p className="px-3 text-xs text-slate-500">Songs you stayed on for 20+ seconds are logged here automatically, so you can see what you played tonight.</p>
      {nights.length === 0 && <p className="px-4 py-8 text-center text-sm text-slate-500">Nothing logged yet.</p>}
      {nights.slice(0, 14).map(({ night, entries }) => (
        <section key={night}>
          <div className="flex items-center gap-2 px-3 pb-1">
            <h4 className="flex-1 text-[10px] font-bold uppercase tracking-widest text-slate-400">
              {new Date(`${night}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} · {entries.length} songs
            </h4>
            <button
              type="button"
              onClick={() => copyNight(night, entries)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-white/5 px-2.5 text-xs text-slate-300 hover:bg-white/10"
            >
              {copiedNight === night ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedNight === night ? 'Copied' : 'Copy list'}
            </button>
          </div>
          {entries.map((entry, i) => {
            const song = library.find(s => s.id === entry.masterId);
            return (
              <button
                key={`${entry.masterId}-${entry.at}`}
                type="button"
                disabled={!song}
                onClick={() => { if (song) { onOpenSong(song); onClose(); } }}
                className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm text-slate-300 hover:bg-white/5 disabled:opacity-50"
              >
                <span className="w-6 text-right font-mono text-[11px] text-slate-600">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate">{entry.title}<span className="text-slate-500">{entry.artist ? ` · ${entry.artist}` : ''}</span></span>
                <span className="font-mono text-[11px] text-slate-500">{new Date(entry.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
              </button>
            );
          })}
        </section>
      ))}
    </div>
  );

  const showResults = query.trim().length > 0;

  return (
    <>
      <button
        type="button"
        aria-label="Close song browser"
        tabIndex={isOpen ? 0 : -1}
        onClick={onClose}
        className={cn('fixed inset-0 z-[60] bg-black/50 backdrop-blur-[2px] transition-opacity', isOpen ? 'opacity-100' : 'pointer-events-none opacity-0')}
      />
      <aside
        ref={(el) => { if (el) el.inert = !isOpen; }}
        aria-hidden={!isOpen}
        aria-label="Song browser"
        className={cn(
          'fixed bottom-0 left-0 top-0 z-[61] flex w-full max-w-[440px] flex-col border-r border-white/10 bg-slate-950 text-white shadow-2xl transition-transform duration-200 ease-out',
          isOpen ? 'translate-x-0' : '-translate-x-full',
        )}
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); if (query) setQuery(''); else onClose(); } }}
      >
        {/* Search: always searches the whole library. Active filters show as chips you can tap off. */}
        <div className="shrink-0 border-b border-white/10 p-3">
          <div className="flex items-center gap-2">
            <div className="flex min-h-12 min-w-0 flex-1 flex-wrap items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 focus-within:border-indigo-500/60">
              <Search className="h-4 w-4 shrink-0 text-slate-500" />
              {guardrailsActive && !showResults && (
                <button
                  type="button"
                  onClick={() => onLensChange('practice')}
                  className="inline-flex h-7 items-center gap-1 rounded-full bg-amber-500/20 pl-2.5 pr-1.5 text-xs font-semibold text-amber-300"
                  aria-label={`Remove filter: ${LENS_LABELS[lens].long}`}
                  title="Tap to show all songs"
                >
                  {LENS_LABELS[lens].short} <X className="h-3.5 w-3.5" />
                </button>
              )}
              {bandsActive && !showResults && bands.map(band => (
                <button
                  key={band}
                  type="button"
                  onClick={() => toggleBand(band)}
                  className="inline-flex h-7 items-center gap-1 rounded-full bg-amber-500/20 pl-2.5 pr-1.5 font-mono text-xs font-semibold text-amber-300"
                  aria-label={`Remove readiness filter ${bandLabel(band)}`}
                >
                  {bandLabel(band)} <X className="h-3.5 w-3.5" />
                </button>
              ))}
              {resource !== 'default' && (
                <button
                  type="button"
                  onClick={() => onResourceChange('default')}
                  className="inline-flex h-7 items-center gap-1 rounded-full bg-indigo-500/20 pl-2.5 pr-1.5 text-xs font-semibold text-indigo-300"
                  aria-label={`Remove chart override: ${RESOURCE_LABEL[resource]}`}
                >
                  {resource === 'force-pdf' ? <FileText className="h-3 w-3" /> : <SlidersHorizontal className="h-3 w-3" />}
                  {RESOURCE_LABEL[resource]} <X className="h-3.5 w-3.5" />
                </button>
              )}
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search every song…"
                aria-label="Search every song in your library"
                enterKeyHint="search"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && results[0]) { onOpenSong(results[0]); onClose(); }
                }}
                className="h-8 min-w-[8rem] flex-1 bg-transparent text-base text-white placeholder:text-slate-500 focus:outline-none"
              />
              {query && (
                <button type="button" onClick={() => { setQuery(''); searchRef.current?.focus(); }} className="rounded-md p-1 text-slate-400 hover:text-white" aria-label="Clear search">
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <button type="button" onClick={onClose} className="h-12 shrink-0 rounded-xl px-3 text-sm font-semibold text-slate-300 hover:bg-white/5">
              Done
            </button>
          </div>
          {showResults && guardrailsActive && (
            <p className="mt-1.5 px-1 text-[11px] text-slate-500">Searching everything — “{LENS_LABELS[lens].short}” guardrail doesn’t hide search results.</p>
          )}
          {!showResults && (
            <div className="mt-3 grid grid-cols-4 gap-1 rounded-xl bg-white/5 p-1" role="tablist">
              {TABS.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={tab === id}
                  onClick={() => onTabChange(id)}
                  className={cn(
                    'flex min-h-10 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors',
                    tab === id ? 'bg-white/15 text-white' : 'text-slate-400 hover:text-white',
                  )}
                >
                  <Icon className="h-3.5 w-3.5" /> {label}
                </button>
              ))}
            </div>
          )}
          {!showResults && (
            <div className="mt-2 flex items-center gap-2">
              <span className="shrink-0 text-[10px] font-bold uppercase tracking-widest text-slate-500">Show charts</span>
              <div className="grid flex-1 grid-cols-3 gap-1 rounded-xl bg-white/5 p-1" role="radiogroup" aria-label="Which chart to show for every song">
                {(['default', 'force-pdf', 'force-chords'] as const).map(r => (
                  <button
                    key={r}
                    type="button"
                    role="radio"
                    aria-checked={resource === r}
                    onClick={() => onResourceChange(r)}
                    title={r === 'default' ? "Each song's preferred chart" : r === 'force-pdf' ? 'Every song shows its PDF score / lead sheet' : 'Every song shows its chord chart'}
                    className={cn('min-h-9 rounded-lg text-xs font-semibold transition-colors', resource === r ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white')}
                  >
                    {RESOURCE_LABEL[r]}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        <div
          ref={listRef}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
          style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
          onScroll={(e) => { if (!query) scrollRef.current = { ...scrollRef.current, [tab]: e.currentTarget.scrollTop }; }}
        >
          {showResults ? renderSearch()
            : tab === 'current' ? renderCurrent()
            : tab === 'setlists' ? renderSetlists()
            : tab === 'library' ? renderLibrary()
            : renderPlayed()}
        </div>
      </aside>
    </>
  );
};

export default ReaderBrowser;

