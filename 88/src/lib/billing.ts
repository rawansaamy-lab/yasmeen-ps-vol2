import type {
  ActiveSession,
  CafeSettings,
  DiscountType,
  InvoiceLineItem,
  PlayMode,
  SessionDiscount,
  UserRole,
} from '../types/cafe';

export const BOOTSTRAPPED_MANAGER_EMAIL = 'rawansaamy@gmail.com';
export const DEFAULT_STAFF_MAX_DISCOUNT_PERCENT = 20;
export const DEFAULT_STAFF_MAX_DISCOUNT_FIXED = 20;
export const DEFAULT_DISCOUNT_REASON_THRESHOLD = 15;

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function getCurrentSegmentMs(session: ActiveSession, nowMs: number): number {
  const runningDelta =
    session.lastResumedAtMs !== null ? Math.max(0, nowMs - session.lastResumedAtMs) : 0;
  return Math.max(0, session.accumulatedMs + runningDelta);
}

export function getTotalActiveMs(session: ActiveSession, nowMs: number): number {
  return Math.max(0, (session.priorMs || 0) + getCurrentSegmentMs(session, nowMs));
}

export function getTotalElapsedMinutes(session: ActiveSession, nowMs: number): number {
  return Math.floor(getTotalActiveMs(session, nowMs) / 60000);
}

/**
 * Computes minute-accurate play cost (hourly) OR fixed per-match cost (match mode).
 * Examples:
 * - Hourly Single (25 EGP/hr), 30 min = (30 / 60) * 25 = 12.5 EGP
 * - Hourly Multi  (40 EGP/hr), 45 min = (45 / 60) * 40 = 30.0 EGP
 * - Match Single  (10 EGP/match) × N = 10 * N EGP
 * - Match Multi   (20 EGP/match) × N = 20 * N EGP
 */
export function calculatePlayCost(session: ActiveSession, nowMs: number): number {
  if (session.billingType === 'match') {
    const count = Math.max(1, session.matchCount || 1);
    return round2((session.accruedPlayCost || 0) + count * session.hourlyRate);
  }
  const segMs = getCurrentSegmentMs(session, nowMs);
  const segMinutes = Math.floor(segMs / 60000);
  const currentSegCost = (segMinutes / 60) * session.hourlyRate;
  return round2((session.accruedPlayCost || 0) + currentSegCost);
}

export function calculateExtrasTotal(extras: InvoiceLineItem[]): number {
  return round2(
    extras.reduce((sum, item) => sum + Math.max(0, item.quantity) * Math.max(0, item.unitPrice), 0)
  );
}

export function formatDurationHMS(totalMs: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalMs / 1000));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(
    seconds
  ).padStart(2, '0')}`;
}

export function formatMinutesArabic(totalMinutes: number): string {
  const mins = Math.max(0, Math.round(totalMinutes));
  if (mins < 60) {
    return `${mins} دقيقة`;
  }
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (m === 0) {
    return `${h} ساعة`;
  }
  return `${h} س ${m} د`;
}

export function formatMoney(amount: number, currency = 'EGP'): string {
  const val = round2(amount);
  const formatted = Number.isInteger(val) ? val.toString() : val.toFixed(2).replace(/\.00$/, '');
  const unit = currency === 'EGP' ? 'ج.م' : currency;
  return `${formatted} ${unit}`;
}

export function formatDateTimeAr(ms: number): string {
  return new Intl.DateTimeFormat('ar-EG', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

export function formatTimeOnlyAr(ms: number): string {
  return new Intl.DateTimeFormat('ar-EG', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

/**
 * Returns the operational business date key (YYYY-MM-DD) accounting for cafes
 * that operate past midnight (e.g., dayStartHour = 9 means 02:00 AM belongs to previous day).
 */
export function getBusinessDateKey(timestampMs: number, dayStartHour = 6): string {
  const d = new Date(timestampMs);
  if (d.getHours() < dayStartHour) {
    d.setDate(d.getDate() - 1);
  }
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function getPlayModeLabel(mode: PlayMode): string {
  return mode === 'single' ? 'فردي' : 'مالتي';
}

export function emailToInviteKey(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_');
}

export function generateId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

export function formatInvoiceNumber(seq: number, dateKey: string): string {
  const compactDate = dateKey.replace(/-/g, '');
  return `INV-${compactDate}-${String(seq).padStart(4, '0')}`;
}

export function getDiscountLimits(settings?: Partial<CafeSettings> | null): {
  maxPercent: number;
  maxFixed: number;
  reasonThreshold: number;
} {
  return {
    maxPercent: Math.max(
      0,
      Math.min(100, settings?.staffMaxDiscountPercent ?? DEFAULT_STAFF_MAX_DISCOUNT_PERCENT)
    ),
    maxFixed: Math.max(0, settings?.staffMaxDiscountFixed ?? DEFAULT_STAFF_MAX_DISCOUNT_FIXED),
    reasonThreshold: Math.max(
      0,
      settings?.discountReasonThreshold ?? DEFAULT_DISCOUNT_REASON_THRESHOLD
    ),
  };
}

/**
 * Computes actual discount currency amount from original price without ever
 * exceeding originalTotal or producing a negative final price.
 */
export function calculateDiscountAmount(
  originalTotal: number,
  type: 'none' | DiscountType | undefined,
  value: number | undefined
): number {
  const safeOriginal = Math.max(0, round2(originalTotal || 0));
  const rawVal = Number(value) || 0;
  if (!type || type === 'none' || rawVal <= 0 || safeOriginal <= 0) {
    return 0;
  }
  if (type === 'percentage') {
    const safePct = Math.min(100, Math.max(0, rawVal));
    const computed = round2((safeOriginal * safePct) / 100);
    return Math.min(safeOriginal, Math.max(0, computed));
  }
  const safeFixed = Math.max(0, round2(rawVal));
  return Math.min(safeOriginal, safeFixed);
}

export function calculateDiscountedTotal(
  originalTotal: number,
  discount: Pick<SessionDiscount, 'type' | 'value'> | null | undefined
): {
  originalTotal: number;
  discountAmount: number;
  finalBeforeRounding: number;
} {
  const safeOriginal = Math.max(0, round2(originalTotal || 0));
  const discountAmount = discount
    ? calculateDiscountAmount(safeOriginal, discount.type, discount.value)
    : 0;
  return {
    originalTotal: safeOriginal,
    discountAmount,
    finalBeforeRounding: round2(Math.max(0, safeOriginal - discountAmount)),
  };
}

export function validateDiscountInput(params: {
  type: DiscountType;
  value: number;
  originalTotal: number;
  reason: string;
  role: UserRole;
  settings?: Partial<CafeSettings> | null;
  isCorrection?: boolean;
}): {
  valid: boolean;
  error: string | null;
  discountAmount: number;
  requiresReason: boolean;
} {
  const { type, value, originalTotal, reason, role, settings, isCorrection = false } = params;
  const limits = getDiscountLimits(settings);

  if (Number.isNaN(value) || value < 0) {
    return {
      valid: false,
      error: 'يرجى إدخال قيمة خصم صحيحة غير سالبة',
      discountAmount: 0,
      requiresReason: isCorrection,
    };
  }

  if (type === 'percentage' && value > 100) {
    return {
      valid: false,
      error: 'نسبة الخصم لا يمكن أن تتجاوز 100%',
      discountAmount: 0,
      requiresReason: isCorrection,
    };
  }

  if (type === 'fixed' && value > 100000) {
    return {
      valid: false,
      error: 'قيمة الخصم الثابت غير صالحة',
      discountAmount: 0,
      requiresReason: isCorrection,
    };
  }

  const discountAmount = calculateDiscountAmount(originalTotal, type, value);
  const requiresReason = isCorrection || discountAmount > limits.reasonThreshold;

  if (role === 'staff') {
    if (type === 'percentage' && value > limits.maxPercent) {
      return {
        valid: false,
        error: `الحد الأقصى للخصم المسموح للموظف هو ${limits.maxPercent}%`,
        discountAmount,
        requiresReason,
      };
    }
    if (type === 'fixed' && value > limits.maxFixed) {
      return {
        valid: false,
        error: `الحد الأقصى للخصم الثابت للموظف هو ${formatMoney(limits.maxFixed, settings?.currency)}`,
        discountAmount,
        requiresReason,
      };
    }
  }

  if (requiresReason && !reason.trim()) {
    return {
      valid: false,
      error: isCorrection
        ? 'يجب إدخال سبب تصحيح الخصم بعد الدفع'
        : `يجب إدخال سبب الخصم لأن قيمته تتجاوز ${formatMoney(limits.reasonThreshold, settings?.currency)}`,
      discountAmount,
      requiresReason,
    };
  }

  return {
    valid: true,
    error: null,
    discountAmount,
    requiresReason,
  };
}

export function formatDiscountLabel(
  type: 'none' | DiscountType | undefined,
  value: number | undefined,
  currency = 'EGP'
): string {
  if (!type || type === 'none' || !value || value <= 0) return '';
  return type === 'percentage' ? `${round2(value)}%` : formatMoney(value, currency);
}
