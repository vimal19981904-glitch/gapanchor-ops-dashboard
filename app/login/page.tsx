'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Lock, Mail, ArrowRight, CheckCircle2, LogOut, User, ShieldCheck, Sparkles } from 'lucide-react';
import { toast } from 'sonner';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  const checkUserSession = async () => {
    try {
      const res = await fetch('/api/auth/me');
      const data = await res.json();
      if (data.success && data.user) {
        setCurrentUser(data.user);
      } else {
        setCurrentUser(null);
      }
    } catch {
      setCurrentUser(null);
    }
  };

  useEffect(() => {
    checkUserSession();
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      toast.error('Please enter email and password');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });

      const data = await res.json();
      if (data.success) {
        toast.success(`Welcome back, ${data.user.name}!`);
        setCurrentUser(data.user);
        router.push('/enquiries');
      } else {
        toast.error(data.error || 'Login failed');
      }
    } catch (err: any) {
      toast.error(err.message || 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  const handleSignOut = async () => {
    setLoggingOut(true);
    try {
      const res = await fetch('/api/auth/logout', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        toast.success('Signed out successfully');
        setCurrentUser(null);
        setEmail('');
        setPassword('');
      } else {
        toast.error('Sign out failed');
      }
    } catch (err: any) {
      toast.error(err.message || 'Sign out failed');
    } finally {
      setLoggingOut(false);
    }
  };

  const setDemoAccount = (empEmail: string) => {
    setEmail(empEmail);
    if (empEmail === 'admin@gapanchor.com') {
      setPassword('admin123#password');
    } else if (empEmail === 'demo@gapanchor.com') {
      setPassword('demo');
    } else {
      setPassword('employee123#password');
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 text-white">
      <div className="w-full max-w-md glass-card p-8 rounded-3xl border border-white/10 shadow-2xl animate-fade-in backdrop-blur-xl">
        <div className="text-center mb-6">
          <img src="/gaplink-logo-light.svg" alt="GapLink" className="h-[40px] w-auto mx-auto mb-3 dark:hidden" />
          <img src="/gaplink-logo-dark.svg" alt="GapLink" className="h-[40px] w-auto mx-auto mb-3 hidden dark:block" />
          <h1 className="text-2xl font-extrabold tracking-tight bg-gradient-to-r from-white via-slate-200 to-slate-400 bg-clip-text text-transparent">
            GapLink
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Your Agentic CRM &amp; Lead Intelligence Hub
          </p>
        </div>

        {/* Active Session Status Banner */}
        {currentUser && (
          <div className="mb-6 p-4 rounded-2xl bg-slate-800/80 border border-emerald-500/30 text-xs space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-emerald-400 font-bold">
                <ShieldCheck size={16} />
                <span>Currently Signed In</span>
              </div>
              <button
                onClick={() => router.push('/enquiries')}
                className="text-[11px] font-bold text-cyan-400 hover:underline"
              >
                Go to Dashboard &rarr;
              </button>
            </div>
            <div className="flex items-center justify-between pt-1 border-t border-white/10">
              <div>
                <div className="font-bold text-white text-sm">
                  {currentUser.name && currentUser.name.toLowerCase().includes('arul') ? 'Master Admin' : (currentUser.name || 'Master Admin')}
                </div>
                <div className="text-[11px] text-slate-400">{currentUser.email}</div>
              </div>
              <button
                onClick={handleSignOut}
                disabled={loggingOut}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30 font-bold transition-all text-xs cursor-pointer disabled:opacity-50"
              >
                <LogOut size={13} className={loggingOut ? 'animate-spin' : ''} />
                <span>{loggingOut ? 'Signing Out...' : 'Sign Out'}</span>
              </button>
            </div>
          </div>
        )}

        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">Employee Email</label>
            <div className="relative">
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="employee.a@gapanchor.com"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-white/10 bg-white/5 text-xs text-white placeholder-slate-500 outline-none focus:border-brand-500 focus:bg-white/10 transition-all"
              />
              <Mail size={16} className="absolute left-3.5 top-3 text-slate-400" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">Password</label>
            <div className="relative">
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-white/10 bg-white/5 text-xs text-white placeholder-slate-500 outline-none focus:border-brand-500 focus:bg-white/10 transition-all"
              />
              <Lock size={16} className="absolute left-3.5 top-3 text-slate-400" />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 dark:bg-gradient-to-r dark:from-brand-500 dark:to-indigo-600 dark:hover:from-brand-400 dark:hover:to-indigo-500 text-white shadow-sm dark:shadow-lg dark:shadow-brand-500/25 transition-all disabled:opacity-50 mt-6 cursor-pointer"
          >
            <span>{loading ? 'Authenticating...' : 'Sign In to Portal'}</span>
            <ArrowRight size={15} />
          </button>
        </form>

        {/* Quick Demo Accounts */}
        <div className="mt-8 pt-6 border-t border-white/10">
          <span className="text-[10px] font-bold tracking-wider uppercase text-slate-400 block mb-3">
            Quick Select Employee Accounts:
          </span>
          <div className="space-y-2">
            {[
              { name: 'Employee A (Manhattan WMS)', email: 'employee.a@gapanchor.com' },
              { name: 'Employee B (Blue Yonder & Kinaxis)', email: 'employee.b@gapanchor.com' },
              { name: 'Employee C (SAP S/4HANA)', email: 'employee.c@gapanchor.com' },
              { name: 'Master Admin', email: 'admin@gapanchor.com' },
              { name: 'Demo Account (Full Showcase)', email: 'demo@gapanchor.com', isDemo: true, badge: '100% DB-Free Demo' },
            ].map((acc, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setDemoAccount(acc.email)}
                className={`w-full text-left p-2.5 rounded-xl border transition-all flex items-center justify-between cursor-pointer ${
                  acc.isDemo
                    ? 'border-indigo-200 bg-[#EEF2FF] hover:border-indigo-300 dark:border-purple-500/40 dark:bg-gradient-to-r dark:from-purple-950/50 dark:via-indigo-950/40 dark:to-slate-900 dark:hover:border-purple-400 shadow-sm dark:shadow-lg dark:shadow-purple-500/10'
                    : 'border-white/5 bg-white/5 hover:bg-white/10'
                }`}
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">{acc.name}</span>
                    {acc.isDemo && (
                      <span className="px-1.5 py-0.5 text-[9px] font-black rounded-md bg-indigo-100 text-indigo-700 border border-indigo-200 dark:bg-purple-500/20 dark:text-purple-300 dark:border-purple-500/40 uppercase tracking-widest flex items-center gap-1 font-mono">
                        <Sparkles size={10} className="text-indigo-500 dark:text-purple-400 animate-pulse" /> {acc.badge}
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-400">{acc.email}</div>
                </div>
                <CheckCircle2 size={14} className={acc.isDemo ? 'text-indigo-600 dark:text-purple-400 shrink-0' : 'text-brand-400 shrink-0'} />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
