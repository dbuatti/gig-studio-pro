/** Filter state shared by the dashboard, repertoire views and the reader.
 *  Lives in utils (not the SetlistFilters component file) so importing the
 *  type/constants doesn't pull the component — and keeps Fast Refresh happy. */

export interface FilterState {
  hasAudio: 'all' | 'full' | 'itunes' | 'none';
  hasVideo: 'all' | 'yes' | 'no';
  hasChart: 'all' | 'yes' | 'no';
  hasPdf: 'all' | 'yes' | 'no';
  hasUg: 'all' | 'yes' | 'no';
  hasReader: 'all' | 'yes' | 'no';
  isConfirmed: 'all' | 'yes' | 'no';
  isApproved: 'all' | 'yes' | 'no';
  readiness: number; 
  hasUgChords: 'all' | 'yes' | 'no';
  hasLyrics: 'all' | 'yes' | 'no';
  hasHighestNote: 'all' | 'yes' | 'no';
  hasOriginalKey: 'all' | 'yes' | 'no';
  inSetlist: 'all' | 'yes' | 'no';
}

export const DEFAULT_FILTERS: FilterState = {
  hasAudio: 'all',
  hasVideo: 'all',
  hasChart: 'all',
  hasPdf: 'all',
  hasUg: 'all',
  hasReader: 'all',
  isConfirmed: 'all',
  isApproved: 'all',
  readiness: 0,
  hasUgChords: 'all',
  hasLyrics: 'all',
  hasHighestNote: 'all',
  hasOriginalKey: 'all',
  inSetlist: 'all',
};
