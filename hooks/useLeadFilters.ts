'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  LeadFiltersState,
  SavedFilterPreset,
  DEFAULT_LEAD_FILTERS,
  countActiveAdvancedFilters,
  parseLeadFiltersFromParams,
  serializeLeadFiltersToParams,
} from '@/lib/lead-filters';

const SAVED_PRESETS_KEY = 'gaplink_saved_lead_filters_v2';

export interface BasicLeadQueryFilters {
  search: string;
  country: string;
  course: string;
  status: string;
  quality: string;
}

function persistPresets(presets: SavedFilterPreset[]) {
  try {
    localStorage.setItem(SAVED_PRESETS_KEY, JSON.stringify(presets));
  } catch {
    // Ignore storage quota errors
  }
}

function normalizeFilterState(raw: Partial<LeadFiltersState> | undefined): LeadFiltersState {
  return {
    ...DEFAULT_LEAD_FILTERS,
    ...(raw || {}),
    filterTree:
      raw?.filterTree && raw.filterTree.type === 'group'
        ? raw.filterTree
        : DEFAULT_LEAD_FILTERS.filterTree,
  };
}

export function useLeadFilters(basicFilters: BasicLeadQueryFilters) {
  const [appliedFilters, setAppliedFilters] = useState<LeadFiltersState>(DEFAULT_LEAD_FILTERS);
  const [draftFilters, setDraftFilters] = useState<LeadFiltersState>(DEFAULT_LEAD_FILTERS);
  const [isPanelOpen, setIsPanelOpen] = useState(false);
  const [isDesktop, setIsDesktop] = useState(true);
  const [savedPresets, setSavedPresets] = useState<SavedFilterPreset[]>([]);
  const [activePresetId, setActivePresetId] = useState<string>('');

  const [serverEnquiries, setServerEnquiries] = useState<any[] | null>(null);
  const [serverLoading, setServerLoading] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [previewCount, setPreviewCount] = useState<number | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [hydratedFromUrl, setHydratedFromUrl] = useState(false);

  // Initialize from URL params & localStorage presets
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const parsed = parseLeadFiltersFromParams(params);
    const hasUrlFilters = countActiveAdvancedFilters(parsed) > 0;

    let loadedPresets: SavedFilterPreset[] = [];
    try {
      const raw = localStorage.getItem(SAVED_PRESETS_KEY);
      if (raw) {
        const parsedPresets = JSON.parse(raw);
        if (Array.isArray(parsedPresets)) {
          loadedPresets = parsedPresets.map((p) => ({
            ...p,
            filters: normalizeFilterState(p.filters),
          }));
        }
      }
    } catch {
      // Ignore invalid localStorage
    }
    setSavedPresets(loadedPresets);

    if (hasUrlFilters) {
      setAppliedFilters(parsed);
      setDraftFilters(parsed);
    } else {
      const defaultPreset = loadedPresets.find((p) => p.isDefault);
      if (defaultPreset) {
        setAppliedFilters(defaultPreset.filters);
        setDraftFilters(defaultPreset.filters);
        setActivePresetId(defaultPreset.id);
      } else {
        setAppliedFilters(parsed);
        setDraftFilters(parsed);
      }
    }
    setHydratedFromUrl(true);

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
      'tree', 'htt', 'hai', 'ais',
      'nc', 'nm', 'ne', 'np', 'dp', 'df', 'dt', 'ncd', 'fu',
      'smin', 'smax', 'unrated', 'asg', 'src', 'mp', 'me', 'dup', 'npu',
    ];
    filterKeys.forEach((k) => currentParams.delete(k));
    const nextFilterParams = serializeLeadFiltersToParams(appliedFilters);
    nextFilterParams.forEach((v, k) => currentParams.set(k, v));

    const qs = currentParams.toString();
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    const currUrl = `${window.location.pathname}${window.location.search}`;
    if (nextUrl !== currUrl) {
      window.history.replaceState(window.history.state, '', nextUrl);
    }
  }, [appliedFilters, hydratedFromUrl]);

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
    setActivePresetId('');
    setServerError(null);
  }, []);

  const resetDraft = useCallback(() => {
    setDraftFilters(DEFAULT_LEAD_FILTERS);
    setActivePresetId('');
    if (isDesktop) {
      setAppliedFilters(DEFAULT_LEAD_FILTERS);
    }
  }, [isDesktop]);

  // Debounced server-side query for applied filters
  useEffect(() => {
    if (activeCount === 0) {
      setServerEnquiries(null);
      setServerLoading(false);
      setServerError(null);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setServerLoading(true);
      setServerError(null);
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
        } else {
          setServerError(data.error || 'Failed to apply filters');
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          console.error('Server filter error:', err);
          setServerError(err?.message || 'Filter request failed');
        }
      } finally {
        setServerLoading(false);
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    appliedFilters,
    activeCount,
    basicFilters.search,
    basicFilters.country,
    basicFilters.course,
    basicFilters.status,
    basicFilters.quality,
  ]);

  // Debounced live preview count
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
  }, [
    isPanelOpen,
    draftFilters,
    basicFilters.search,
    basicFilters.country,
    basicFilters.course,
    basicFilters.status,
    basicFilters.quality,
  ]);

  const saveCurrentFilterPreset = useCallback(
    (name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      const newPreset: SavedFilterPreset = {
        id: `saved-${Date.now()}`,
        name: trimmed,
        isDefault: false,
        filters: draftFilters,
        updatedAt: new Date().toISOString(),
      };
      setSavedPresets((prev) => {
        const updated = [...prev, newPreset];
        persistPresets(updated);
        return updated;
      });
      setActivePresetId(newPreset.id);
    },
    [draftFilters]
  );

  const updatePreset = useCallback(
    (presetId: string, name?: string) => {
      setSavedPresets((prev) => {
        const updated = prev.map((p) =>
          p.id === presetId
            ? {
                ...p,
                name: name !== undefined ? name : p.name,
                filters: name !== undefined ? p.filters : draftFilters,
                updatedAt: new Date().toISOString(),
              }
            : p
        );
        persistPresets(updated);
        return updated;
      });
    },
    [draftFilters]
  );

  const duplicatePreset = useCallback((presetId: string) => {
    setSavedPresets((prev) => {
      const source = prev.find((p) => p.id === presetId);
      if (!source) return prev;
      const copy: SavedFilterPreset = {
        ...source,
        id: `saved-${Date.now()}`,
        name: `${source.name} (Copy)`,
        isDefault: false,
        updatedAt: new Date().toISOString(),
      };
      const updated = [...prev, copy];
      persistPresets(updated);
      setActivePresetId(copy.id);
      return updated;
    });
  }, []);

  const deletePreset = useCallback((presetId: string) => {
    setSavedPresets((prev) => {
      const updated = prev.filter((p) => p.id !== presetId);
      persistPresets(updated);
      return updated;
    });
    setActivePresetId((curr) => (curr === presetId ? '' : curr));
  }, []);

  const setDefaultPreset = useCallback((presetId: string) => {
    setSavedPresets((prev) => {
      const target = prev.find((p) => p.id === presetId);
      const nextDefault = !target?.isDefault;
      const updated = prev.map((p) => ({
        ...p,
        isDefault: p.id === presetId ? nextDefault : false,
      }));
      persistPresets(updated);
      return updated;
    });
  }, []);

  const applyPreset = useCallback(
    (presetId: string) => {
      setActivePresetId(presetId);
      if (!presetId) return;
      const found = savedPresets.find((p) => p.id === presetId);
      if (!found) return;
      const normalized = normalizeFilterState(found.filters);
      setDraftFilters(normalized);
      if (isDesktop) {
        setAppliedFilters(normalized);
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
    serverError,
    previewCount,
    previewLoading,
    savedPresets,
    activePresetId,
    saveCurrentFilterPreset,
    updatePreset,
    duplicatePreset,
    deletePreset,
    setDefaultPreset,
    applyPreset,
  };
}
