"use client";

import React, { useRef } from 'react';
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuPortal,
  DropdownMenuLabel, DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { cn } from '@/lib/utils';
import { formatKey, ALL_KEYS_SHARP, ALL_KEYS_FLAT } from '@/utils/keyUtils';
import {
  ArrowLeft, Search, Minus, Plus, FileText, Headphones, Ruler, Edit3, Trash2, MoreHorizontal, Settings2,
  Shuffle, Frown, Meh, Smile, SlidersHorizontal, Play, Pause, ListMusic, Library, Undo2, CornerUpLeft,
  Hand, Check, Home, Menu,
} from 'lucide-react';
import { SetlistSong } from '@/components/SetlistManager';
import { KeyPreference } from '@/hooks/use-settings';
import { getReadinessPresentation } from '@/utils/readinessUi';
import type { BrowserTab, ReaderResourceChoice } from '@/components/reader/ReaderBrowser';

interface SheetReaderHeaderProps {
  currentSong: SetlistSong | null;
  isLoading: boolean;
  /** "3 of 16" style position, or null while on a request/detour. */
  position: { index: number; total: number } | null;
  queueLabel: string;
  isShuffled: boolean;
  detourReturnName?: string | null;
  onReturnFromDetour: () => void;
  onOpenBrowser: (tab: BrowserTab | 'search' | 'resume') => void;
  onClose: () => void;
  onOpenReadinessWizard: () => void;
  keyPreference: KeyPreference;
  readerKeyPreference: 'sharps' | 'flats';
  effectiveTargetKey: string;
  pitch: number;
  setPitch: (pitch: number) => void;
  onUpdateKey: (newTargetKey: string) => void;
  readiness?: number;
  isPlaying: boolean;
  onTogglePlayback: () => void;
  isAudioPlayerVisible: boolean;
  onToggleAudioPlayer: () => void;
  onToggleShuffle: () => void;
  onComfortRate: (level: 'sad' | 'mid' | 'happy') => void;
  readerResource: ReaderResourceChoice;
  onReaderResourceChange: (resource: ReaderResourceChoice) => void;
  tapZonesEnabled: boolean;
  onToggleTapZones: () => void;
  undoLabel?: string | null;
  onUndo: () => void;
  readerIsHome: boolean;
  onToggleReaderIsHome: () => void;
  hasPdf: boolean;
  onAddLink: () => void;
  onToggleLinkEditMode: () => void;
  onOpenLinkSizeModal: () => void;
  isEditingLinksMode: boolean;
}

const iconBtn = "inline-flex h-12 min-w-12 items-center justify-center gap-2 rounded-xl px-3 text-slate-300 transition-colors hover:bg-white/10 active:bg-white/15";
const item = "min-h-12 rounded-lg gap-3 text-sm";

const SheetReaderHeader: React.FC<SheetReaderHeaderProps> = (p) => {
  const displayKey = p.effectiveTargetKey ? formatKey(p.effectiveTargetKey, p.readerKeyPreference) : null;
  const keysToUse = p.readerKeyPreference === 'sharps' ? ALL_KEYS_SHARP : ALL_KEYS_FLAT;
  const activeKeyItemRef = useRef<HTMLDivElement>(null);
  const readiness = typeof p.readiness === 'number' ? getReadinessPresentation(p.readiness) : null;

  return (
    <header
      className="fixed inset-x-0 top-0 z-50 border-b border-white/10 bg-slate-950/95 backdrop-blur-xl"
      style={{ paddingTop: 'env(safe-area-inset-top)' }}
    >
      <div className="flex h-16 items-center gap-2 px-2 md:px-3" style={{ paddingLeft: 'max(0.5rem, env(safe-area-inset-left))', paddingRight: 'max(0.5rem, env(safe-area-inset-right))' }}>
        {/* Left: ForScore-style navigation */}
        <nav className="flex shrink-0 items-center gap-1" aria-label="Reader navigation">
          <button type="button" onClick={() => p.onOpenBrowser('resume')} className={iconBtn} aria-label="Menu" title="Menu: reopens where you left off">
            <Menu className="h-5 w-5" />
          </button>
          <button type="button" onClick={() => p.onOpenBrowser('setlists')} className={cn(iconBtn, "hidden sm:inline-flex")} aria-label="Setlists" title="Setlists">
            <ListMusic className="h-5 w-5" /><span className="hidden text-sm font-semibold xl:inline">Setlists</span>
          </button>
          <button type="button" onClick={() => p.onOpenBrowser('library')} className={cn(iconBtn, "hidden sm:inline-flex")} aria-label="Library" title="Library">
            <Library className="h-5 w-5" /><span className="hidden text-sm font-semibold xl:inline">Library</span>
          </button>
          <button type="button" onClick={() => p.onOpenBrowser('search')} className={iconBtn} aria-label="Search all songs" title="Search all songs ( / )">
            <Search className="h-5 w-5" /><span className="hidden text-sm font-semibold xl:inline">Search</span>
          </button>
          {p.detourReturnName && (
            <button
              type="button"
              onClick={p.onReturnFromDetour}
              className="ml-1 inline-flex h-11 max-w-[14rem] items-center gap-1.5 rounded-full bg-amber-500 px-3 text-sm font-semibold text-slate-950 shadow-lg active:scale-95"
              title={`Back to ${p.detourReturnName}`}
            >
              <CornerUpLeft className="h-4 w-4 shrink-0" />
              <span className="truncate">Back to {p.detourReturnName}</span>
            </button>
          )}
        </nav>

        {/* Centre: the song and where you are */}
        <div className="flex min-w-0 flex-1 flex-col items-center justify-center px-1">
          {p.isLoading ? (
            <Skeleton className="h-6 w-40 rounded-lg bg-white/10" />
          ) : p.currentSong ? (
            <>
              <button
                type="button"
                onClick={p.onOpenReadinessWizard}
                className="max-w-full truncate rounded-lg px-1 text-base font-bold leading-tight text-white md:text-lg"
                aria-label={`${p.currentSong.name}. Open song details`}
              >
                {p.currentSong.name}
              </button>
              <button
                type="button"
                onClick={() => p.onOpenBrowser('current')}
                className="flex max-w-full items-center gap-1.5 truncate px-1 text-xs text-slate-400"
                aria-label="Show the current list"
              >
                {p.position ? (
                  <span className="shrink-0 font-mono tabular-nums text-slate-300">{p.position.index + 1}/{p.position.total}</span>
                ) : (
                  <span className="shrink-0 font-semibold text-amber-400">Request</span>
                )}
                <span className="truncate">· {p.queueLabel}</span>
                {p.isShuffled && <Shuffle className="h-3 w-3 shrink-0 text-indigo-400" aria-label="Shuffled" />}
                {p.currentSong.artist && <span className="hidden truncate text-slate-500 lg:inline">· {p.currentSong.artist}</span>}
              </button>
            </>
          ) : (
            <p className="text-sm text-slate-500">No song selected</p>
          )}
        </div>

        {/* Right: gig controls */}
        <div className="flex shrink-0 items-center gap-1">
          {p.undoLabel && (
            <button type="button" onClick={p.onUndo} className={iconBtn} aria-label={`Undo ${p.undoLabel}`} title={`Undo ${p.undoLabel} (⌘Z)`}>
              <Undo2 className="h-5 w-5" /><span className="hidden text-sm xl:inline">Undo</span>
            </button>
          )}

          {p.currentSong && (
            <div className="hidden items-center rounded-xl border border-white/10 bg-white/5 lg:flex">
              <button type="button" onClick={() => p.setPitch(p.pitch - 1)} className="flex h-11 w-11 items-center justify-center rounded-l-xl text-slate-300 hover:bg-white/10" aria-label="Down a semitone">
                <Minus className="h-4 w-4" />
              </button>
              <DropdownMenu onOpenChange={(open) => { if (open) setTimeout(() => activeKeyItemRef.current?.scrollIntoView({ block: 'center' }), 80); }}>
                <DropdownMenuTrigger asChild>
                  <button type="button" className="h-11 min-w-[3.5rem] px-2 font-mono text-base font-bold text-indigo-300" aria-label={`Stage key ${displayKey || 'not set'}. Change key`}>
                    {displayKey || '--'}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuPortal>
                  <DropdownMenuContent align="end" className="z-[300] max-h-80 overflow-y-auto border-white/10 bg-slate-900 text-white">
                    {keysToUse.map((k) => (
                      <DropdownMenuItem key={k} onSelect={() => p.onUpdateKey(k)} ref={k === displayKey ? activeKeyItemRef : null}
                        className={cn("min-h-11 cursor-pointer font-mono font-bold", k === displayKey && "bg-indigo-600 text-white")}>
                        {k}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenuPortal>
              </DropdownMenu>
              <button type="button" onClick={() => p.setPitch(p.pitch + 1)} className="flex h-11 w-11 items-center justify-center rounded-r-xl text-slate-300 hover:bg-white/10" aria-label="Up a semitone">
                <Plus className="h-4 w-4" />
              </button>
            </div>
          )}

          {p.currentSong && (
            <div className="hidden items-center gap-0.5 xl:flex" role="group" aria-label="Rate this song">
              <button type="button" onClick={() => p.onComfortRate('sad')} className="flex h-11 w-11 items-center justify-center rounded-xl text-red-400 hover:bg-red-500/15" aria-label="Not ready" title="Not ready (1)"><Frown className="h-5 w-5" /></button>
              <button type="button" onClick={() => p.onComfortRate('mid')} className="flex h-11 w-11 items-center justify-center rounded-xl text-amber-400 hover:bg-amber-500/15" aria-label="Unsure" title="Unsure (2)"><Meh className="h-5 w-5" /></button>
              <button type="button" onClick={() => p.onComfortRate('happy')} className="flex h-11 w-11 items-center justify-center rounded-xl text-emerald-400 hover:bg-emerald-500/15" aria-label="Can sing" title="Can sing (3)"><Smile className="h-5 w-5" /></button>
            </div>
          )}

          {p.currentSong && (
            <button
              type="button"
              onClick={p.onTogglePlayback}
              className={cn("inline-flex h-12 w-12 items-center justify-center rounded-xl text-white", p.isPlaying ? "bg-red-600" : "bg-emerald-600")}
              aria-label={p.isPlaying ? 'Pause audio' : 'Play audio'}
            >
              {p.isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
            </button>
          )}

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className={iconBtn} aria-label="More reader options">
                <MoreHorizontal className="h-5 w-5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuPortal>
              <DropdownMenuContent align="end" className="z-[300] max-h-[80vh] w-72 overflow-y-auto rounded-xl border-white/10 bg-slate-950 p-2 text-white">
                {p.currentSong && (
                  <>
                    <DropdownMenuItem onClick={p.onOpenReadinessWizard} className={item}>
                      <Settings2 className="h-4 w-4 text-indigo-400" /> Song details & readiness
                      {readiness && <span className="ml-auto font-mono text-xs text-slate-400">{readiness.score}%</span>}
                    </DropdownMenuItem>
                    <div className="lg:hidden">
                      <DropdownMenuSeparator className="bg-white/5" />
                      <DropdownMenuLabel className="text-[10px] uppercase tracking-widest text-slate-500">Stage key · {displayKey || '--'}</DropdownMenuLabel>
                      <div className="flex items-center gap-1 px-1 pb-1">
                        <button type="button" onClick={() => p.setPitch(p.pitch - 1)} className="flex h-11 w-11 items-center justify-center rounded-lg bg-white/5" aria-label="Down a semitone"><Minus className="h-4 w-4" /></button>
                        <span className="flex-1 text-center font-mono text-base font-bold text-indigo-300">{displayKey || '--'}</span>
                        <button type="button" onClick={() => p.setPitch(p.pitch + 1)} className="flex h-11 w-11 items-center justify-center rounded-lg bg-white/5" aria-label="Up a semitone"><Plus className="h-4 w-4" /></button>
                      </div>
                    </div>
                    <div className="xl:hidden">
                      <DropdownMenuSeparator className="bg-white/5" />
                      <DropdownMenuLabel className="text-[10px] uppercase tracking-widest text-slate-500">Rate this song</DropdownMenuLabel>
                      <div className="grid grid-cols-3 gap-1 px-1 pb-1">
                        <button type="button" onClick={() => p.onComfortRate('sad')} className="flex h-11 items-center justify-center rounded-lg bg-white/5 text-red-400" aria-label="Not ready"><Frown className="h-5 w-5" /></button>
                        <button type="button" onClick={() => p.onComfortRate('mid')} className="flex h-11 items-center justify-center rounded-lg bg-white/5 text-amber-400" aria-label="Unsure"><Meh className="h-5 w-5" /></button>
                        <button type="button" onClick={() => p.onComfortRate('happy')} className="flex h-11 items-center justify-center rounded-lg bg-white/5 text-emerald-400" aria-label="Can sing"><Smile className="h-5 w-5" /></button>
                      </div>
                    </div>
                  </>
                )}
                <DropdownMenuSeparator className="bg-white/5" />
                <DropdownMenuItem onClick={p.onToggleShuffle} className={item}>
                  <Shuffle className="h-4 w-4 text-indigo-400" /> {p.isShuffled ? 'Unshuffle (original order)' : 'Shuffle this list'}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={p.onToggleTapZones} className={item}>
                  <Hand className="h-4 w-4 text-indigo-400" /> Tap page edges to turn
                  {p.tapZonesEnabled && <Check className="ml-auto h-4 w-4 text-emerald-400" />}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={p.onToggleReaderIsHome} className={item}>
                  <Home className="h-4 w-4 text-indigo-400" /> Open the app in the reader
                  {p.readerIsHome && <Check className="ml-auto h-4 w-4 text-emerald-400" />}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={p.onToggleAudioPlayer} className={item}>
                  <Headphones className="h-4 w-4 text-indigo-400" /> {p.isAudioPlayerVisible ? 'Hide' : 'Show'} audio player
                </DropdownMenuItem>
                <DropdownMenuSeparator className="bg-white/5" />
                <DropdownMenuLabel className="text-[10px] uppercase tracking-widest text-slate-500">Chart to show</DropdownMenuLabel>
                {([
                  { value: 'default', label: "Auto (each song's preferred)", icon: SlidersHorizontal },
                  { value: 'force-pdf', label: 'All songs as PDFs', icon: FileText },
                  { value: 'force-chords', label: 'All songs as chord charts', icon: ListMusic },
                ] as const).map(({ value, label, icon: Icon }) => (
                  <DropdownMenuItem key={value} onClick={() => p.onReaderResourceChange(value)} className={item}>
                    <Icon className="h-4 w-4 text-indigo-400" /> {label}
                    {p.readerResource === value && <Check className="ml-auto h-4 w-4 text-emerald-400" />}
                  </DropdownMenuItem>
                ))}
                {p.hasPdf && (
                  <>
                    <DropdownMenuSeparator className="bg-white/5" />
                    <DropdownMenuLabel className="text-[10px] uppercase tracking-widest text-slate-500">Page links</DropdownMenuLabel>
                    <DropdownMenuItem onClick={p.onAddLink} className={item}><Plus className="h-4 w-4 text-indigo-400" /> Add link</DropdownMenuItem>
                    <DropdownMenuItem onClick={p.onToggleLinkEditMode} className={item}>
                      {p.isEditingLinksMode ? <Trash2 className="h-4 w-4 text-red-400" /> : <Edit3 className="h-4 w-4 text-indigo-400" />}
                      {p.isEditingLinksMode ? 'Done editing links' : 'Edit links'}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={p.onOpenLinkSizeModal} className={item}><Ruler className="h-4 w-4 text-indigo-400" /> Link size</DropdownMenuItem>
                  </>
                )}
                <DropdownMenuSeparator className="bg-white/5" />
                <DropdownMenuItem onClick={p.onClose} className={item}>
                  <ArrowLeft className="h-4 w-4 text-slate-400" /> Back to studio (prep & admin)
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenuPortal>
          </DropdownMenu>
        </div>
      </div>
    </header>
  );
};

export default SheetReaderHeader;
