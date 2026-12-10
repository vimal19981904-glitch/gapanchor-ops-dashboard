'use client';

import React from 'react';
import { CheckCircle2 } from 'lucide-react';

interface ConfettiPulseProps {
  active: boolean;
  label?: string;
}

export default function ConfettiPulse({ active, label = 'All items done!' }: ConfettiPulseProps) {
  if (!active) return null;

  return (
    <div className="relative inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200 animate-in fade-in zoom-in-95 duration-300">
      <span className="relative flex h-3.5 w-3.5 items-center justify-center">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-50" />
        <CheckCircle2 className="relative h-3.5 w-3.5 text-emerald-700" />
      </span>
      <span>{label}</span>
      <span aria-hidden="true" className="ml-0.5 text-[11px]">✨</span>
    </div>
  );
}
