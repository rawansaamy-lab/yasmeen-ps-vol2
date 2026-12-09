import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, Percent, Trash2, X } from 'lucide-react';
import type {
  CafeSettings,
  DiscountType,
  SessionDiscount,
  Station,
  UserRole,
} from '../types/cafe';
import {
  calculateDiscountAmount,
  calculatePlayCost,
  formatDiscountLabel,
  formatDurationHMS,
  formatMinutesArabic,
  formatMoney,
  getDiscountLimits,
  getPlayModeLabel,
  getTotalActiveMs,
  getTotalElapsedMinutes,
  round2,
  validateDiscountInput,
} from '../lib/billing';

/* ==================== TRANSFER MODAL ==================== */
interface TransferModalProps {
  fromStation: Station;
  allStations: Station[];
  onTransfer: (toStation: Station) => Promise<void>;
  onClose: () => void;
}

export const TransferModal: React.FC<TransferModalProps> = ({
  fromStation,
  allStations,
  onTransfer,
  onClose,
}) => {
  const [transferring, setTransferring] = useState(false);
  const availableTargets = allStations.filter(
    (s) => s.id !== fromStation.id && s.status === 'available'
  );

  const handleSelect = async (target: Station) => {
    setTransferring(true);
    try {
      await onTransfer(target);
      onClose();
    } finally {
      setTransferring(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-[#11131a] border border-zinc-800 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ArrowLeftRight className="w-5 h-5 text-emerald-400" />
            <h3 className="text-base font-bold text-white">نقل جلسة {fromStation.name}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-zinc-400">
          اختر الجهاز المتاح لنقل الجلسة إليه بنفس الوقت والتكلفة:
        </p>

        {availableTargets.length === 0 ? (
          <div className="py-8 text-center text-sm text-zinc-400 border border-dashed border-zinc-800 rounded-xl">
            جميع الأجهزة الأخرى مشغولة حالياً
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            {availableTargets.map((target) => (
              <button
                key={target.id}
                type="button"
                disabled={transferring}
                onClick={() => handleSelect(target)}
                className="min-h-[52px] rounded-xl bg-zinc-900 hover:bg-emerald-600/20 border border-zinc-800 hover:border-emerald-500/50 text-sm font-bold text-white transition-colors"
              >
                {target.name}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

/* ==================== DISCOUNT MODAL ==================== */
interface DiscountModalProps {
  title: string;
  subtitle: string;
  originalTotal: number;
  initialDiscount?: SessionDiscount | null;
  settings: CafeSettings;
  userRole: UserRole;
  actorName: string;
  actorUid: string;
  isCorrection?: boolean;
  onApply: (discount: SessionDiscount | null, reason: string) => Promise<void>;
  onClose: () => void;
}

const PERCENT_PRESETS = [10, 20, 50];
const FIXED_PRESETS = [10, 20];

export const DiscountModal: React.FC<DiscountModalProps> = ({
  title,
  subtitle,
  originalTotal,
  initialDiscount,
  settings,
  userRole,
  actorName,
  actorUid,
  isCorrection = false,
  onApply,
  onClose,
}) => {
  const [discountType, setDiscountType] = useState<DiscountType>(
    initialDiscount?.type || 'percentage'
  );
  const [valueStr, setValueStr] = useState<string>(
    initialDiscount && initialDiscount.value > 0 ? String(initialDiscount.value) : ''
  );
  const [reason, setReason] = useState<string>(
    isCorrection ? '' : initialDiscount?.reason || ''
  );
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const limits = getDiscountLimits(settings);
  const parsedValue = valueStr.trim() === '' ? 0 : parseFloat(valueStr);

  const validation = useMemo(
    () =>
      validateDiscountInput({
        type: discountType,
        value: Number.isNaN(parsedValue) ? -1 : parsedValue,
        originalTotal,
        reason,
        role: userRole,
        settings,
        isCorrection,
      }),
    [discountType, parsedValue, originalTotal, reason, userRole, settings, isCorrection]
  );

  const finalAmount = round2(Math.max(0, originalTotal - validation.discountAmount));

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (parsedValue <= 0) {
      setSubmitError('يرجى إدخال قيمة خصم أكبر من صفر أو استخدام زر إزالة الخصم');
      return;
    }
    if (!validation.valid) {
      setSubmitError(validation.error);
      return;
    }
    setSubmitting(true);
    try {
      const nextDiscount: SessionDiscount = {
        type: discountType,
        value: round2(parsedValue),
        reason: reason.trim(),
        appliedByName: actorName,
        appliedByUid: actorUid,
        appliedAtMs: Date.now(),
      };
      await onApply(nextDiscount, reason.trim());
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'تعذر تطبيق الخصم');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemove = async () => {
    setSubmitError(null);
    if (isCorrection && !reason.trim()) {
      setSubmitError('يرجى كتابة سبب إزالة / تصحيح الخصم بعد الدفع');
      return;
    }
    setSubmitting(true);
    try {
      await onApply(null, reason.trim());
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'تعذر إزالة الخصم');
    } finally {
      setSubmitting(false);
    }
  };

  const presets = discountType === 'percentage' ? PERCENT_PRESETS : FIXED_PRESETS;

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4">
      <form
        onSubmit={handleApply}
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-[#11131a] border border-zinc-800 max-h-[92vh] flex flex-col"
      >
        <div className="flex items-center justify-between p-5 border-b border-zinc-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Percent className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-white">{title}</h3>
              <p className="text-xs text-zinc-400">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {/* Role Limit Info */}
          <div className="rounded-xl bg-zinc-900/80 border border-zinc-800 px-3.5 py-2.5 text-xs text-zinc-300 flex items-center justify-between gap-2">
            {userRole === 'staff' ? (
              <span>
                حد الموظف المسموح: حتى{' '}
                <strong className="font-mono-num text-amber-300">{limits.maxPercent}%</strong> أو{' '}
                <strong className="font-mono-num text-amber-300">
                  {formatMoney(limits.maxFixed, settings.currency)}
                </strong>
              </span>
            ) : (
              <span className="text-emerald-400 font-semibold">
                صلاحية المدير: خصم مرن بدون حد أقصى
              </span>
            )}
          </div>

          {/* Discount Type Toggle */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-zinc-950 border border-zinc-800">
            <button
              type="button"
              onClick={() => {
                setDiscountType('percentage');
                setValueStr('');
                setSubmitError(null);
              }}
              className={`min-h-[40px] rounded-lg text-xs font-bold transition-colors ${
                discountType === 'percentage'
                  ? 'bg-emerald-600 text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              نسبة مئوية (%)
            </button>
            <button
              type="button"
              onClick={() => {
                setDiscountType('fixed');
                setValueStr('');
                setSubmitError(null);
              }}
              className={`min-h-[40px] rounded-lg text-xs font-bold transition-colors ${
                discountType === 'fixed'
                  ? 'bg-purple-600 text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              مبلغ ثابت ({settings.currency === 'EGP' ? 'ج.م' : settings.currency})
            </button>
          </div>

          {/* Presets + Custom Input */}
          <div className="space-y-2">
            <label className="block text-xs text-zinc-400">
              {discountType === 'percentage' ? 'نسب سريعة أو قيمة مخصصة' : 'مبالغ سريعة أو قيمة مخصصة'}
            </label>
            <div className="flex flex-wrap gap-2">
              {presets.map((preset) => {
                const disabledForStaff =
                  userRole === 'staff' &&
                  (discountType === 'percentage'
                    ? preset > limits.maxPercent
                    : preset > limits.maxFixed);
                const selected = parsedValue === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    disabled={disabledForStaff}
                    onClick={() => {
                      setValueStr(String(preset));
                      setSubmitError(null);
                    }}
                    className={`min-h-[40px] px-3.5 rounded-xl border text-xs font-mono-num font-bold transition-colors ${
                      selected
                        ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-200 hover:border-zinc-700'
                    } disabled:opacity-35 disabled:cursor-not-allowed`}
                  >
                    {discountType === 'percentage'
                      ? `${preset}%`
                      : formatMoney(preset, settings.currency)}
                  </button>
                );
              })}
            </div>

            <div className="relative">
              <input
                type="number"
                min="0"
                max={discountType === 'percentage' ? 100 : 100000}
                step="0.5"
                value={valueStr}
                onChange={(e) => {
                  setValueStr(e.target.value);
                  setSubmitError(null);
                }}
                placeholder={
                  discountType === 'percentage'
                    ? 'أدخل نسبة الخصم (مثال: 15)...'
                    : 'أدخل مبلغ الخصم...'
                }
                className="w-full min-h-[46px] rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 text-sm font-mono-num font-bold text-white focus:outline-none focus:border-amber-500"
              />
            </div>
          </div>

          {/* Live Calculation Breakdown */}
          <div className="grid grid-cols-3 gap-2 p-3.5 rounded-xl bg-[#0b0d12] border border-zinc-800">
            <div>
              <div className="text-[11px] text-zinc-400">السعر الأصلي</div>
              <div className="font-mono-num text-sm font-bold text-zinc-200 mt-0.5">
                {formatMoney(originalTotal, settings.currency)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-zinc-400">قيمة الخصم</div>
              <div className="font-mono-num text-sm font-bold text-amber-400 mt-0.5">
                -{formatMoney(validation.discountAmount, settings.currency)}
              </div>
            </div>
            <div className="text-left">
              <div className="text-[11px] text-zinc-400">السعر النهائي</div>
              <div className="font-mono-num text-sm font-extrabold text-emerald-400 mt-0.5">
                {formatMoney(finalAmount, settings.currency)}
              </div>
            </div>
          </div>

          {/* Reason Input */}
          <div>
            <label className="block text-xs text-zinc-400 mb-1.5">
              سبب الخصم{' '}
              {validation.requiresReason ? (
                <span className="text-amber-400 font-bold">(إلزامي)</span>
              ) : (
                <span className="text-zinc-500">(اختياري)</span>
              )}
            </label>
            <input
              type="text"
              maxLength={200}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setSubmitError(null);
              }}
              placeholder={
                isCorrection
                  ? 'سبب تصحيح الخصم بعد الدفع (إلزامي)...'
                  : 'مثال: عميل دائم / تعويض وقت انتظار...'
              }
              className="w-full min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-amber-500"
            />
          </div>

          {(submitError || (!validation.valid && parsedValue > 0)) && (
            <div className="rounded-xl bg-rose-500/15 border border-rose-500/40 px-3.5 py-2.5 text-xs font-semibold text-rose-300">
              {submitError || validation.error}
            </div>
          )}
        </div>

        <div className="p-5 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-2 bg-[#0d1016] rounded-b-2xl">
          {initialDiscount && initialDiscount.value > 0 ? (
            <button
              type="button"
              disabled={submitting}
              onClick={handleRemove}
              className="min-h-[44px] px-3.5 inline-flex items-center gap-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-xs font-bold"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>إزالة الخصم</span>
            </button>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={submitting || !validation.valid || parsedValue <= 0}
              className="min-h-[44px] px-5 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-45 text-white text-xs font-bold whitespace-nowrap"
            >
              {submitting ? 'جاري الحفظ...' : isCorrection ? 'حفظ تصحيح الخصم' : 'تطبيق الخصم'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};

/* ==================== CHECKOUT MODAL ==================== */
interface CheckoutModalProps {
  station: Station;
  settings: CafeSettings;
  userRole: UserRole;
  actorName: string;
  actorUid: string;
  onConfirm: (params: {
    discount: SessionDiscount | null;
    manualFinalTotal: number | null;
    customerName: string;
    checkoutAtMs: number;
  }) => Promise<void>;
  onClose: () => void;
}

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  station,
  settings,
  userRole,
  actorName,
  actorUid,
  onConfirm,
  onClose,
}) => {
  const session = station.activeSession!;
  const [checkoutAtMs] = useState<number>(() => Date.now());
  const [customerName, setCustomerName] = useState(session.customerName || '');
  const [discount, setDiscount] = useState<SessionDiscount | null>(session.discount || null);
  const [discountModalOpen, setDiscountModalOpen] = useState(false);
  const [manualTotalStr, setManualTotalStr] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);

  const activeMs = useMemo(() => getTotalActiveMs(session, checkoutAtMs), [session, checkoutAtMs]);
  const durationMinutes = useMemo(
    () => getTotalElapsedMinutes(session, checkoutAtMs),
    [session, checkoutAtMs]
  );
  const playCost = useMemo(() => calculatePlayCost(session, checkoutAtMs), [session, checkoutAtMs]);
  const originalTotal = playCost;
  const discountAmount = useMemo(
    () => (discount ? calculateDiscountAmount(originalTotal, discount.type, discount.value) : 0),
    [originalTotal, discount]
  );
  const calculatedTotal = round2(Math.max(0, originalTotal - discountAmount));

  const parsedManual =
    manualTotalStr.trim() === '' ? null : Math.max(0, round2(parseFloat(manualTotalStr) || 0));
  const finalTotal = parsedManual !== null ? parsedManual : calculatedTotal;
  const roundingDiff = round2(finalTotal - calculatedTotal);

  const applyRoundStep = (step: number) => {
    const rounded = Math.round(calculatedTotal / step) * step;
    setManualTotalStr(String(round2(rounded)));
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      await onConfirm({
        discount,
        manualFinalTotal: parsedManual,
        customerName: customerName.trim(),
        checkoutAtMs,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4">
        <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-[#11131a] border border-zinc-800 max-h-[92vh] flex flex-col">
          <div className="flex items-center justify-between p-5 border-b border-zinc-800">
            <div>
              <h3 className="text-lg font-extrabold text-white">إنهاء الحساب · {station.name}</h3>
              <p className="text-xs text-zinc-400">
                {session.billingType === 'match' ? 'ماتش ' : ''}
                {getPlayModeLabel(session.mode)} ·{' '}
                <span className="font-mono-num">
                  {formatMoney(session.hourlyRate, settings.currency)}
                  {session.billingType === 'match' ? '/ماتش' : '/ساعة'}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-5 overflow-y-auto space-y-4">
            {/* Summary Stats */}
            <div className="grid grid-cols-3 gap-2.5 p-3.5 rounded-xl bg-[#0b0d12] border border-zinc-800">
              <div>
                <div className="text-[11px] text-zinc-400">الوقت الفعلي</div>
                <div className="font-mono-num text-sm font-bold text-white">
                  {formatDurationHMS(activeMs)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-zinc-400">
                  {session.billingType === 'match' ? 'عدد الماتشات' : 'الدقائق المحتسبة'}
                </div>
                <div className="font-mono-num text-sm font-bold text-white">
                  {session.billingType === 'match'
                    ? `${session.matchCount || 1} ماتش`
                    : formatMinutesArabic(durationMinutes)}
                </div>
              </div>
              <div className="text-left">
                <div className="text-[11px] text-zinc-400">السعر الأصلي</div>
                <div className="font-mono-num text-sm font-bold text-zinc-100">
                  {formatMoney(originalTotal, settings.currency)}
                </div>
              </div>
            </div>

            {/* Customer Name */}
            <div>
              <label className="block text-xs text-zinc-400 mb-1.5">اسم العميل (اختياري)</label>
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                maxLength={80}
                placeholder="اسم العميل للفاتورة..."
                className="w-full min-h-[42px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
              />
            </div>

            {/* Discount Section */}
            <div className="rounded-xl bg-zinc-900/60 border border-zinc-800 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-bold text-zinc-200 flex items-center gap-1.5">
                  <Percent className="w-4 h-4 text-amber-400" />
                  <span>الخصم</span>
                </div>
                <div className="flex items-center gap-2">
                  {discount && discountAmount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setDiscount(null);
                        setManualTotalStr('');
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs font-semibold"
                    >
                      إزالة الخصم
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setDiscountModalOpen(true)}
                    className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-bold"
                  >
                    {discount && discountAmount > 0 ? 'تعديل الخصم' : 'تطبيق خصم'}
                  </button>
                </div>
              </div>

              {discount && discountAmount > 0 ? (
                <div className="text-xs space-y-1 pt-1 border-t border-zinc-800/80">
                  <div className="flex items-center justify-between text-amber-300 font-semibold">
                    <span>
                      خصم ({formatDiscountLabel(discount.type, discount.value, settings.currency)})
                    </span>
                    <span className="font-mono-num">
                      -{formatMoney(discountAmount, settings.currency)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-zinc-400 text-[11px]">
                    <span>بواسطة: {discount.appliedByName}</span>
                    {discount.reason && <span className="truncate max-w-[60%]">السبب: {discount.reason}</span>}
                  </div>
                </div>
              ) : (
                <div className="text-xs text-zinc-500">لا يوجد خصم مطبق على هذه الجلسة.</div>
              )}
            </div>

            {/* Manual Rounding Section */}
            <div className="space-y-2.5 pt-2 border-t border-zinc-800">
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-400">
                  {discountAmount > 0 ? 'الإجمالي بعد الخصم:' : 'الإجمالي المحسوب:'}
                </span>
                <span className="font-mono-num font-bold text-zinc-200">
                  {formatMoney(calculatedTotal, settings.currency)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-zinc-400">تقريب يدوي:</span>
                <button
                  type="button"
                  onClick={() => applyRoundStep(1)}
                  className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200"
                >
                  أقرب 1
                </button>
                <button
                  type="button"
                  onClick={() => applyRoundStep(5)}
                  className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200"
                >
                  أقرب 5
                </button>
                <button
                  type="button"
                  onClick={() => applyRoundStep(10)}
                  className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200"
                >
                  أقرب 10
                </button>
                {manualTotalStr !== '' && (
                  <button
                    type="button"
                    onClick={() => setManualTotalStr('')}
                    className="px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-xs text-zinc-400 hover:text-white"
                  >
                    الأصل
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between gap-3">
                <label className="text-xs font-semibold text-zinc-300">المبلغ النهائي للدفع:</label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  value={manualTotalStr}
                  onChange={(e) => setManualTotalStr(e.target.value)}
                  placeholder={String(calculatedTotal)}
                  className="w-36 min-h-[44px] rounded-xl bg-zinc-900 border border-emerald-500/40 px-3 text-left font-mono-num text-base font-bold text-emerald-400 focus:outline-none focus:border-emerald-400"
                />
              </div>

              {roundingDiff !== 0 && (
                <div className="flex items-center justify-between text-xs text-amber-400">
                  <span>فرق التقريب / التعديل:</span>
                  <span className="font-mono-num">
                    {roundingDiff > 0 ? '+' : ''}
                    {formatMoney(roundingDiff, settings.currency)}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Footer */}
          <div className="p-5 border-t border-zinc-800 flex items-center justify-between gap-3 bg-[#0d1016] rounded-b-2xl">
            <div>
              <div className="text-[11px] text-zinc-400">المطلوب سداده</div>
              <div className="flex items-baseline gap-2">
                <div className="font-mono-num text-xl font-extrabold text-emerald-400">
                  {formatMoney(finalTotal, settings.currency)}
                </div>
                {discountAmount > 0 && (
                  <span className="font-mono-num text-xs text-zinc-500 line-through">
                    {formatMoney(originalTotal, settings.currency)}
                  </span>
                )}
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[46px] px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-sm font-semibold"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleSubmit}
                className="min-h-[46px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-bold whitespace-nowrap"
              >
                {submitting ? 'جاري الإصدار...' : 'تأكيد وإصدار الفاتورة'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {discountModalOpen && (
        <DiscountModal
          title={`تطبيق خصم · ${station.name}`}
          subtitle="يحسب الخصم على السعر الفعلي للجلسة"
          originalTotal={originalTotal}
          initialDiscount={discount}
          settings={settings}
          userRole={userRole}
          actorName={actorName}
          actorUid={actorUid}
          onApply={async (nextDiscount) => {
            setDiscount(nextDiscount);
            setManualTotalStr('');
          }}
          onClose={() => setDiscountModalOpen(false)}
        />
      )}
    </>
  );
};
