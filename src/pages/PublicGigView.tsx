"use client";

import React, { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { ListMusic, User, Waves, Share2, Loader2, WifiOff, Calendar, RotateCcw } from 'lucide-react';
import { PublicPageSkeleton } from '@/components/skeletons/DashboardSkeleton';
import { Button } from '@/components/ui/button';
import type { SetlistSong } from '@/components/SetlistManager';
import { ProductFooter } from "@/components/SupportBanner";
import { PUBLIC_THEMES } from '@/utils/themes';
import {
  hasExpired,
  mapSetlistJunctionSongs,
  parseLegacySetlistSongs,
  sharePublicUrl,
} from '@/utils/publicPages';
import { showError, showSuccess } from '@/utils/toast';

type LoadFailure = { kind: 'not-found' | 'expired' | 'error' } | null;

const PublicGigView = () => {
  const { code, id } = useParams();
  const navigate = useNavigate();
  const normalizedCode = code?.trim().toUpperCase();
  const directSetlistId = id?.trim();
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<LoadFailure>(null);
  const [setlist, setSetlist] = useState<Record<string, unknown> | null>(null);
  const [performer, setPerformer] = useState<Record<string, unknown> | null>(null);
  const [songs, setSongs] = useState<SetlistSong[]>([]);
  const [sharing, setSharing] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;

    const fetchGigData = async () => {
      setLoading(true);
      setFailure(null);
      setSetlist(null);
      setPerformer(null);
      setSongs([]);

      if (!normalizedCode && !directSetlistId) {
        setFailure({ kind: 'not-found' });
        setLoading(false);
        return;
      }

      try {
        let targetSetlistId = directSetlistId;

        if (normalizedCode) {
          const { data: sessionData, error: sessionError } = await supabase
            .from('gig_sessions')
            .select('*')
            .eq('access_code', normalizedCode)
            .eq('is_active', true)
            .single();

          if (sessionError && sessionError.code !== 'PGRST116') throw sessionError;
          if (!sessionData) {
            if (!cancelled) setFailure({ kind: 'not-found' });
            return;
          }
          if (hasExpired(sessionData.expires_at)) {
            if (!cancelled) setFailure({ kind: 'expired' });
            return;
          }

          targetSetlistId = sessionData.setlist_id;
        }

        if (!targetSetlistId) {
          if (!cancelled) setFailure({ kind: 'not-found' });
          return;
        }

        const { data: setlistData, error: setlistError } = await supabase
          .from('setlists')
          .select('*')
          .eq('id', targetSetlistId)
          .single();

        if (setlistError && setlistError.code !== 'PGRST116') throw setlistError;
        if (!setlistData) {
          if (!cancelled) setFailure({ kind: 'not-found' });
          return;
        }

        let loadedSongs: SetlistSong[];
        const { data: junctionRows, error: junctionError } = await supabase
          .from('setlist_songs')
          .select('song_id, id, isPlayed, isplayed, set_group, sort_order')
          .eq('setlist_id', setlistData.id)
          .order('sort_order', { ascending: true });

        if (junctionError) {
          // Older public policies may only expose the legacy JSON snapshot.
          loadedSongs = parseLegacySetlistSongs(setlistData.songs);
          if (loadedSongs.length === 0) throw junctionError;
        } else if (junctionRows && junctionRows.length > 0) {
          const songIds = Array.from(new Set(
            junctionRows
              .map((row) => row.song_id)
              .filter((songId): songId is string => typeof songId === 'string' && songId.length > 0)
          ));

          if (songIds.length === 0) throw new Error('Setlist song references are unavailable.');

          const { data: repertoireRows, error: repertoireError } = await supabase
            .from('repertoire')
            .select('*')
            .in('id', songIds);

          if (repertoireError) throw repertoireError;
          loadedSongs = mapSetlistJunctionSongs(junctionRows, repertoireRows || []);
          if (loadedSongs.length === 0) throw new Error('Setlist songs are unavailable.');
        } else {
          // Empty junctions are valid for legacy or newly created setlists.
          loadedSongs = parseLegacySetlistSongs(setlistData.songs);
        }

        const { data: profileData } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', setlistData.user_id)
          .maybeSingle();

        if (cancelled) return;
        setSetlist(setlistData);
        setPerformer(profileData || null);
        setSongs(loadedSongs);
      } catch {
        if (!cancelled) {
          setSetlist(null);
          setPerformer(null);
          setSongs([]);
          setFailure({ kind: 'error' });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void fetchGigData();

    return () => {
      cancelled = true;
    };
  }, [normalizedCode, directSetlistId, reloadToken]);

  const colors = useMemo(() => {
    if (performer?.custom_theme) {
      const preset = PUBLIC_THEMES.find(t => t.name === performer.custom_theme);
      if (preset) return preset;
    }
    return {
      primary: 'hsl(var(--primary))',
      background: 'hsl(var(--background))',
      text: 'hsl(var(--foreground))',
      border: 'hsl(var(--border))',
    };
  }, [performer?.custom_theme]);

  if (loading) {
    return (
      <div role="status" aria-label="Loading setlist">
        <PublicPageSkeleton />
      </div>
    );
  }

  if (failure || !setlist) {
    const kind = failure?.kind || 'not-found';
    const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    const isError = kind === 'error';
    const title = kind === 'expired'
      ? 'Code Expired'
      : isError
        ? (isOffline ? "You're Offline" : "Couldn't Load Setlist")
        : 'Setlist Not Found';
    const description = kind === 'expired'
      ? 'This gig code has expired and is no longer available.'
      : isError
        ? (isOffline
          ? 'Reconnect to the internet, then try loading this setlist again.'
          : 'Something went wrong while loading this setlist. Please try again.')
        : normalizedCode
          ? 'This gig code is no longer active or was entered incorrectly.'
          : 'This setlist is unavailable or is no longer public.';

    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-4 sm:p-8 text-center">
        <div className="bg-card w-full max-w-lg p-6 sm:p-12 rounded-[2rem] sm:rounded-[3rem] border border-border space-y-6" role={isError ? 'alert' : 'status'}>
          <div className={isError
            ? "bg-amber-500/10 w-16 h-16 rounded-2xl flex items-center justify-center text-amber-600 dark:text-amber-400 mx-auto"
            : "bg-destructive/10 w-16 h-16 rounded-2xl flex items-center justify-center text-destructive mx-auto"
          }>
            {isError ? <WifiOff className="w-8 h-8" /> : <Calendar className="w-8 h-8" />}
          </div>
          <h1 className="text-3xl sm:text-4xl font-black uppercase tracking-tight">{title}</h1>
          <p className="text-muted-foreground font-medium leading-relaxed">{description}</p>
          <div className="space-y-3">
            {isError && (
              <Button
                onClick={() => setReloadToken((value) => value + 1)}
                className="w-full min-h-12 bg-indigo-600 rounded-2xl font-black uppercase tracking-widest gap-2"
              >
                <RotateCcw className="w-4 h-4" /> Try Again
              </Button>
            )}
            <Button
              variant={isError ? 'outline' : 'default'}
              onClick={() => navigate('/gig')}
              className={isError
                ? "w-full min-h-12 rounded-2xl font-black uppercase tracking-widest"
                : "w-full min-h-12 bg-indigo-600 rounded-2xl font-black uppercase tracking-widest"
              }
            >
              Enter Gig Code
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const performerName = [
    String(performer?.first_name || '').trim(),
    String(performer?.last_name || '').trim() || 'Live',
  ].filter(Boolean).join(' ');
  const avatarUrl = typeof performer?.avatar_url === 'string' ? performer.avatar_url : '';
  const setlistName = String(setlist.name || 'Live Set');

  const handleShare = async () => {
    setSharing(true);
    try {
      const result = await sharePublicUrl(
        window.location.href,
        `${performerName} — ${setlistName}`,
        `View the running order for ${performerName}'s ${setlistName}.`,
      );
      showSuccess(result === 'shared' ? 'Setlist shared!' : 'Setlist link copied!');
    } catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError')) {
        showError('Could not share this setlist. Please try again.');
      }
    } finally {
      setSharing(false);
    }
  };

  return (
    <div
      className="min-h-screen font-sans selection:bg-indigo-500/30 flex flex-col"
      style={{ backgroundColor: colors.background, color: colors.text }}
    >
      <header className="px-4 sm:px-6 py-8 sm:py-12 md:py-20 text-center relative overflow-hidden border-b" style={{ borderColor: colors.border }}>
        <div
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] blur-[120px] opacity-20 pointer-events-none rounded-full"
          style={{ background: colors.primary }}
        />

        <div className="max-w-4xl mx-auto relative z-10 space-y-5 sm:space-y-6 md:space-y-8">
          <div className="flex flex-col items-center gap-4 md:gap-6">
            <div
              className="w-20 h-20 md:w-32 md:h-32 rounded-full border-4 flex items-center justify-center overflow-hidden bg-secondary shadow-2xl"
              style={{ borderColor: colors.border }}
            >
              {avatarUrl ? (
                <img src={avatarUrl} alt={`${performerName} profile photo`} className="w-full h-full object-cover" />
              ) : (
                <User className="w-10 h-10 md:w-12 md:h-12 opacity-70" style={{ color: colors.text }} />
              )}
            </div>
            <div className="space-y-2">
              <h1 className="text-2xl sm:text-3xl md:text-5xl font-black uppercase tracking-tighter">{performerName}</h1>
              <div className="flex items-center justify-center gap-3">
                <span
                  className="px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest border"
                  style={{ backgroundColor: `${colors.primary}20`, color: colors.text, borderColor: colors.border }}
                >
                  {normalizedCode ? `Code: ${normalizedCode}` : 'Shared Setlist'}
                </span>
              </div>
            </div>
          </div>

          <div className="bg-card/20 backdrop-blur-md rounded-2xl md:rounded-[2.5rem] p-4 sm:p-6 md:p-8 border inline-flex flex-col items-center gap-2 max-w-full" style={{ borderColor: colors.border }}>
            <h2 className="text-lg sm:text-xl md:text-2xl font-black uppercase tracking-tight break-words">{setlistName}</h2>
            <p className="text-xs sm:text-sm font-medium opacity-80">Tonight's Official Set Selection</p>
          </div>

          <div>
            <Button
              type="button"
              variant="outline"
              onClick={handleShare}
              disabled={sharing}
              className="min-h-11 px-5 rounded-xl border-border font-black uppercase tracking-widest text-[10px] gap-2"
              style={{ backgroundColor: 'hsl(var(--card))', borderColor: colors.border, color: colors.text }}
            >
              {sharing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Share2 className="w-4 h-4" />}
              Share Setlist
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 md:py-16">
        <div className="space-y-5 sm:space-y-6">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-[10px] sm:text-[11px] font-black uppercase tracking-[0.3em] sm:tracking-[0.4em] opacity-70">Running Order</h3>
            <span className="text-[10px] sm:text-[11px] font-black uppercase tracking-widest opacity-70 shrink-0">{songs.length} {songs.length === 1 ? 'Track' : 'Tracks'}</span>
          </div>

          {songs.length === 0 ? (
            <div role="status" className="text-center py-12 sm:py-16 px-4 rounded-[2rem] border border-border bg-card/5">
              <ListMusic className="w-12 h-12 mx-auto mb-4 opacity-70" style={{ color: colors.text }} />
              <h4 className="text-xl font-black uppercase tracking-tight" style={{ color: colors.text }}>No Songs in This Setlist Yet</h4>
              <p className="text-sm font-medium opacity-70 mt-3" style={{ color: colors.text }}>The running order is waiting for its first track.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2 md:gap-3">
              {songs.map((song, idx) => (
                <div
                  key={song.id}
                  className="group relative p-4 sm:p-6 rounded-xl md:rounded-[1.5rem] bg-card/5 border hover:bg-card/10 transition-all flex items-center justify-between gap-3"
                  style={{ borderColor: colors.border }}
                >
                  <div className="flex items-center gap-3 sm:gap-4 md:gap-5 min-w-0">
                    <span className="text-base md:text-lg font-mono font-black opacity-50 w-7 sm:w-8 shrink-0" style={{ color: colors.text }}>
                      {(idx + 1).toString().padStart(2, '0')}
                    </span>
                    <div className="min-w-0">
                      <h4 className="text-base md:text-lg font-black uppercase tracking-tight truncate leading-tight group-hover:translate-x-1 transition-transform" style={{ color: colors.text }}>
                        {song.name}
                      </h4>
                      <p className="text-[10px] sm:text-[11px] font-bold uppercase tracking-widest opacity-70 mt-1" style={{ color: colors.text }}>
                        {song.artist || 'Standard'}
                      </p>
                    </div>
                  </div>

                  {song.genre && (
                    <span
                      className="hidden sm:inline-block text-[10px] font-black uppercase opacity-80 px-2 py-1 rounded-md border shrink-0"
                      style={{ color: colors.text, borderColor: colors.border }}
                    >
                      {song.genre}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </main>

      <footer className="py-8 sm:py-12 border-t mt-auto px-4" style={{ borderColor: colors.border }}>
        <div className="text-center space-y-6">
          <div className="flex items-center justify-center gap-2">
            <Waves className="w-5 h-5" style={{ color: colors.primary }} />
            <span className="font-black uppercase tracking-tighter">Gig Studio Pro</span>
          </div>
          <ProductFooter />
        </div>
      </footer>
    </div>
  );
};

export default PublicGigView;
