import React, { useEffect, useState } from 'react';
import { Check, Edit3, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

interface InlineSetNameProps {
  value: string;
  onSave: (name: string) => Promise<void>;
  className?: string;
}

const InlineSetName: React.FC<InlineSetNameProps> = ({ value, onSave, className }) => {
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isEditing) setDraft(value);
  }, [value, isEditing]);

  const save = async () => {
    const next = draft.trim();
    if (!next || next === value || isSaving) {
      setIsEditing(false);
      setDraft(value);
      return;
    }
    setIsSaving(true);
    try {
      await onSave(next);
      setIsEditing(false);
    } finally {
      setIsSaving(false);
    }
  };

  if (isEditing) {
    return (
      <div className={cn('flex min-w-0 items-center gap-1', className)}>
        <Input
          autoFocus
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              void save();
            }
            if (event.key === 'Escape') {
              event.preventDefault();
              setIsEditing(false);
              setDraft(value);
            }
          }}
          aria-label="Set name"
          className="h-11 min-w-0 flex-1 border-indigo-500/40 bg-slate-950 px-3 text-sm font-bold text-white"
        />
        <Button
          type="button"
          size="icon"
          onClick={() => void save()}
          disabled={!draft.trim() || isSaving}
          className="h-11 w-11 shrink-0 rounded-xl bg-emerald-600 text-white hover:bg-emerald-500"
          aria-label="Save set name"
        >
          <Check className="h-4 w-4" />
        </Button>
        <Button
          type="button"
          size="icon"
          onClick={() => { setIsEditing(false); setDraft(value); }}
          className="h-11 w-11 shrink-0 rounded-xl text-slate-400 hover:bg-white/10 hover:text-white"
          aria-label="Cancel renaming set"
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
    );
  }

  return (
    <div className={cn('group/name flex min-w-0 items-center gap-1', className)}>
      <span className="truncate text-sm font-black uppercase tracking-tight text-white">{value}</span>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={() => setIsEditing(true)}
        className="h-11 w-11 shrink-0 rounded-xl text-slate-500 opacity-70 transition-opacity hover:bg-white/10 hover:text-indigo-300 group-hover/name:opacity-100"
        aria-label={`Rename ${value}`}
        title="Rename set"
      >
        <Edit3 className="h-4 w-4" />
      </Button>
    </div>
  );
};

export default InlineSetName;
