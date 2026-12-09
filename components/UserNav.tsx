'use client';

import React, { useState, useEffect } from 'react';
import { LogOut, User as UserIcon, Shield, Settings } from 'lucide-react';
import { toast } from 'sonner';

interface UserNavProps {
  variant?: 'header' | 'drawer';
  onOpenSetup?: (tab: 'meta' | 'microsoft') => void;
}

const USER_CACHE_KEY = 'gapanchor_user_cache';
let memoryCachedUser: any = null;
let inflightUserFetch: Promise<any> | null = null;

function readInitialCachedUser(): any {
  if (memoryCachedUser) return memoryCachedUser;
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(USER_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      memoryCachedUser = parsed;
      return parsed;
    }
  } catch {
    /* ignore storage restrictions */
  }
  return null;
}

export function fetchAndCacheSessionUser(force = false): Promise<any> {
  if (!force && inflightUserFetch) return inflightUserFetch;
  inflightUserFetch = fetch('/api/auth/me', { cache: 'no-store' })
    .then((res) => res.json())
    .then((data) => {
      const nextUser = data.success && data.user ? data.user : null;
      memoryCachedUser = nextUser;
      if (typeof window !== 'undefined') {
        try {
          if (nextUser) {
            window.sessionStorage.setItem(USER_CACHE_KEY, JSON.stringify(nextUser));
          } else {
            window.sessionStorage.removeItem(USER_CACHE_KEY);
          }
        } catch {
          /* ignore */
        }
      }
      return nextUser;
    })
    .catch(() => memoryCachedUser)
    .finally(() => {
      inflightUserFetch = null;
    });
  return inflightUserFetch;
}

export default function UserNav({ variant = 'header', onOpenSetup }: UserNavProps) {
  const [user, setUser] = useState<any>(() => readInitialCachedUser());
  const [loading, setLoading] = useState<boolean>(() => readInitialCachedUser() === null);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    let active = true;
    void fetchAndCacheSessionUser(true)
      .then((nextUser) => {
        if (active) {
          setUser(nextUser);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      memoryCachedUser = null;
      if (typeof window !== 'undefined') {
        try {
          window.sessionStorage.removeItem(USER_CACHE_KEY);
        } catch {
          /* ignore */
        }
      }
      const res = await fetch('/api/auth/logout', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        toast.success('Signed out successfully');
        window.location.href = '/login';
      } else {
        toast.error('Logout failed');
        setLoggingOut(false);
      }
    } catch (err: any) {
      toast.error(err.message || 'Logout failed');
      setLoggingOut(false);
    }
  };

  if (variant === 'drawer') {
    if (loading) {
      return (
        <div className="h-16 w-full rounded-2xl bg-slate-900/80 animate-pulse border border-white/10" />
      );
    }

    if (!user) {
      return (
        <div className="p-3 bg-slate-900/90 border border-white/15 rounded-2xl flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-brand-500/20 text-brand-300 flex items-center justify-center">
              <UserIcon size={16} />
            </div>
            <div>
              <div className="text-xs font-bold text-white">Guest User</div>
              <div className="text-[10px] text-slate-400">Not signed in</div>
            </div>
          </div>
          <a
            href="/login"
            className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold bg-brand-500 text-white hover:bg-brand-600 transition-all no-underline shadow-md"
          >
            <UserIcon size={14} />
            <span>Sign In</span>
          </a>
        </div>
      );
    }

    const isDemo = user.email?.toLowerCase() === 'demo@gapanchor.com' || user.isDemo || user.accountType === 'demo';

    return (
      <div className="p-3 bg-white dark:bg-slate-900/95 border border-slate-200 dark:border-white/15 rounded-2xl flex flex-col gap-2.5 shadow-sm dark:shadow-xl">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className={`w-9 h-9 rounded-full flex items-center justify-center text-white text-xs font-extrabold shrink-0 shadow-md ${isDemo ? 'bg-gradient-to-br from-purple-500 to-indigo-600' : 'bg-gradient-to-br from-brand-500 to-indigo-600'
              }`}>
              {user.name && user.name.toLowerCase().includes('arul') ? 'M' : (user.name ? user.name.charAt(0).toUpperCase() : 'A')}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                  {user.name && user.name.toLowerCase().includes('arul') ? 'Master Admin' : (user.name || 'Master Admin')}
                </span>
                <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 lowercase">
                  {isDemo ? 'demo' : (user.role?.toLowerCase() || 'admin')}
                </span>
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                {user.email || 'contact@gapanchor.com'}
              </div>
            </div>
          </div>

          <button
            onClick={handleLogout}
            disabled={loggingOut}
            title={`Sign out (${user.email})`}
            className="group flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700/80 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-slate-700/70 transition-all cursor-pointer disabled:opacity-50 shrink-0 shadow-sm"
          >
            <LogOut size={13} className="text-slate-500 dark:text-slate-400 transition-transform group-hover:animate-[signoutShake_0.35s_ease-in-out]" />
            <span>{loggingOut ? 'Signing out...' : 'Sign Out'}</span>
          </button>
        </div>

        {(user.role === 'admin' || user.email?.toLowerCase() === 'admin@gapanchor.com') && (
          <a
            href="/credentials"
            className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-bold bg-amber-50 dark:bg-amber-500/15 hover:bg-amber-100 dark:hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-500/30 transition-all cursor-pointer no-underline shadow-sm"
          >
            <Shield size={14} className="text-amber-600 dark:text-amber-400" />
            <span>Credentials & Access Control</span>
          </a>
        )}

        {onOpenSetup && (
          <button
            onClick={() => onOpenSetup('meta')}
            className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800/90 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-white/10 transition-all cursor-pointer"
          >
            <Settings size={14} className="text-blue-600 dark:text-brand-400" />
            <span>Setup APIs & Integration Credentials</span>
          </button>
        )}
        <style jsx global>{`
          @keyframes signoutShake {
            0%, 100% { transform: translateX(0); }
            25% { transform: translateX(-2px) rotate(-4deg); }
            50% { transform: translateX(2px) rotate(4deg); }
            75% { transform: translateX(-1px) rotate(-2deg); }
          }
        `}</style>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="h-8 w-28 rounded-full bg-slate-800/80 animate-pulse border border-slate-700/50" />
    );
  }

  if (!user) {
    return (
      <a
        href="/login"
        className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold border border-brand-500/40 bg-brand-500/15 text-brand-300 hover:bg-brand-500/25 transition-all no-underline"
      >
        <UserIcon size={14} />
        <span>Sign In</span>
      </a>
    );
  }

  const isDemo = user.email?.toLowerCase() === 'demo@gapanchor.com' || user.isDemo || user.accountType === 'demo';

  return (
    <div className={`flex items-center gap-1.5 sm:gap-2 border rounded-full pl-2 pr-1.5 py-1 shadow-sm dark:shadow-lg backdrop-blur-md shrink-0 ${
      isDemo
        ? 'bg-gradient-to-r from-purple-950/80 via-slate-900 to-indigo-950/80 border-purple-500/50 ring-1 ring-purple-500/30'
        : 'bg-white dark:bg-slate-900/90 border-slate-200 dark:border-slate-700/60'
    }`}>
      <div className={`w-6 h-6 rounded-full flex items-center justify-center text-white text-[11px] font-extrabold shrink-0 shadow-sm ${
        isDemo ? 'bg-gradient-to-br from-purple-500 to-indigo-600' : 'bg-gradient-to-br from-brand-500 to-indigo-600'
      }`}>
        {user.name && user.name.toLowerCase().includes('arul') ? 'M' : (user.name ? user.name.charAt(0).toUpperCase() : 'A')}
      </div>
      <div className="flex flex-col leading-tight">
        <div className="flex items-center gap-1">
          <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate max-w-[70px] sm:max-w-[120px]">
            {user.name && user.name.toLowerCase().includes('arul') ? 'Master Admin' : (user.name || 'Master Admin')}
          </span>
          {isDemo && (
            <span className="px-1.5 py-0.2 text-[8px] font-black rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/40 uppercase tracking-widest font-mono">
              DEMO
            </span>
          )}
        </div>
        <span className="text-[10px] font-medium truncate max-w-[70px] sm:max-w-[120px] hidden sm:inline text-slate-500 dark:text-slate-400">
          {isDemo ? 'Isolated • 0 DB Queries' : (user.role === 'admin' ? 'Master Admin' : user.assignedCourse || user.role || 'Team Member')}
        </span>
      </div>
      <button
        onClick={handleLogout}
        disabled={loggingOut}
        title={`Sign out (${user.email})`}
        className="group flex items-center gap-1 sm:gap-1.5 ml-0.5 sm:ml-1 px-2 sm:px-3 py-1 rounded-full text-[11px] sm:text-xs font-bold bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/30 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30 transition-all cursor-pointer disabled:opacity-50 shrink-0"
      >
        <LogOut size={12} className="sm:w-3.5 sm:h-3.5 transition-transform group-hover:animate-[signoutShake_0.35s_ease-in-out]" />
        <span className="hidden sm:inline">{loggingOut ? 'Signing out...' : 'Sign Out'}</span>
      </button>
      <style jsx global>{`
        @keyframes signoutShake {
          0%, 100% { transform: translateX(0); }
          25% { transform: translateX(-2px) rotate(-4deg); }
          50% { transform: translateX(2px) rotate(4deg); }
          75% { transform: translateX(-1px) rotate(-2deg); }
        }
      `}</style>
    </div>
  );
}

