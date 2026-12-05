'use client';

import { useTheme } from '@/components/ui/ThemeProvider';

export interface ThemeChartColors {
  isDark: boolean;
  grid: string;
  tooltipBg: string;
  tooltipBorder: string;
  tooltipText: string;
  textColor: string;
  subtextColor: string;
  series: string[];
  primaryStroke: string;
  secondaryStroke: string;
  areaFillGradient: {
    start: string;
    startOpacity: number;
    mid: string;
    midOpacity: number;
    end: string;
    endOpacity: number;
  };
}

export function useThemeColors(): ThemeChartColors {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';

  if (!isDark) {
    return {
      isDark: false,
      grid: '#f4f4f5',
      tooltipBg: '#ffffff',
      tooltipBorder: '#e4e4e7',
      tooltipText: '#18181b',
      textColor: '#52525b',
      subtextColor: '#a1a1aa',
      series: ['#818cf8', '#e879f9', '#22c55e', '#f59e0b', '#ec4899', '#6366f1', '#18181b'],
      primaryStroke: '#818cf8',
      secondaryStroke: '#e879f9',
      areaFillGradient: {
        start: '#818cf8',
        startOpacity: 0.24,
        mid: '#818cf8',
        midOpacity: 0.08,
        end: '#ffffff',
        endOpacity: 0.0,
      },
    };
  }

  // Dark Mode (Pixel-Identical Current Baseline)
  return {
    isDark: true,
    grid: 'rgba(255, 255, 255, 0.06)',
    tooltipBg: '#090d16',
    tooltipBorder: 'rgba(255, 255, 255, 0.15)',
    tooltipText: '#ffffff',
    textColor: '#94a3b8',
    subtextColor: '#64748b',
    series: ['#cbd5e1', '#94a3b8', '#64748b', '#475569', '#334155', '#1e293b', '#52525b'],
    primaryStroke: '#ffffff',
    secondaryStroke: '#64748b',
    areaFillGradient: {
      start: '#f8fafc',
      startOpacity: 0.38,
      mid: '#64748b',
      midOpacity: 0.14,
      end: '#0f172a',
      endOpacity: 0.02,
    },
  };
}
