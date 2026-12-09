import React, { useState } from 'react';
import { Eye, EyeOff, Gamepad2, Lock, LogIn, ShieldCheck, User, UserPlus } from 'lucide-react';
import type { AuthAccount } from '../types/cafe';
import { bootstrapManagerAccount, loginWithUsernamePassword } from '../lib/authApi';

interface LoginScreenProps {
  needsSetup: boolean;
  startupError?: string | null;
  onAuthenticated: (token: string, user: AuthAccount) => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  needsSetup,
  startupError,
  onAuthenticated,
}) => {
  const [username, setUsername] = useState(needsSetup ? 'admin' : '');
  const [displayName, setDisplayName] = useState(needsSetup ? 'المدير' : '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (needsSetup && password !== confirmPassword) {
      setError('كلمتا المرور غير متطابقتين');
      return;
    }

    setBusy(true);
    try {
      const session = needsSetup
        ? await bootstrapManagerAccount({
            username: username.trim(),
            displayName: displayName.trim() || 'المدير',
            password,
          })
        : await loginWithUsernamePassword({
            username: username.trim(),
            password,
          });
      onAuthenticated(session.token, session.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل الدخول');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-[#09090b] text-zinc-100 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-2xl bg-[#11131a] border border-zinc-800/90 shadow-2xl p-6 sm:p-7 space-y-6">
        {/* Brand Header */}
        <div className="flex flex-col items-center text-center space-y-2.5">
          <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
            <Gamepad2 className="w-7 h-7" />
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-extrabold text-white">
              بلايستيشن كافيه الياسمين
            </h1>
            <p className="text-xs text-zinc-400 mt-0.5">
              {needsSetup
                ? 'إعداد حساب المدير الأول لتأمين النظام'
                : 'تسجيل الدخول باسم المستخدم وكلمة المرور'}
            </p>
          </div>
        </div>

        {needsSetup && (
          <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-3.5 py-2.5 text-xs text-amber-200 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span>
              التشغيل الأول: أنشئ حساب المدير الرئيسي الآن. يمكنك لاحقاً إضافة حسابات للموظفين من
              صفحة الإعدادات.
            </span>
          </div>
        )}

        {(error || startupError) && (
          <div className="rounded-xl bg-rose-500/15 border border-rose-500/40 px-3.5 py-2.5 text-xs font-bold text-rose-300">
            {error || startupError}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {needsSetup && (
            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                الاسم الظاهر
              </label>
              <input
                type="text"
                required
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="مثال: المدير"
                className="w-full min-h-[46px] rounded-xl bg-zinc-900 border border-zinc-800 focus:border-emerald-500 focus:outline-none px-3.5 text-sm text-white"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
              اسم المستخدم
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-zinc-500 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                required
                dir="ltr"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
                className="w-full min-h-[46px] rounded-xl bg-zinc-900 border border-zinc-800 focus:border-emerald-500 focus:outline-none pr-10 pl-3.5 text-sm text-white text-left"
              />
            </div>
            {needsSetup && (
              <p className="text-[11px] text-zinc-500 mt-1">
                أحرف إنجليزية وأرقام فقط (3 إلى 32 حرفاً)
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
              كلمة المرور
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-zinc-500 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete={needsSetup ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full min-h-[46px] rounded-xl bg-zinc-900 border border-zinc-800 focus:border-emerald-500 focus:outline-none pr-10 pl-11 text-sm text-white"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1.5 text-zinc-400 hover:text-zinc-200"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {needsSetup && (
            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                تأكيد كلمة المرور
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-zinc-500 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full min-h-[46px] rounded-xl bg-zinc-900 border border-zinc-800 focus:border-emerald-500 focus:outline-none pr-10 pl-3.5 text-sm text-white"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-[48px] flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-extrabold transition-colors"
          >
            {needsSetup ? <UserPlus className="w-4 h-4" /> : <LogIn className="w-4 h-4" />}
            <span>
              {busy
                ? 'جاري التحقق...'
                : needsSetup
                ? 'إنشاء حساب المدير والدخول'
                : 'تسجيل الدخول'}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
};
