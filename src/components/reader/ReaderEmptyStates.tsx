"use client";

/**
 * Full-screen and in-stage empty/error states for the sheet reader.
 * Extracted from SheetReaderMode (a ~1,180-line component) so the reader's
 * scroll/paging logic and its presentation states can be read separately.
 * All of these are deliberately dark: the reader is a stage surface that
 * stays dark regardless of the app theme.
 */
import React from 'react';
import { AlertTriangle, FileText, Loader2, SlidersHorizontal, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export const ReaderLoadingScreen: React.FC = () => (
  <div className="flex h-[100dvh] items-center justify-center bg-slate-950">
    <Loader2 className="h-12 w-12 animate-spin text-indigo-500" />
  </div>
);

export const ReaderLoadError: React.FC<{
  message: string;
  onRetry: () => void;
  onBack: () => void;
}> = ({ message, onRetry, onBack }) => (
  <div className="flex h-[100dvh] w-screen items-center justify-center bg-slate-950 p-6 text-white">
    <div className="w-full max-w-md rounded-3xl border border-red-500/20 bg-slate-900 p-8 text-center shadow-2xl">
      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-red-500/10 text-red-400"><AlertTriangle className="h-7 w-7" /></div>
      <h2 className="text-lg font-bold">Couldn't load your songs</h2>
      <p className="mt-2 text-sm leading-relaxed text-slate-400">{message}</p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <Button onClick={onRetry} className="h-12 rounded-xl bg-indigo-600 px-5 text-sm font-semibold text-white hover:bg-indigo-500">Try again</Button>
        <Button variant="outline" onClick={onBack} className="h-12 rounded-xl border-white/10 bg-slate-800 px-5 text-sm font-semibold text-slate-200">Back to studio</Button>
      </div>
    </div>
  </div>
);

/** Song is readable only via the chart it doesn't have yet. */
export const NoChartCard: React.FC<{
  songName: string;
  songArtist?: string;
  isDetour: boolean;
  queueSongName?: string;
  onReturnFromDetour: () => void;
  onNext: () => void;
  onSongDetails: () => void;
}> = ({ songName, songArtist, isDetour, queueSongName, onReturnFromDetour, onNext, onSongDetails }) => (
  <div className="w-full max-w-md space-y-5 rounded-3xl border border-amber-500/30 bg-slate-900/90 p-8 text-center shadow-2xl" data-no-tap>
    <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-500/20 text-amber-400"><Sparkles className="h-8 w-8" /></div>
    <div>
      <h3 className="text-xl font-bold text-white">{songName}</h3>
      <p className="mt-1 text-sm text-slate-400">{songArtist}</p>
      <p className="mt-3 text-sm leading-relaxed text-slate-400">No chart attached yet. Wing it, or add one later in the studio.</p>
    </div>
    <div className="flex flex-wrap items-center justify-center gap-3">
      {isDetour ? (
        <Button onClick={onReturnFromDetour} className="h-12 rounded-xl bg-indigo-600 px-6 text-sm font-semibold text-white hover:bg-indigo-500">Back to {queueSongName || 'list'}</Button>
      ) : (
        <Button onClick={onNext} className="h-12 rounded-xl bg-indigo-600 px-6 text-sm font-semibold text-white hover:bg-indigo-500">Next song</Button>
      )}
      <Button variant="outline" onClick={onSongDetails} className="h-12 rounded-xl border-white/10 bg-slate-800 px-6 text-sm font-semibold text-slate-300">Song details</Button>
    </div>
  </div>
);

/** PDF/chords view with no chart linked, or a chart that failed to load. */
export const ChartUnavailableCard: React.FC<{
  chartError: boolean;
  onRetry: () => void;
  onNext: () => void;
}> = ({ chartError, onRetry, onNext }) => (
  <div className="w-full max-w-md rounded-3xl border border-white/10 bg-slate-900/90 p-8 text-center shadow-2xl" data-no-tap>
    <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-700/40 text-slate-300"><FileText className="h-7 w-7" /></div>
    <h3 className="text-base font-bold text-white">{chartError ? 'Couldn’t load this chart' : 'No chart linked'}</h3>
    <p className="mt-2 text-sm leading-relaxed text-slate-400">
      {chartError ? 'The PDF may be unavailable (check the wifi) or the link may be broken.' : 'Attach a score or lead sheet in the studio to see it here.'}
    </p>
    <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
      {chartError && (
        <Button onClick={onRetry} className="h-12 rounded-xl bg-indigo-600 px-5 text-sm font-semibold text-white hover:bg-indigo-500">Retry</Button>
      )}
      <Button variant="outline" onClick={onNext} className="h-12 rounded-xl border-white/10 bg-slate-800 px-5 text-sm font-semibold text-slate-200">Next song</Button>
    </div>
  </div>
);

/** No song to show: empty list, or guardrail filters hiding everything. */
export const EmptyListCard: React.FC<{
  title: string;
  message: string;
  showClearFilters: boolean;
  onClearFilters: () => void;
  onOpenSetlists: () => void;
  onOpenSearch: () => void;
}> = ({ title, message, showClearFilters, onClearFilters, onOpenSetlists, onOpenSearch }) => (
  <div className="w-full max-w-md space-y-5 rounded-3xl border border-white/10 bg-slate-900/90 p-8 text-center shadow-2xl" data-no-tap>
    <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-indigo-500/20 text-indigo-400"><SlidersHorizontal className="h-8 w-8" /></div>
    <div>
      <h3 className="text-lg font-bold text-white">{title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-slate-400">{message}</p>
    </div>
    <div className="flex flex-wrap items-center justify-center gap-3">
      {showClearFilters && (
        <Button onClick={onClearFilters} className="h-12 rounded-xl bg-indigo-600 px-6 text-sm font-semibold text-white hover:bg-indigo-500">Clear filters</Button>
      )}
      <Button variant="outline" onClick={onOpenSetlists} className="h-12 rounded-xl border-white/10 bg-slate-800 px-6 text-sm font-semibold text-slate-200">Setlists</Button>
      <Button variant="outline" onClick={onOpenSearch} className="h-12 rounded-xl border-white/10 bg-slate-800 px-6 text-sm font-semibold text-slate-200">Search</Button>
    </div>
  </div>
);

/** "End of set" breakpoint between sets (or before the spares). */
export const SetTransitionDialog: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  onJumpToSpares: () => void;
  onStartNext: () => void;
}> = ({ open, onOpenChange, title, onJumpToSpares, onStartNext }) => (
  <AlertDialog open={open} onOpenChange={onOpenChange}>
    <AlertDialogContent className="max-w-lg rounded-[2rem] border-white/10 bg-slate-950 p-8 text-white shadow-2xl">
      <AlertDialogHeader>
        <AlertDialogTitle className="text-center text-2xl font-bold">{title}</AlertDialogTitle>
        <AlertDialogDescription className="text-center text-base text-slate-400">Take your break. Next up is the start of the next set.</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter className="mt-6 flex-col gap-3 sm:flex-row">
        <Button variant="outline" onClick={onJumpToSpares} className="h-14 flex-1 rounded-2xl border-white/10 bg-slate-900 text-sm font-semibold text-slate-300 hover:bg-slate-800">Jump to spares</Button>
        <Button onClick={onStartNext} className="h-14 flex-1 rounded-2xl bg-indigo-600 text-sm font-semibold text-white hover:bg-indigo-500">Start next set</Button>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
);
