"use client";

import React, { useState, useMemo, useId } from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Search, User, Music, ArrowUpDown, Share2, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { normalizeSearch } from '@/utils/searchUtils';
import { sharePublicUrl } from '@/utils/publicPages';
import { showError, showSuccess } from '@/utils/toast';

interface PublicRepertoireViewProps {
  profile: Record<string, unknown>;
  songs: Record<string, unknown>[];
  isPreview?: boolean;
  themes: { name: string; primary: string; background: string; text: string; border: string }[];
}

const getSongTitle = (song: Record<string, unknown>) => String(song.title || song.name || '').trim();
const getSongArtist = (song: Record<string, unknown>) => String(song.artist || 'Unknown Artist');

const PublicRepertoireView: React.FC<PublicRepertoireViewProps> = ({ profile, songs, isPreview, themes }) => {
  const [searchTerm, setSearchTerm] = useState("");
  const [sortMode, setSortMode] = useState<'artist' | 'alphabetical'>('artist');
  const [sharing, setSharing] = useState(false);
  const searchId = useId();

  const processedSongs = useMemo(() => {
    const q = normalizeSearch(searchTerm);
    const uniqueMap = new Map<string, Record<string, unknown>>();

    songs.forEach(song => {
      const title = getSongTitle(song);
      const existing = uniqueMap.get(title);
      if (!existing || (getSongArtist(existing) === 'Unknown Artist' && getSongArtist(song) !== 'Unknown Artist')) {
        uniqueMap.set(title, song);
      }
    });

    return Array.from(uniqueMap.values()).filter(song =>
      normalizeSearch(getSongTitle(song)).includes(q) ||
      normalizeSearch(getSongArtist(song)).includes(q)
    );
  }, [songs, searchTerm]);

  const groupedSongs = useMemo(() => {
    if (sortMode === 'alphabetical') {
      const sorted = [...processedSongs].sort((a, b) => {
        const titleA = getSongTitle(a).replace(/^(the |a |an )/i, '');
        const titleB = getSongTitle(b).replace(/^(the |a |an )/i, '');
        return titleA.localeCompare(titleB);
      });

      const alphaGroups: Record<string, Record<string, unknown>[]> = {};
      sorted.forEach(song => {
        const title = getSongTitle(song).replace(/^(the |a |an )/i, '');
        const letter = title[0]?.toUpperCase() || '#';
        const groupKey = /^[A-Z]/.test(letter) ? letter : '#';
        if (!alphaGroups[groupKey]) alphaGroups[groupKey] = [];
        alphaGroups[groupKey].push(song);
      });

      return Object.entries(alphaGroups).map(([letter, items]) => ({
        letter,
        songs: items
      }));
    }

    const groups: Record<string, Record<string, unknown>[]> = {};
    processedSongs.forEach(song => {
      const artist = getSongArtist(song);
      if (!groups[artist]) groups[artist] = [];
      groups[artist].push(song);
    });

    return Object.entries(groups)
      .sort(([a], [b]) => {
        const isUnknownA = a.toLowerCase() === 'unknown artist';
        const isUnknownB = b.toLowerCase() === 'unknown artist';
        if (isUnknownA && !isUnknownB) return 1;
        if (!isUnknownA && isUnknownB) return -1;
        return a.localeCompare(b);
      })
      .map(([artist, artistSongs]) => ({
        artist,
        songs: artistSongs.sort((a, b) => getSongTitle(a).localeCompare(getSongTitle(b)))
      }));
  }, [processedSongs, sortMode]);

  const colors = useMemo(() => {
    if (profile.custom_theme) {
      const preset = themes.find(t => t.name === profile.custom_theme);
      if (preset) return preset;
    }
    return {
      primary: 'hsl(var(--primary))',
      background: 'hsl(var(--background))',
      text: 'hsl(var(--foreground))',
      border: 'hsl(var(--border))',
    };
  }, [profile.custom_theme, themes]);

  if (!profile) return null;

  const firstName = String(profile.first_name || '').trim();
  const lastName = String(profile.last_name || '').trim();
  const performerName = [firstName, lastName || 'Artist'].filter(Boolean).join(' ');
  const repertoireBio = String(profile.repertoire_bio || '');
  const avatarUrl = typeof profile.avatar_url === 'string' ? profile.avatar_url : '';

  const handleShare = async () => {
    setSharing(true);
    try {
      const url = `${window.location.origin}/repertoire/${String(profile.repertoire_slug || '')}`;
      const result = await sharePublicUrl(url, `${performerName} — Live Repertoire`, `Explore ${performerName}'s repertoire.`);
      showSuccess(result === 'shared' ? 'Repertoire shared!' : 'Repertoire link copied!');
    } catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError')) {
        showError('Could not share this repertoire. Please try again.');
      }
    } finally {
      setSharing(false);
    }
  };

  return (
    <div
      className={cn(
        "font-sans selection:bg-indigo-500/30 w-full",
        isPreview ? "h-full overflow-y-auto rounded-3xl border shadow-2xl" : "min-h-screen"
      )}
      style={{ backgroundColor: colors.background, color: colors.text }}
    >
      <header className={cn("px-4 sm:px-6 text-center border-b bg-gradient-to-b from-black/20 to-transparent", isPreview ? "py-6 sm:py-8" : "py-8 sm:py-12 md:py-20")} style={{ borderColor: colors.border }}>
        <div className="max-w-7xl mx-auto space-y-4 sm:space-y-6">
          <div
            className={cn(
              "rounded-full mx-auto border-4 bg-secondary flex items-center justify-center overflow-hidden shadow-2xl transition-all",
              isPreview ? "w-24 h-24" : "w-28 h-28 md:w-40 md:h-40"
            )}
            style={{ borderColor: colors.border }}
          >
            {avatarUrl ? (
              <img src={avatarUrl} alt={`${performerName} profile photo`} className="w-full h-full object-cover" />
            ) : (
              <User className="w-10 h-10 md:w-12 md:h-12 opacity-70" style={{ color: colors.text }} />
            )}
          </div>
          <div className="space-y-2">
            <h1 className={cn("font-black uppercase tracking-tighter", isPreview ? "text-2xl" : "text-3xl md:text-6xl")} style={{ color: colors.text }}>
              {performerName}
            </h1>
            {repertoireBio && (
              <p className={cn("font-medium opacity-80 tracking-tight max-w-2xl mx-auto text-sm sm:text-base", isPreview ? "text-sm" : "text-lg md:text-2xl")}>
                {repertoireBio}
              </p>
            )}
          </div>
        </div>
      </header>

      <main className={cn("max-w-7xl mx-auto px-4 sm:px-6 pb-12 sm:pb-20", isPreview ? "py-6" : "py-6 sm:py-8 md:py-12")}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6 sm:mb-8 md:mb-12">
          <div className="relative w-full sm:flex-1 md:max-w-80">
            <label htmlFor={searchId} className="sr-only">Search songs or artists</label>
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 opacity-70 pointer-events-none" style={{ color: colors.text }} />
            <Input
              id={searchId}
              type="search"
              placeholder="Search songs or artists..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="bg-secondary border-border h-11 pl-10 pr-3 rounded-xl text-base md:text-sm focus-visible:ring-indigo-500"
              style={{ borderColor: colors.border, color: colors.text }}
            />
          </div>

          <div className="flex w-full sm:w-auto items-stretch gap-2">
            <div
              role="group"
              aria-label="Sort repertoire"
              className="flex bg-secondary p-1 rounded-xl border flex-1 sm:flex-none min-w-0"
              style={{ borderColor: colors.border }}
            >
              <Button
                type="button"
                variant="ghost"
                aria-pressed={sortMode === 'artist'}
                onClick={() => setSortMode('artist')}
                className={cn(
                  "flex-1 sm:flex-none min-h-11 px-3 sm:px-4 rounded-lg text-[10px] font-black uppercase tracking-widest gap-2 transition-all",
                  sortMode === 'artist' ? "bg-accent shadow-lg" : "opacity-70 hover:opacity-100"
                )}
                style={{ color: colors.text, backgroundColor: sortMode === 'artist' ? 'hsl(var(--accent))' : 'transparent' }}
              >
                <User className="w-3.5 h-3.5" /> Artist
              </Button>
              <Button
                type="button"
                variant="ghost"
                aria-pressed={sortMode === 'alphabetical'}
                onClick={() => setSortMode('alphabetical')}
                className={cn(
                  "flex-1 sm:flex-none min-h-11 px-3 sm:px-4 rounded-lg text-[10px] font-black uppercase tracking-widest gap-2 transition-all",
                  sortMode === 'alphabetical' ? "bg-accent shadow-lg" : "opacity-70 hover:opacity-100"
                )}
                style={{ color: colors.text, backgroundColor: sortMode === 'alphabetical' ? 'hsl(var(--accent))' : 'transparent' }}
              >
                <ArrowUpDown className="w-3.5 h-3.5" /> A-Z
              </Button>
            </div>

            {!isPreview && (
              <Button
                type="button"
                variant="outline"
                onClick={handleShare}
                disabled={sharing}
                className="min-h-11 px-4 rounded-xl border-border font-black uppercase tracking-widest text-[10px] gap-2 shrink-0"
                style={{ backgroundColor: 'hsl(var(--card))', borderColor: colors.border, color: colors.text }}
              >
                {sharing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Share2 className="w-4 h-4" />}
                Share
              </Button>
            )}
          </div>
        </div>

        <div>
          {processedSongs.length === 0 ? (
            <div role="status" className="text-center py-12 sm:py-20 border rounded-[2rem] md:rounded-[3rem] px-4" style={{ borderColor: colors.border }}>
              <Music className="w-12 h-12 mx-auto mb-4 opacity-70" style={{ color: colors.text }} />
              <p className="text-[11px] font-black uppercase tracking-[0.2em]" style={{ color: colors.text }}>
                {searchTerm.trim() ? 'No Matching Songs' : 'No Public Tracks Available'}
              </p>
              <p className="text-sm font-medium opacity-70 mt-3" style={{ color: colors.text }}>
                {searchTerm.trim() ? 'Try a different song title or artist.' : 'Check back after the next repertoire update.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-8 md:gap-x-12 gap-y-8 md:gap-y-16">
              {groupedSongs.map((group) => (
                <section key={sortMode === 'artist' ? group.artist : group.letter} className="space-y-4">
                  <h2 className="text-[10px] sm:text-[11px] font-black uppercase tracking-[0.2em] opacity-80 border-b pb-2" style={{ color: colors.text, borderColor: colors.border }}>
                    {sortMode === 'artist' ? group.artist : group.letter}
                  </h2>
                  <div className="flex flex-col gap-2.5">
                    {group.songs.map((song: Record<string, unknown>) => (
                      <div key={String(song.id || getSongTitle(song))} className="flex items-center justify-between group py-1 gap-3">
                        <div className="flex flex-col min-w-0">
                          <span className="text-sm font-bold tracking-tight group-hover:translate-x-1 transition-transform truncate" style={{ color: colors.text }}>
                            {getSongTitle(song)}
                          </span>
                          {sortMode === 'alphabetical' && getSongArtist(song) !== 'Unknown Artist' && (
                            <span className="text-[10px] font-black uppercase opacity-70 tracking-widest truncate" style={{ color: colors.text }}>{getSongArtist(song)}</span>
                          )}
                        </div>
                        {song.genre && <span className="text-[10px] font-black uppercase opacity-70 ml-2 shrink-0" style={{ color: colors.text }}>{String(song.genre)}</span>}
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
};

export default PublicRepertoireView;
