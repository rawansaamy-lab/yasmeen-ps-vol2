import React, { useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Edit3,
  Gamepad2,
  Minus,
  Pause,
  Percent,
  Play,
  Plus,
  Receipt,
  Trophy,
  User,
  Users,
} from 'lucide-react';
import type { BillingType, CafeSettings, PlayMode, Station } from '../types/cafe';
import {
  calculateDiscountAmount,
  calculatePlayCost,
  formatDiscountLabel,
  formatDurationHMS,
  formatMinutesArabic,
  formatMoney,
  getPlayModeLabel,
  getTotalActiveMs,
  getTotalElapsedMinutes,
  round2,
} from '../lib/billing';

interface StationCardProps {
  station: Station;
  settings: CafeSettings;
  nowMs: number;
  busy: boolean;
  onStart: (
    station: Station,
    mode: PlayMode,
    billingType: BillingType,
    customerName: string
  ) => void;
  onPause: (station: Station) => void;
  onResume: (station: Station) => void;
  onSwitchMode: (station: Station, newMode: PlayMode) => void;
  onUpdateMatchCount: (station: Station, matchCount: number) => void;
  onUpdateCustomer: (station: Station, customerName: string) => void;
  onOpenDiscount: (station: Station) => void;
  onOpenTransfer: (station: Station) => void;
  onOpenCheckout: (station: Station) => void;
}

export const StationCard: React.FC<StationCardProps> = ({
  station,
  settings,
  nowMs,
  busy,
  onStart,
  onPause,
  onResume,
  onSwitchMode,
  onUpdateMatchCount,
  onUpdateCustomer,
  onOpenDiscount,
  onOpenTransfer,
  onOpenCheckout,
}) => {
  const [billingType, setBillingType] = useState<BillingType>('hourly');
  const [selectedMode, setSelectedMode] = useState<PlayMode>('single');
  const [customerInput, setCustomerInput] = useState('');
  const [editingCustomer, setEditingCustomer] = useState(false);
  const [editCustomerVal, setEditCustomerVal] = useState('');

  const singleMatchRate = settings.singleMatchRate ?? 10;
  const multiMatchRate = settings.multiMatchRate ?? 20;

  const isAvailable = station.status === 'available' || !station.activeSession;
  const isRunning = station.status === 'running' && !!station.activeSession;
  const isPaused = station.status === 'paused' && !!station.activeSession;
  const session = station.activeSession;
  const isMatchSession = session?.billingType === 'match';

  const activeMs = session ? getTotalActiveMs(session, nowMs) : 0;
  const elapsedMinutes = session ? getTotalElapsedMinutes(session, nowMs) : 0;
  const playCost = session ? calculatePlayCost(session, nowMs) : 0;
  const discountAmount = session?.discount
    ? calculateDiscountAmount(playCost, session.discount.type, session.discount.value)
    : 0;
  const liveTotal = round2(Math.max(0, playCost - discountAmount));

  const handleStartClick = () => {
    onStart(station, selectedMode, billingType, customerInput.trim());
    setCustomerInput('');
  };

  const handleSaveCustomer = () => {
    onUpdateCustomer(station, editCustomerVal.trim());
    setEditingCustomer(false);
  };

  return (
    <div
      className={`rounded-2xl border p-4 sm:p-5 flex flex-col justify-between gap-4 transition-colors ${
        isRunning
          ? 'bg-[#131722] border-purple-500/40'
          : isPaused
          ? 'bg-[#16171d] border-amber-500/40'
          : 'bg-[#11131a] border-zinc-800/90 hover:border-zinc-700'
      }`}
    >
      {/* Header Row */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 border ${
              isRunning
                ? 'bg-purple-500/15 border-purple-500/30 text-purple-400'
                : isPaused
                ? 'bg-amber-500/15 border-amber-500/30 text-amber-400'
                : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
            }`}
          >
            {isMatchSession ? <Trophy className="w-5 h-5" /> : <Gamepad2 className="w-5 h-5" />}
          </div>
          <div className="min-w-0">
            <h3 className="text-lg font-extrabold text-white truncate">{station.name}</h3>
            <div className="flex items-center gap-1.5 text-xs text-zinc-400">
              {isAvailable ? (
                <span className="text-emerald-400 font-semibold">متاح للتشغيل</span>
              ) : isRunning ? (
                <>
                  <span className="text-purple-400 font-semibold">مشغول</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {isMatchSession ? 'ماتش ' : ''}
                    {getPlayModeLabel(session!.mode)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num">
                    {formatMoney(session!.hourlyRate, settings.currency)}
                    {isMatchSession ? '/ماتش' : '/س'}
                  </span>
                </>
              ) : (
                <>
                  <span className="text-amber-400 font-semibold">متوقف مؤقتاً</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {isMatchSession ? 'ماتش ' : ''}
                    {getPlayModeLabel(session!.mode)}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {!isAvailable && session && (
          <div className="flex items-center gap-1 bg-zinc-900/90 p-1 rounded-xl border border-zinc-800 shrink-0">
            <button
              type="button"
              disabled={busy}
              onClick={() => onSwitchMode(station, 'single')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                session.mode === 'single'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              فردي
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onSwitchMode(station, 'multi')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                session.mode === 'multi'
                  ? 'bg-purple-500/25 text-purple-300'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              مالتي
            </button>
          </div>
        )}
      </div>

      {/* Body */}
      {isAvailable ? (
        <div className="space-y-3">
          {/* Billing Type Toggle: Hourly vs Match */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-zinc-950/80 border border-zinc-800/80">
            <button
              type="button"
              onClick={() => setBillingType('hourly')}
              className={`min-h-[38px] rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                billingType === 'hourly'
                  ? 'bg-zinc-800 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              بالساعة ({settings.singleRate} / {settings.multiRate})
            </button>
            <button
              type="button"
              onClick={() => setBillingType('match')}
              className={`min-h-[38px] rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                billingType === 'match'
                  ? 'bg-zinc-800 text-emerald-300'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              ماتش ({singleMatchRate} / {multiMatchRate})
            </button>
          </div>

          {/* Single vs Multi */}
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-zinc-900/80 border border-zinc-800/80">
            <button
              type="button"
              onClick={() => setSelectedMode('single')}
              className={`min-h-[44px] flex items-center justify-center gap-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                selectedMode === 'single'
                  ? 'bg-emerald-600 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <User className="w-4 h-4 shrink-0" />
              <span>
                {billingType === 'match'
                  ? `ماتش فردي · ${singleMatchRate}`
                  : `فردي · ${settings.singleRate}`}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedMode('multi')}
              className={`min-h-[44px] flex items-center justify-center gap-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                selectedMode === 'multi'
                  ? 'bg-purple-600 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Users className="w-4 h-4 shrink-0" />
              <span>
                {billingType === 'match'
                  ? `ماتش مالتي · ${multiMatchRate}`
                  : `مالتي · ${settings.multiRate}`}
              </span>
            </button>
          </div>

          <input
            type="text"
            value={customerInput}
            onChange={(e) => setCustomerInput(e.target.value)}
            maxLength={80}
            placeholder="اسم العميل (اختياري)..."
            className="w-full min-h-[44px] rounded-xl bg-zinc-900/80 border border-zinc-800 px-3.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500/60"
          />

          <button
            type="button"
            disabled={busy}
            onClick={handleStartClick}
            className="w-full min-h-[48px] flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-sm transition-colors"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>{billingType === 'match' ? 'بدء ماتش جديد' : 'بدء جلسة جديدة'}</span>
          </button>
        </div>
      ) : (
        session && (
          <div className="space-y-3.5">
            {/* Live Timer/Matches & Cost Display */}
            <div className="grid grid-cols-2 gap-3 py-3 px-3.5 rounded-xl bg-[#0b0d12] border border-zinc-800/80">
              {isMatchSession ? (
                <div>
                  <div className="text-[11px] text-zinc-400 mb-1">عدد الماتشات</div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy || (session.matchCount || 1) <= 1}
                      onClick={() =>
                        onUpdateMatchCount(station, Math.max(1, (session.matchCount || 1) - 1))
                      }
                      className="w-8 h-8 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 flex items-center justify-center text-zinc-100"
                      aria-label="إنقاص ماتش"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-mono-num text-xl font-extrabold text-white min-w-[2ch] text-center">
                      {session.matchCount || 1}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onUpdateMatchCount(station, (session.matchCount || 1) + 1)}
                      className="w-8 h-8 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-500/40 flex items-center justify-center text-emerald-300"
                      aria-label="زيادة ماتش"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="text-[11px] text-zinc-500 font-mono-num mt-1">
                    الوقت: {formatDurationHMS(activeMs)}
                  </div>
                </div>
              ) : (
                <div>
                  <div className="text-[11px] text-zinc-400 mb-0.5">الوقت المنقضي</div>
                  <div className="font-mono-num text-xl sm:text-2xl font-bold text-white tracking-tight">
                    {formatDurationHMS(activeMs)}
                  </div>
                  <div className="text-[11px] text-zinc-500 font-mono-num">
                    {formatMinutesArabic(elapsedMinutes)}
                  </div>
                </div>
              )}

              <div className="text-left">
                <div className="text-[11px] text-zinc-400 mb-0.5">
                  {discountAmount > 0 ? 'الصافي بعد الخصم' : 'التكلفة الحالية'}
                </div>
                <div className="font-mono-num text-xl sm:text-2xl font-extrabold text-emerald-400 tracking-tight">
                  {formatMoney(liveTotal, settings.currency)}
                </div>
                {discountAmount > 0 && (
                  <div className="text-[11px] text-amber-300 font-mono-num">
                    الأصل {formatMoney(playCost, settings.currency)} · خصم{' '}
                    {formatDiscountLabel(
                      session.discount?.type,
                      session.discount?.value,
                      settings.currency
                    )}
                  </div>
                )}
                <div className="text-[11px] text-zinc-500 font-mono-num">
                  {isMatchSession
                    ? `${session.matchCount || 1} ماتش × ${formatMoney(session.hourlyRate, settings.currency)}`
                    : `${formatMoney(session.hourlyRate, settings.currency)} / ساعة`}
                </div>
              </div>
            </div>

            {/* Customer Row */}
            <div className="flex items-center justify-between gap-2 text-xs">
              {editingCustomer ? (
                <div className="flex items-center gap-1.5 flex-1">
                  <input
                    type="text"
                    value={editCustomerVal}
                    onChange={(e) => setEditCustomerVal(e.target.value)}
                    maxLength={80}
                    placeholder="اسم العميل..."
                    className="flex-1 min-h-[36px] rounded-lg bg-zinc-900 border border-zinc-700 px-2.5 text-xs text-zinc-100 focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={handleSaveCustomer}
                    className="p-2 rounded-lg bg-emerald-600 text-white hover:bg-emerald-500"
                    aria-label="حفظ"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setEditCustomerVal(session.customerName || '');
                    setEditingCustomer(true);
                  }}
                  className="flex items-center gap-1.5 text-zinc-300 hover:text-white py-1 truncate"
                >
                  <Edit3 className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                  <span className="truncate">
                    {session.customerName ? `العميل: ${session.customerName}` : 'إضافة اسم عميل'}
                  </span>
                </button>
              )}
            </div>

            {/* Action Buttons */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              {isRunning ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onPause(station)}
                  className="min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-bold transition-colors whitespace-nowrap"
                >
                  <Pause className="w-4 h-4 shrink-0" />
                  <span>إيقاف مؤقت</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onResume(station)}
                  className="min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-bold transition-colors whitespace-nowrap"
                >
                  <Play className="w-4 h-4 shrink-0" />
                  <span>استكمال</span>
                </button>
              )}

              <button
                type="button"
                disabled={busy}
                onClick={() => onOpenTransfer(station)}
                className="min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-xs font-bold transition-colors whitespace-nowrap"
              >
                <ArrowLeftRight className="w-4 h-4 shrink-0" />
                <span>نقل جهاز</span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => onOpenDiscount(station)}
                className={`min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl border text-xs font-bold transition-colors whitespace-nowrap ${
                  discountAmount > 0
                    ? 'bg-amber-500/20 hover:bg-amber-500/30 border-amber-500/40 text-amber-300'
                    : 'bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-zinc-200'
                }`}
              >
                <Percent className="w-4 h-4 shrink-0" />
                <span>{discountAmount > 0 ? 'تعديل الخصم' : 'تطبيق خصم'}</span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => onOpenCheckout(station)}
                className="min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold transition-colors whitespace-nowrap"
              >
                <Receipt className="w-4 h-4 shrink-0" />
                <span>إنهاء وحساب</span>
              </button>
            </div>
          </div>
        )
      )}
    </div>
  );
};
