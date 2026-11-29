"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Loader2, Calendar, RotateCcw, WifiOff } from 'lucide-react';
import PublicRepertoireView from '@/components/PublicRepertoireView';
import { PUBLIC_THEMES } from '@/utils/themes';
import { filterPublicRepertoireSongs } from '@/utils/publicPages';

const PublicRepertoire = () => {
  const { slug } = useParams();
  const [profile, setProfile] = useState<Record<string, unknown> | null>(null);
  const [songs, setSongs] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const fetchPublicData = useCallback(async () => {
    setLoadError(false);

    try {
      const { data: profileData, error: pError } = await supabase
        .from('profiles')
        .select('*')
        .eq('repertoire_slug', slug)
        .eq('is_repertoire_public', true)
        .maybeSingle();

      if (pError) throw pError;
      if (!profileData) {
        setProfile(null);
        setSongs([]);
        return;
      }

      setProfile(profileData);

      const { data: songData, error: sError } = await supabase
        .from('repertoire')
        .select('*')
        .eq('user_id', profileData.id)
        .eq('is_active', true);

      if (sError) throw sError;
      setSongs(filterPublicRepertoireSongs(songData || [], profileData.repertoire_threshold));
    } catch {
      setProfile(null);
      setSongs([]);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    setLoading(true);
    fetchPublicData();

    if (!slug) return;

    const profileChannel = supabase
      .channel('public_profile_changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles', filter: `repertoire_slug=eq.${slug}` },
        () => fetchPublicData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'repertoire' },
        () => fetchPublicData()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(profileChannel);
    };
  }, [slug, fetchPublicData]);

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4" role="status" aria-label="Loading repertoire">
      <Loader2 className="w-8 h-8 animate-spin text-indigo-500" />
    </div>
  );

  if (!profile) {
    const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;

    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-foreground p-4 sm:p-8 text-center">
        <div className="bg-card w-full max-w-lg p-6 sm:p-12 rounded-[2rem] sm:rounded-[3rem] border border-border space-y-6">
          <div className={loadError
            ? "bg-amber-500/10 w-16 h-16 rounded-2xl flex items-center justify-center text-amber-600 dark:text-amber-400 mx-auto"
            : "bg-destructive/10 w-16 h-16 rounded-2xl flex items-center justify-center text-destructive mx-auto"
          }>
            {loadError ? <WifiOff className="w-8 h-8" /> : <Calendar className="w-8 h-8" />}
          </div>
          <h1 className="text-3xl sm:text-4xl font-black uppercase tracking-tight">
            {loadError ? (isOffline ? "You're Offline" : 'Repertoire Unavailable') : 'Studio Link Offline'}
          </h1>
          <p className="text-muted-foreground font-medium leading-relaxed">
            {loadError
              ? (isOffline
                ? 'Reconnect to the internet, then try loading this repertoire again.'
                : "We couldn't load this repertoire right now. Please try again.")
              : 'This repertoire is currently private or does not exist.'}
          </p>
          <div className="space-y-3">
            {loadError && (
              <Button
                onClick={() => {
                  setLoading(true);
                  fetchPublicData();
                }}
                className="w-full min-h-12 bg-indigo-600 rounded-2xl font-black uppercase tracking-widest gap-2"
              >
                <RotateCcw className="w-4 h-4" /> Try Again
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => window.location.href = '/'}
              className="w-full min-h-12 rounded-2xl font-black uppercase tracking-widest"
            >
              Return to Gig Studio
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return <PublicRepertoireView profile={profile} songs={songs} themes={PUBLIC_THEMES} />;
};

export default PublicRepertoire;
