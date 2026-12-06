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
      grid: '#E2E8F0',
      tooltipBg: '#FFFFFF',
      tooltipBorder: '#CBD5E1',
      tooltipText: '#475569',
      textColor: '#475569',
      subtextColor: '#64748B',
      series: ['#6366F1', '#818CF8', '#22C55E', '#F59E0B', '#EC4899', '#4F46E5', '#475569'],
      primaryStroke: '#6366F1',
      secondaryStroke: '#818CF8',
      areaFillGradient: {
        start: '#6366F1',
        startOpacity: 0.22,
        mid: '#818CF8',
        midOpacity: 0.08,
        end: '#FFFFFF',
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
