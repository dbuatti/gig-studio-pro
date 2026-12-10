"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/components/auth-context';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { showSuccess, showError } from '@/utils/toast';
import { Globe, User, Loader2, ArrowLeft, RotateCcw, Sparkles, ExternalLink, Link as LinkIcon, Check, Copy, UserPlus, UserCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import PublicRepertoireView from '@/components/PublicRepertoireView';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useTheme } from '@/hooks/use-theme';
import { useSettings } from '@/hooks/use-settings';
import { useFollow } from '@/hooks/use-follow';
import { PUBLIC_THEMES, DEFAULT_COLORS, type PublicTheme } from '@/utils/themes';
import { filterPublicRepertoireSongs } from '@/utils/publicPages';
import type { Database } from '@/integrations/supabase/database.types';

type ProfileRow = Database['public']['Tables']['profiles']['Row'];
type ProfileUpdates = Partial<ProfileRow>;

const isPublicTheme = (value: unknown): value is PublicTheme =>
  typeof value === 'object' && value !== null &&
  'primary' in value && typeof value.primary === 'string' &&
  'background' in value && typeof value.background === 'string' &&
  'text' in value && typeof value.text === 'string' &&
  'border' in value && typeof value.border === 'string';

const Profile = () => {
  const { user: currentUser } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [songs, setSongs] = useState<Record<string, unknown>[]>([]);
  const { theme } = useTheme();
  const { isFetchingSettings } = useSettings();

  const { isFollowing, followCount, loading: followLoading, toggleFollow } = useFollow(profile?.id);

  const fetchData = useCallback(async () => {
    if (!currentUser) return;
    
    try {
      const profileResult = await supabase
        .from('profiles')
        .select('*')
        .eq('id', currentUser.id)
        .maybeSingle();
      let profileData = profileResult.data;
      const pError = profileResult.error;

      if (!profileData && !pError) {
        const initialThemeName = theme === 'dark' ? 'Dark Pro' : 'Vibrant Light';
        const initialThemePreset = PUBLIC_THEMES.find(t => t.name === initialThemeName) || PUBLIC_THEMES[0];
        const { data: newData, error: iError } = await supabase
          .from('profiles')
          .insert([{ 
            id: currentUser.id, 
            first_name: currentUser.email?.split('@')[0], 
            repertoire_threshold: 0, 
            custom_colors: initialThemePreset as unknown as ProfileRow['custom_colors'],
            custom_theme: initialThemeName
          }])
          .select()
          .single();
        
        if (iError) throw iError;
        profileData = newData;
      } else if (pError) {
        throw pError;
      }

      setProfile(profileData);

      const { data: songData, error: sError } = await supabase
        .from('repertoire')
        .select('*, extraction_status, last_sync_log')
        .eq('user_id', currentUser.id)
        .eq('is_active', true);

      if (sError) throw sError;
      setSongs(songData || []);
    } catch (err) {
      showError("Connection lost. Please refresh.");
    } finally {
      setLoading(false);
    }
  }, [currentUser, theme]);

  useEffect(() => {
    if (!isFetchingSettings) {
      fetchData();
    }
  }, [fetchData, isFetchingSettings]);

  const handleUpdateLocal = (updates: ProfileUpdates) => {
    setProfile((prev) => prev ? { ...prev, ...updates } : prev);
  };

  const saveToDatabase = async (updates: ProfileUpdates) => {
    if (!currentUser) return;
    setSaving(true);
    try {
      const { error } = await supabase
        .from('profiles')
        .update(updates)
        .eq('id', currentUser.id);

      if (error) throw new Error(error.message || "Unknown error");
      showSuccess("Settings Saved");
    } catch (err: unknown) {
      showError("Save failed. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const publicUrl = `${window.location.origin}/repertoire/${profile?.repertoire_slug || 'your-link'}`;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(publicUrl);
      showSuccess("Share Link Copied!");
    } catch {
      showError("Could not copy the link. Please try again.");
    }
  };

  if (loading || isFetchingSettings) return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <Loader2 className="w-8 h-8 animate-spin text-indigo-500" />
    </div>
  );

  const thresholdFilteredSongs = filterPublicRepertoireSongs(songs, profile?.repertoire_threshold);
  const currentDefaultColors = DEFAULT_COLORS;
  const profileColors = isPublicTheme(profile?.custom_colors) ? profile.custom_colors : currentDefaultColors;
  const isMyProfile = currentUser?.id === profile?.id;

  return (
    <div className="min-h-screen lg:h-screen bg-background text-foreground flex flex-col lg:flex-row lg:overflow-hidden">
      <div className="w-full lg:w-[450px] flex flex-col border-b lg:border-b-0 lg:border-r border-border shrink-0 bg-card">
        <div className="p-4 sm:p-6 border-b border-border bg-card/90 backdrop-blur-xl flex items-center justify-between shrink-0 min-h-[72px] lg:h-[72px]">
          <div className="flex items-center gap-4">
            <Button 
              variant="ghost" 
              size="icon" 
              onClick={() => navigate('/')} 
              className="h-11 w-11 rounded-xl bg-muted hover:bg-accent text-muted-foreground transition-all"
              title="Back to Dashboard"
              aria-label="Back to Dashboard"
            >
              <ArrowLeft className="w-5 h-5" />
            </Button>
            <div>
              <h1 className="text-lg font-black uppercase tracking-tight text-foreground">Public Presence</h1>
              <p className="text-[9px] text-muted-foreground font-black uppercase tracking-widest">Global Profile Engine</p>
            </div>
          </div>
          {saving && <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />}
        </div>

        <div className="p-4 sm:p-6 space-y-8 custom-scrollbar lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          <section className="space-y-4">
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground">Identity</h4>
              <span className="text-[10px] font-black text-indigo-500 uppercase">{thresholdFilteredSongs.length} Tracks Live</span>
            </div>
            
            <div className="flex flex-col items-center gap-6 p-6 bg-secondary rounded-[2rem] border border-border">
              <div className="w-28 h-28 rounded-full border-4 flex items-center justify-center overflow-hidden bg-muted shadow-2xl" style={{ borderColor: profileColors.primary }}>
                <User className="w-12 h-12 text-muted-foreground" />
              </div>

              <div className="w-full space-y-4">
                <div className="grid grid-cols-2 gap-4 w-full">
                  <div className="space-y-1.5">
                    <Label className="text-[9px] font-bold text-muted-foreground uppercase">First Name</Label>
                    <Input 
                      defaultValue={profile?.first_name}
                      onBlur={(e) => saveToDatabase({ first_name: e.target.value })}
                      onChange={(e) => handleUpdateLocal({ first_name: e.target.value })}
                      className="h-11 text-xs bg-background border-border text-foreground"
                      disabled={!isMyProfile}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-[9px] font-bold text-muted-foreground uppercase">Last Name</Label>
                    <Input 
                      defaultValue={profile?.last_name}
                      onBlur={(e) => saveToDatabase({ last_name: e.target.value })}
                      onChange={(e) => handleUpdateLocal({ last_name: e.target.value })}
                      className="h-11 text-xs bg-background border-border text-foreground"
                      disabled={!isMyProfile}
                    />
                  </div>
                </div>
                {!isMyProfile && (
                  <Button
                    onClick={toggleFollow}
                    disabled={followLoading}
                    className={cn(
                      "w-full h-11 rounded-xl font-black uppercase text-[10px] tracking-widest gap-2 shadow-lg",
                      isFollowing
                        ? "bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-600/20"
                        : "bg-indigo-600 hover:bg-indigo-700 text-white shadow-indigo-600/20"
                    )}
                  >
                    {followLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : (
                      isFollowing ? <UserCheck className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />
                    )}
                    {isFollowing ? `Following (${followCount})` : `Follow (${followCount})`}
                  </Button>
                )}
              </div>
            </div>
          </section>

          <section className="space-y-4">
            <div className="flex items-center justify-between p-5 bg-card rounded-[2rem] border border-border">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-indigo-100 dark:bg-indigo-600/10 rounded-lg">
                  <Globe className="w-4 h-4 text-indigo-400" />
                </div>
                <div>
                  <p className="text-sm font-bold text-foreground">Public Status</p>
                  <p className="text-[9px] text-muted-foreground uppercase font-black">Clients can view list</p>
                </div>
              </div>
              <Switch 
                checked={profile?.is_repertoire_public} 
                className="data-[state=checked]:bg-indigo-600 border border-border"
                onCheckedChange={(checked) => {
                  if (checked && songs.length === 0) {
                    showError("Add songs to library first");
                    return;
                  }
                  handleUpdateLocal({ is_repertoire_public: checked });
                  saveToDatabase({ is_repertoire_public: checked });
                  if (checked) showSuccess("Repertoire is now Live!");
                }}
                disabled={!isMyProfile}
              />
            </div>

            <div className="space-y-4">
              <div className="p-6 bg-emerald-50 dark:bg-emerald-500/5 border border-emerald-100 dark:border-emerald-500/20 rounded-[2rem] flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-emerald-100 dark:bg-emerald-500/10 rounded-lg">
                    <Check className="w-4 h-4 text-emerald-500" />
                  </div>
                  <div>
                    <p className="text-xs font-black uppercase tracking-tight text-foreground">Sync Engine Online</p>
                    <p className="text-[10px] text-muted-foreground font-bold uppercase mt-0.5">Automated Background Updates Active</p>
                  </div>
                </div>
                <div className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              </div>

              <div className="space-y-2 px-1">
                <Label className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground">Visibility Threshold</Label>
                <div className="grid grid-cols-4 gap-2">
                  {[0, 50, 75, 100].map((val) => (
                    <Button
                      key={val}
                      variant="ghost"
                      onClick={() => {
                        handleUpdateLocal({ repertoire_threshold: val });
                        saveToDatabase({ repertoire_threshold: val });
                      }}
                      className={cn(
                        "h-11 text-[10px] font-black border uppercase rounded-xl transition-all",
                        profile?.repertoire_threshold === val 
                          ? "bg-indigo-600 border-indigo-500 text-white shadow-lg" 
                          : "bg-card border-border text-muted-foreground hover:text-foreground"
                      )}
                      disabled={!isMyProfile}
                    >
                      {val === 0 ? 'ALL' : `>${val}%`}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 px-1 pt-4">
                <Label className="text-[9px] font-bold text-muted-foreground uppercase">Unique Repertoire Slug</Label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground font-mono">/repertoire/</span>
                    <Input 
                      placeholder="heroes-duo" 
                      defaultValue={profile?.repertoire_slug}
                      onBlur={(e) => {
                        const slug = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-');
                        saveToDatabase({ repertoire_slug: slug });
                      }}
                      onChange={(e) => handleUpdateLocal({ repertoire_slug: e.target.value })}
                      className="h-11 pl-24 text-xs bg-card border-border font-bold text-foreground"
                      disabled={!isMyProfile}
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-2 px-1">
                <Label className="text-[9px] font-bold text-muted-foreground uppercase">Repertoire Bio / Mission</Label>
                <Textarea 
                  defaultValue={profile?.repertoire_bio}
                  onBlur={(e) => saveToDatabase({ repertoire_bio: e.target.value })}
                  onChange={(e) => handleUpdateLocal({ repertoire_bio: e.target.value })}
                  className="bg-card border-border min-h-[100px] text-xs resize-none rounded-xl text-foreground"
                  placeholder="Tell clients about your vibe..."
                  disabled={!isMyProfile}
                />
              </div>
            </div>
          </section>

          <section className="space-y-6 pt-4 border-t border-border">
            <h4 className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground">Branding & Style</h4>
            
            <div className="grid grid-cols-2 gap-3">
              {PUBLIC_THEMES.map(themeOption => (
                <Button 
                  key={themeOption.name}
                  variant="ghost" 
                  onClick={() => {
                    const customColors = themeOption as unknown as ProfileRow['custom_colors'];
                    handleUpdateLocal({ custom_colors: customColors, custom_theme: themeOption.name });
                    saveToDatabase({ custom_colors: customColors, custom_theme: themeOption.name });
                  }}
                  className="h-14 bg-card border border-border hover:border-indigo-500/50 justify-start px-4 rounded-xl gap-3 group transition-all text-foreground"
                  disabled={!isMyProfile}
                >
                  <div className="w-4 h-4 rounded-full border border-border" style={{ background: themeOption.primary }} />
                  <span className="text-[10px] font-bold uppercase tracking-tight">{themeOption.name}</span>
                </Button>
              ))}
            </div>
          </section>
        </div>
      </div>

      <div className="min-w-0 flex-1 bg-background flex flex-col p-4 sm:p-6 lg:p-10 relative overflow-hidden">
        <div
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[800px] h-[800px] blur-[150px] opacity-20 pointer-events-none rounded-full"
          style={{ background: profileColors.primary }}
        />

        <div className="relative z-10 flex flex-col gap-5 sm:gap-6 lg:h-full">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between shrink-0 gap-4">
            <div className="flex items-center gap-3 sm:gap-4">
              <div className="bg-indigo-600 p-2 rounded-xl shadow-lg shadow-indigo-600/20">
                <Sparkles className="w-5 h-5 text-white" />
              </div>
              <div>
                <h3 className="text-sm font-black uppercase tracking-widest text-foreground">Live Studio Preview</h3>
                <p className="text-[10px] text-muted-foreground font-bold uppercase">Real-time Rendering Engine Active</p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 min-w-0">
              <div className="bg-card border border-border rounded-xl px-3 py-2 flex items-center gap-3 shadow-xl min-w-0">
                 <span className="text-[10px] font-mono text-muted-foreground truncate min-w-0 flex-1 text-left">{publicUrl}</span>
                 <Button onClick={copyLink} className="bg-indigo-600 text-white hover:bg-indigo-700 h-11 px-3 text-[10px] font-black uppercase rounded-lg shrink-0">
                   <Copy className="w-3.5 h-3.5 mr-2" /> Copy Link
                 </Button>
              </div>
              <a
                href={publicUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="h-11 w-11 bg-card border border-border flex items-center justify-center rounded-xl text-muted-foreground hover:text-foreground hover:bg-accent transition-all shrink-0"
                title="Open in new tab"
                aria-label="Open public repertoire in a new tab"
              >
                <ExternalLink className="w-4 h-4" />
              </a>
            </div>
          </div>

          <div className="h-[75svh] min-h-[520px] lg:h-auto lg:min-h-0 lg:flex-1 bg-card rounded-[2rem] sm:rounded-[2.5rem] border-4 border-border shadow-2xl overflow-hidden relative">
            {profile?.is_repertoire_public ? (
              <PublicRepertoireView profile={profile as unknown as Record<string, unknown>} songs={thresholdFilteredSongs} isPreview themes={PUBLIC_THEMES} />
            ) : (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-background/80 backdrop-blur-md text-center p-6 sm:p-12">
                <div className="w-20 h-20 rounded-full bg-secondary flex items-center justify-center mb-6">
                  <Globe className="w-10 h-10 text-muted-foreground" />
                </div>
                <h2 className="text-2xl font-black uppercase tracking-tight text-foreground mb-3">Preview Offline</h2>
                <p className="text-muted-foreground max-w-sm font-medium">Your repertoire is currently private. Toggle the Public Status switch to enable the live link and see the preview.</p>
                <Button
                  variant="outline"
                  onClick={() => {
                    handleUpdateLocal({ is_repertoire_public: true });
                    saveToDatabase({ is_repertoire_public: true });
                  }}
                  className="mt-8 border-indigo-500/50 text-indigo-600 dark:text-indigo-400 font-black uppercase tracking-widest text-[10px] h-12 px-8 rounded-2xl"
                  disabled={!isMyProfile}
                >
                  Go Live Now
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Profile;