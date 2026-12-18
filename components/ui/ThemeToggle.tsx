'use client';

import React, { useEffect, useState } from 'react';
import { Sun, Moon, Laptop } from 'lucide-react';
import { useTheme } from '@/components/ui/ThemeProvider';
import { TabPillGlide } from '@/components/ui/TabPillGlide';
import { SkeletonBlock } from '@/components/ui/Skeleton';

interface ThemeToggleProps {
  className?: string;
  compact?: boolean;
}

export default function ThemeToggle({ className = '', compact = false }: ThemeToggleProps) {
  const { theme, setTheme, isLightModeEnabled } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!isLightModeEnabled) {
    return null;
  }

  if (!mounted) {
    return <SkeletonBlock className={`h-8 w-[140px] rounded-full ${className}`} />;
  }

  const options = [
    { value: 'light' as const, label: 'Light', icon: Sun },
    { value: 'dark' as const, label: 'Dark', icon: Moon },
    { value: 'system' as const, label: 'System', icon: Laptop },
  ];

  return (
    <TabPillGlide
      ariaLabel="Theme selector"
      value={theme as 'light' | 'dark' | 'system'}
      onChange={(val) => setTheme(val as any)}
      size="xs"
      className={className}
      items={options.map((opt) => {
        const Icon = opt.icon;
        return {
          id: opt.value,
          title: `Switch to ${opt.label} mode`,
          icon: <Icon size={13} />,
          label: !compact ? (
            <span className="hidden min-[420px]:inline">{opt.label}</span>
          ) : (
            <span className="sr-only">{opt.label}</span>
          ),
        };
      })}
    />
  );
}
