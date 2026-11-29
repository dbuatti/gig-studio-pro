"use client";

import React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Keyboard, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
} from '@/components/ui/dialog';

interface ShortcutLegendProps {
  onClose: () => void;
}

const SHORTCUTS = [
  { key: 'SPACE', desc: 'Play / Pause Audio' },
  { key: '←', desc: 'Previous Song' },
  { key: '→', desc: 'Next Song' },
  { key: 'S', desc: 'Toggle Auto-Scroll' },
  { key: 'E', desc: 'Edit Studio Settings' },
  { key: 'ESC', desc: 'Exit Performance Mode' },
  { key: '⌘ + 1-6', desc: 'Switch Studio Tabs' },
];

const ShortcutLegend: React.FC<ShortcutLegendProps> = ({ onClose }) => {
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogPortal>
        <DialogOverlay className="z-[800] bg-slate-950/90 backdrop-blur-xl" />
        <DialogPrimitive.Content className="fixed left-1/2 top-1/2 z-[800] grid max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-md translate-x-[-50%] translate-y-[-50%] gap-4 overflow-y-auto rounded-[2.5rem] border border-white/10 bg-slate-900 p-6 text-white shadow-2xl duration-300 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 sm:p-8">
          <DialogClose asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Close keyboard shortcuts"
              className="absolute right-4 top-4 size-11 rounded-full text-slate-400 hover:bg-white/5 hover:text-white"
            >
              <X className="h-5 w-5" />
            </Button>
          </DialogClose>

          <div className="mb-4 flex items-center gap-4 pr-12">
            <div className="bg-indigo-600 p-3 rounded-2xl">
              <Keyboard className="w-6 h-6 text-white" aria-hidden="true" />
            </div>
            <div>
              <DialogTitle className="text-xl font-black uppercase tracking-tight">Stage Control Map</DialogTitle>
              <DialogDescription className="text-[10px] font-black text-indigo-400 uppercase tracking-widest">
                Keyboard shortcuts for stage controls
              </DialogDescription>
            </div>
          </div>

          <div className="space-y-3">
            {SHORTCUTS.map((s, i) => (
              <div key={i} className="flex items-center justify-between gap-4 p-4 bg-white/5 rounded-2xl border border-white/5">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-widest">{s.desc}</span>
                <kbd className="shrink-0 px-3 py-1 bg-indigo-600/20 text-indigo-400 border border-indigo-600/20 rounded-lg font-mono text-xs font-black">
                  {s.key}
                </kbd>
              </div>
            ))}
          </div>

          <Button
            type="button"
            onClick={onClose}
            className="w-full mt-4 bg-indigo-600 text-white hover:bg-indigo-700 h-12 rounded-xl font-black uppercase tracking-[0.2em] text-[10px]"
          >
            Return to Stage
          </Button>
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
};

export default ShortcutLegend;