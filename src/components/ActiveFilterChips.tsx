"use client";

import React from 'react';
import { X } from 'lucide-react';
import { DEFAULT_FILTERS, type FilterState } from '@/components/SetlistFilters';

const FILTER_LABELS: Record<Exclude<keyof FilterState, 'readiness'>, string> = {
  hasAudio: 'Audio',
  hasVideo: 'Video',
  hasChart: 'Chart',
  hasPdf: 'PDF',
  hasUg: 'UG link',
  hasReader: 'Reader',
  isConfirmed: 'Key confirmed',
  isApproved: 'Approved',
  hasUgChords: 'Chords',
  hasLyrics: 'Lyrics',
  hasHighestNote: 'Highest note',
  hasOriginalKey: 'Original key',
  inSetlist: 'In setlist',
};

const valueLabel = (value: string) =>
  value === 'yes' ? '' : value === 'no' ? 'no ' : value === 'full' ? 'full ' : value === 'itunes' ? 'preview ' : value === 'none' ? 'no ' : `${value} `;

/** Turns the active filters into readable, removable chips. */
export const describeActiveFilters = (filters: FilterState): Array<{ key: keyof FilterState; label: string }> => {
  const chips: Array<{ key: keyof FilterState; label: string }> = [];
  if (filters.readiness > 0) chips.push({ key: 'readiness', label: `Readiness ≥ ${filters.readiness}%` });
  for (const key of Object.keys(FILTER_LABELS) as Array<keyof typeof FILTER_LABELS>) {
    const value = filters[key];
    if (value && value !== 'all' && value !== DEFAULT_FILTERS[key]) {
      const prefix = valueLabel(String(value));
      const label = FILTER_LABELS[key];
      chips.push({ key, label: prefix ? `${prefix[0].toUpperCase()}${prefix.slice(1)}${label.toLowerCase()}` : label });
    }
  }
  return chips;
};

interface ActiveFilterChipsProps {
  filters: FilterState;
  onChange: (filters: FilterState) => void;
  searchTerm?: string;
  onClearSearch?: () => void;
  hiddenCount?: number;
}

/**
 * Shows every active filter next to the search so nothing hides songs
 * silently. Tap a chip to remove it.
 */
const ActiveFilterChips: React.FC<ActiveFilterChipsProps> = ({ filters, onChange, searchTerm, onClearSearch, hiddenCount }) => {
  const chips = describeActiveFilters(filters);
  const hasSearch = !!searchTerm?.trim();
  if (chips.length === 0 && !hasSearch) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Active filters">
      <span className="text-[11px] font-semibold text-slate-500">
        Filtered{typeof hiddenCount === 'number' && hiddenCount > 0 ? ` · ${hiddenCount} hidden` : ''}:
      </span>
      {hasSearch && onClearSearch && (
        <button type="button" onClick={onClearSearch} className="inline-flex min-h-9 items-center gap-1 rounded-full bg-indigo-500/15 pl-3 pr-2 text-xs font-semibold text-indigo-300 hover:bg-indigo-500/25">
          “{searchTerm!.trim()}” <X className="h-3.5 w-3.5" aria-label="Clear search" />
        </button>
      )}
      {chips.map(chip => (
        <button
          key={chip.key}
          type="button"
          onClick={() => onChange({ ...filters, [chip.key]: DEFAULT_FILTERS[chip.key] })}
          className="inline-flex min-h-9 items-center gap-1 rounded-full bg-amber-500/15 pl-3 pr-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/25"
          aria-label={`Remove filter ${chip.label}`}
        >
          {chip.label} <X className="h-3.5 w-3.5" />
        </button>
      ))}
      {(chips.length + (hasSearch ? 1 : 0)) > 1 && (
        <button
          type="button"
          onClick={() => { onChange(DEFAULT_FILTERS); onClearSearch?.(); }}
          className="min-h-9 rounded-full px-3 text-xs font-semibold text-slate-400 underline-offset-2 hover:text-white hover:underline"
        >
          Clear all
        </button>
      )}
    </div>
  );
};

export default ActiveFilterChips;
