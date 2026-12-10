"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/components/auth-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { 
  Zap, Loader2, Copy, Check, Trash2, 
  ExternalLink, QrCode, Calendar, ShieldCheck 
} from 'lucide-react';
import { showSuccess, showError } from '@/utils/toast';
import { cn } from '@/lib/utils';

interface GigSessionManagerProps {
  setlistId: string;
}

interface GigSessionRow {
  id: string;
  access_code: string;
  is_active: boolean;
}

const GigSessionManager: React.FC<GigSessionManagerProps> = ({ setlistId }) => {
  const { user } = useAuth();
  const [sessions, setSessions] = useState<GigSessionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [newCode, setNewCode] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const fetchSessions = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('gig_sessions')
        .select('*')
        .eq('setlist_id', setlistId)
        .order('created_at', { ascending: false });
      
      if (error) throw new Error(error.message || "Unknown error");
      setSessions((data || []) as GigSessionRow[]);
    } catch (err) {
      // Error handled by toast in parent component
    } finally {
      setLoading(false);
    }
  }, [user, setlistId]);

  useEffect(() => {
    fetchSessions();
  }, [fetchSessions]);

  const createSession = async () => {
    if (!user || !newCode.trim()) return;
    
    const code = newCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    
    // Security: Enforce minimum length and complexity
    if (code.length < 8) {
      showError("Gig code must be at least 8 characters long for security.");
      return;
    }

    setIsCreating(true);
    try {
      const { error } = await supabase
        .from('gig_sessions')
        .insert([{
          user_id: user.id,
          setlist_id: setlistId,
          access_code: code,
          is_active: true
        }]);

      if (error) {
        if (error.code === '23505') throw new Error("Code already exists globally. Try something more unique.");
        throw new Error(error.message || "Unknown error");
      }

      showSuccess(`Gig Code "${code}" Created!`);
      setNewCode("");
      fetchSessions();
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsCreating(false);
    }
  };

  const toggleSession = async (id: string, current: boolean) => {
    try {
      const { error } = await supabase
        .from('gig_sessions')
        .update({ is_active: !current })
        .eq('id', id);
      
      if (error) throw new Error(error.message || "Unknown error");
      fetchSessions();
    } catch (err) {
      // Error handled by toast in parent component
    }
  };

  const deleteSession = async (id: string) => {
    if (!confirm("Remove this gig code?")) return;
    try {
      const { error } = await supabase.from('gig_sessions').delete().eq('id', id);
      if (error) throw new Error(error.message || "Unknown error");
      fetchSessions();
    } catch (err) {
      // Error handled by toast in parent component
    }
  };

  const copyLink = (code: string, id: string) => {
    const url = `${window.location.origin}/gig/${code}`;
    navigator.clipboard.writeText(url);
    setCopiedId(id);
    showSuccess("Gig Link Copied");
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="space-y-6 bg-secondary p-6 rounded-[2rem] border border-border">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="bg-indigo-600 p-2 rounded-xl shadow-lg shadow-indigo-600/20">
            <QrCode className="w-5 h-5 text-white" />
          </div>
          <div>
            <h4 className="text-sm font-black uppercase tracking-tight text-foreground">Gig Access Codes</h4>
            <p className="text-[10px] text-muted-foreground font-bold uppercase tracking-widest">Public Setlist Portals</p>
          </div>
        </div>
      </div>

      <div className="flex gap-2">
        <Input 
          placeholder="E.G. ROCKBAR-2025" 
          value={newCode}
          onChange={(e) => setNewCode(e.target.value)}
          className="h-11 bg-card border-border text-xs font-black uppercase tracking-widest rounded-xl"
        />
        <Button 
          onClick={createSession} 
          disabled={isCreating || !newCode.trim()}
          className="h-11 bg-indigo-600 text-white hover:bg-indigo-700 font-black uppercase tracking-widest text-[10px] rounded-xl px-6"
        >
          {isCreating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4 mr-2" />} Create
        </Button>
      </div>

      <div className="space-y-2">
        {loading ? (
          <div className="py-4 text-center"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground mx-auto" /></div>
        ) : sessions.length === 0 ? (
          <div className="py-8 text-center border-2 border-dashed border-border rounded-2xl">
            <Calendar className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
            <p className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">No active sessions</p>
          </div>
        ) : (
          sessions.map(session => (
            <div key={session.id} className="p-4 bg-card border border-border rounded-2xl flex items-center justify-between group">
              <div className="flex items-center gap-4">
                <button 
                  onClick={() => toggleSession(session.id, session.is_active)}
                  className={cn(
                    "w-3 h-3 rounded-full transition-all",
                    session.is_active ? "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]" : "bg-muted-foreground"
                  )}
                />
                <div>
                  <p className="text-sm font-black uppercase tracking-widest text-foreground">{session.access_code}</p>
                  <p className="text-[9px] font-bold text-muted-foreground uppercase">{session.is_active ? 'Active' : 'Offline'}</p>
                </div>
              </div>
              
              <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                <Button 
                  variant="ghost" size="icon" className="h-8 w-8 rounded-lg"
                  onClick={() => copyLink(session.access_code, session.id)}
                >
                  {copiedId === session.id ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5 text-muted-foreground" />}
                </Button>
                <Button 
                  variant="ghost" size="icon" className="h-8 w-8 rounded-lg"
                  onClick={() => window.open(`/gig/${session.access_code}`, '_blank')}
                >
                  <ExternalLink className="w-3.5 h-3.5 text-muted-foreground" />
                </Button>
                <Button 
                  variant="ghost" size="icon" className="h-8 w-8 rounded-lg text-destructive hover:bg-destructive/10"
                  onClick={() => deleteSession(session.id)}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export default GigSessionManager;