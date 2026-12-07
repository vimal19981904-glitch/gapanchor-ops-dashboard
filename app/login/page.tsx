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
        try {
          window.sessionStorage.setItem('gapanchor_user_cache', JSON.stringify(data.user));
        } catch {}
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
      setPassword('');
    } else if (empEmail === 'demo@gapanchor.com') {
      setPassword('demo');
    } else {
      setPassword('employee123#password');
    }
  };

  return (
    <div
      data-login-obsidian="true"
      className="min-h-screen flex items-center justify-center p-4 sm:p-6 text-white"
      style={{
        backgroundColor: '#0B101B',
      }}
    >
      <div className="w-full max-w-md px-4 py-6 sm:p-8 animate-fade-in">
        <div className="text-center mb-6">
          <img
            src="/gaplink-og.png"
            alt="GapLink — Your Agentic CRM"
            className="w-72 sm:w-80 h-auto mx-auto -mt-3 -mb-2 select-none"
            style={{
              WebkitMaskImage:
                'radial-gradient(closest-side, rgba(0,0,0,1) 52%, rgba(0,0,0,0.82) 72%, rgba(0,0,0,0) 99%)',
              maskImage:
                'radial-gradient(closest-side, rgba(0,0,0,1) 52%, rgba(0,0,0,0.82) 72%, rgba(0,0,0,0) 99%)',
            }}
          />
          <h1 className="sr-only">GapLink</h1>
          <p className="text-xs font-medium tracking-wide text-slate-400">
            Your Agentic CRM &amp; Lead Intelligence Hub
          </p>
        </div>

        {/* Active Session Status Banner */}
        {currentUser && (
          <div className="mb-6 p-4 rounded-2xl bg-white/[0.04] border border-emerald-500/35 text-xs space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-emerald-400 font-bold">
                <ShieldCheck size={16} />
                <span>Currently Signed In</span>
              </div>
              <button
                onClick={() => router.push('/enquiries')}
                className="text-[11px] font-bold text-cyan-400 hover:underline cursor-pointer"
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
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Employee Email</label>
            <div className="relative">
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="employee.a@gapanchor.com"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-white/12 bg-white/[0.04] text-xs text-white placeholder-slate-500 outline-none focus:border-indigo-400 focus:bg-white/[0.07] transition-all"
              />
              <Mail size={16} className="absolute left-3.5 top-3 text-slate-400" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Password</label>
            <div className="relative">
              <input
                type="password"
                required
                autoComplete={email.trim().toLowerCase() === 'admin@gapanchor.com' ? 'off' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-white/12 bg-white/[0.04] text-xs text-white placeholder-slate-500 outline-none focus:border-indigo-400 focus:bg-white/[0.07] transition-all"
              />
              <Lock size={16} className="absolute left-3.5 top-3 text-slate-400" />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-xs font-bold bg-gradient-to-r from-indigo-500 to-violet-600 hover:from-indigo-400 hover:to-violet-500 text-white shadow-lg shadow-indigo-500/25 transition-all disabled:opacity-50 mt-6 cursor-pointer"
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
                    ? 'border-indigo-400/35 bg-gradient-to-r from-indigo-950/70 via-purple-950/50 to-slate-900/80 hover:border-indigo-400/60 shadow-lg shadow-indigo-500/10'
                    : 'border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.08]'
                }`}
              >
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-xs text-slate-100">{acc.name}</span>
                    {acc.isDemo && (
                      <span className="px-1.5 py-0.5 text-[9px] font-black rounded-md bg-purple-500/25 text-purple-200 border border-purple-400/40 uppercase tracking-widest flex items-center gap-1 font-mono">
                        <Sparkles size={10} className="text-purple-300" /> {acc.badge}
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-400">{acc.email}</div>
                </div>
                <CheckCircle2 size={14} className={acc.isDemo ? 'text-purple-300 shrink-0' : 'text-indigo-400 shrink-0'} />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
