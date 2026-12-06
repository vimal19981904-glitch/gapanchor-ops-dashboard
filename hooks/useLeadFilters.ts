'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  LeadFiltersState,
  SavedFilterPreset,
  DEFAULT_LEAD_FILTERS,
  DEFAULT_SAVED_FILTER_PRESETS,
  countActiveAdvancedFilters,
  parseLeadFiltersFromParams,
  serializeLeadFiltersToParams,
} from '@/lib/lead-filters';

const SAVED_PRESETS_KEY = 'gaplink_saved_lead_filters_v1';

export interface BasicLeadQueryFilters {
  search: string;
  country: string;
  course: string;
  status: string;
  quality: string;
}

export function useLeadFilters(basicFilters: BasicLeadQueryFilters) {
  const [appliedFilters, setAppliedFilters] = useState<LeadFiltersState>(DEFAULT_LEAD_FILTERS);
  const [draftFilters, setDraftFilters] = useState<LeadFiltersState>(DEFAULT_LEAD_FILTERS);
  const [isPanelOpen, setIsPanelOpen] = useState(false);
  const [isDesktop, setIsDesktop] = useState(true);
  const [savedPresets, setSavedPresets] = useState<SavedFilterPreset[]>(DEFAULT_SAVED_FILTER_PRESETS);

  const [serverEnquiries, setServerEnquiries] = useState<any[] | null>(null);
  const [serverLoading, setServerLoading] = useState(false);
  const [previewCount, setPreviewCount] = useState<number | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [hydratedFromUrl, setHydratedFromUrl] = useState(false);

  // Initialize from URL params & localStorage presets
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const parsed = parseLeadFiltersFromParams(params);
    setAppliedFilters(parsed);
    setDraftFilters(parsed);
    setHydratedFromUrl(true);

    try {
      const raw = localStorage.getItem(SAVED_PRESETS_KEY);
      if (raw) {
        const custom: SavedFilterPreset[] = JSON.parse(raw);
        if (Array.isArray(custom)) {
          setSavedPresets([...DEFAULT_SAVED_FILTER_PRESETS, ...custom]);
        }
      }
    } catch {
      // Ignore invalid localStorage
    }

    const mq = window.matchMedia('(min-width: 1024px)');
    const syncViewport = () => setIsDesktop(mq.matches);
    syncViewport();
    mq.addEventListener('change', syncViewport);
    return () => mq.removeEventListener('change', syncViewport);
  }, []);

  const activeCount = useMemo(
    () => countActiveAdvancedFilters(appliedFilters),
    [appliedFilters]
  );

  // Sync applied filters to URL query params cleanly without reloading
  useEffect(() => {
    if (typeof window === 'undefined' || !hydratedFromUrl) return;
    const currentParams = new URLSearchParams(window.location.search);
    const filterKeys = [
      'nc', 'nm', 'ne', 'np', 'dp', 'df', 'dt', 'ncd', 'fu',
      'smin', 'smax', 'unrated', 'asg', 'src', 'mp', 'me', 'dup', 'npu',
    ];
    filterKeys.forEach((k) => currentParams.delete(k));
    const nextFilterParams = serializeLeadFiltersToParams(appliedFilters);
    nextFilterParams.forEach((v, k) => currentParams.set(k, v));

    const qs = currentParams.toString();
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, '', nextUrl);
  }, [appliedFilters, hydratedFromUrl]);

  // Desktop applies live; mobile waits for "Show N leads"
  const updateDraftFilters = useCallback(
    (updater: LeadFiltersState | ((prev: LeadFiltersState) => LeadFiltersState)) => {
      setDraftFilters((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        if (isDesktop) {
          setAppliedFilters(next);
        }
        return next;
      });
    },
    [isDesktop]
  );

  const applyDraftNow = useCallback(() => {
    setAppliedFilters(draftFilters);
    setIsPanelOpen(false);
  }, [draftFilters]);

  const clearAllAdvanced = useCallback(() => {
    setDraftFilters(DEFAULT_LEAD_FILTERS);
    setAppliedFilters(DEFAULT_LEAD_FILTERS);
  }, []);

  const resetDraft = useCallback(() => {
    setDraftFilters(DEFAULT_LEAD_FILTERS);
    if (isDesktop) {
      setAppliedFilters(DEFAULT_LEAD_FILTERS);
    }
  }, [isDesktop]);

  // Debounced server-side query for applied filters
  useEffect(() => {
    if (activeCount === 0) {
      setServerEnquiries(null);
      setServerLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setServerLoading(true);
      try {
        const res = await fetch('/api/enquiries/filter', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            filters: appliedFilters,
            basicFilters,
            countOnly: false,
          }),
        });
        const data = await res.json();
        if (data.success) {
          setServerEnquiries(data.enquiries || []);
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          console.error('Server filter error:', err);
        }
      } finally {
        setServerLoading(false);
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [appliedFilters, activeCount, basicFilters.search, basicFilters.country, basicFilters.course, basicFilters.status, basicFilters.quality]);

  // Debounced live preview count for "Show N leads" button in the panel
  useEffect(() => {
    if (!isPanelOpen) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setPreviewLoading(true);
      try {
        const res = await fetch('/api/enquiries/filter', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            filters: draftFilters,
            basicFilters,
            countOnly: true,
          }),
        });
        const data = await res.json();
        if (data.success && typeof data.count === 'number') {
          setPreviewCount(data.count);
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          console.error('Preview count error:', err);
        }
      } finally {
        setPreviewLoading(false);
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [isPanelOpen, draftFilters, basicFilters.search, basicFilters.country, basicFilters.course, basicFilters.status, basicFilters.quality]);

  const saveCurrentFilterPreset = useCallback(
    (name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      const newPreset: SavedFilterPreset = {
        id: `custom-${Date.now()}`,
        name: trimmed,
        isDefault: false,
        filters: draftFilters,
      };
      setSavedPresets((prev) => {
        const updated = [...prev, newPreset];
        try {
          const customOnly = updated.filter((p) => !p.isDefault);
          localStorage.setItem(SAVED_PRESETS_KEY, JSON.stringify(customOnly));
        } catch {}
        return updated;
      });
    },
    [draftFilters]
  );

  const applyPreset = useCallback(
    (presetId: string) => {
      const found = savedPresets.find((p) => p.id === presetId);
      if (!found) return;
      setDraftFilters(found.filters);
      if (isDesktop) {
        setAppliedFilters(found.filters);
      }
    },
    [savedPresets, isDesktop]
  );

  return {
    appliedFilters,
    draftFilters,
    setAppliedFilters,
    updateDraftFilters,
    applyDraftNow,
    clearAllAdvanced,
    resetDraft,
    isPanelOpen,
    setIsPanelOpen,
    isDesktop,
    activeCount,
    serverEnquiries,
    serverLoading,
    previewCount,
    previewLoading,
    savedPresets,
    saveCurrentFilterPreset,
    applyPreset,
  };
}
