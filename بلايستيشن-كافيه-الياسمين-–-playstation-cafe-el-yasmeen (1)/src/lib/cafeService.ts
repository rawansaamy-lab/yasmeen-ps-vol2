import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type {
  ActiveSession,
  ActivityLog,
  BillingType,
  CafeSettings,
  CatalogItem,
  DiscountRecord,
  Employee,
  Expense,
  Invoice,
  InvoiceLineItem,
  PlayMode,
  SessionDiscount,
  Shift,
  Station,
  UserRole,
} from '../types/cafe';
import {
  calculateDiscountAmount,
  calculateExtrasTotal,
  calculatePlayCost,
  DEFAULT_DISCOUNT_REASON_THRESHOLD,
  DEFAULT_STAFF_MAX_DISCOUNT_FIXED,
  DEFAULT_STAFF_MAX_DISCOUNT_PERCENT,
  formatDiscountLabel,
  formatInvoiceNumber,
  generateId,
  getBusinessDateKey,
  getCurrentSegmentMs,
  getPlayModeLabel,
  getTotalElapsedMinutes,
  round2,
} from './billing';
import { db, handleFirestoreError, OperationType } from './firebase';

export const DEFAULT_SETTINGS: Omit<CafeSettings, 'updatedBy' | 'updatedAt'> = {
  cafeName: 'بلايستيشن كافيه الياسمين',
  singleRate: 25,
  multiRate: 40,
  singleMatchRate: 10,
  multiMatchRate: 20,
  staffMaxDiscountPercent: DEFAULT_STAFF_MAX_DISCOUNT_PERCENT,
  staffMaxDiscountFixed: DEFAULT_STAFF_MAX_DISCOUNT_FIXED,
  discountReasonThreshold: DEFAULT_DISCOUNT_REASON_THRESHOLD,
  currency: 'EGP',
  dayStartHour: 6,
  dayEndHour: 4,
  nextInvoiceSeq: 1,
};

function cleanStr(val: string, maxLen: number): string {
  return (val || '').trim().slice(0, maxLen);
}

function sanitizeExtras(extras: InvoiceLineItem[]): InvoiceLineItem[] {
  return extras.slice(0, 30).map((item) => ({
    id: cleanStr(item.id || generateId('ext'), 64),
    name: cleanStr(item.name || 'خدمة إضافية', 80),
    quantity: Math.max(1, Math.min(100, Math.round(item.quantity || 1))),
    unitPrice: Math.max(0, Math.min(100000, round2(item.unitPrice || 0))),
  }));
}

function addLogToBatch(
  batch: ReturnType<typeof writeBatch>,
  action: string,
  details: string,
  actorName: string,
  actorUid: string,
  dateKey: string
): void {
  const id = generateId('log');
  batch.set(doc(db, 'activity_logs', id), {
    id,
    action: cleanStr(action, 60),
    details: cleanStr(details, 300),
    actorName: cleanStr(actorName || 'النظام', 80),
    actorUid,
    dateKey,
    createdAt: serverTimestamp(),
  });
}

/**
 * Initializes default settings and PS1..PS6 stations ONLY once if settings/general does not exist.
 */
export async function initializeCafeDefaultsIfEmpty(
  uid: string,
  actorName: string
): Promise<boolean> {
  try {
    const settingsRef = doc(db, 'settings', 'general');
    const settingsSnap = await getDoc(settingsRef);
    if (settingsSnap.exists()) {
      return false;
    }

    const existingStationsSnap = await getDocs(query(collection(db, 'stations'), limit(1)));
    const batch = writeBatch(db);

    batch.set(settingsRef, {
      ...DEFAULT_SETTINGS,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });

    if (existingStationsSnap.empty) {
      for (let i = 1; i <= 6; i++) {
        const stationId = `ps${i}`;
        batch.set(doc(db, 'stations', stationId), {
          id: stationId,
          name: `PS${i}`,
          order: i,
          status: 'available',
          activeSession: null,
          updatedAt: serverTimestamp(),
        });
      }
    }

    const dateKey = getBusinessDateKey(Date.now(), DEFAULT_SETTINGS.dayStartHour);
    addLogToBatch(
      batch,
      'تهيئة النظام',
      'تم إعداد الإعدادات الافتراضية والأجهزة PS1 إلى PS6',
      actorName,
      uid,
      dateKey
    );
    await batch.commit();
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/general');
  }
}

export async function startStationSession(params: {
  station: Station;
  mode: PlayMode;
  billingType?: BillingType;
  customerName: string;
  hourlyRate: number;
  staffName: string;
  shiftId: string;
  actorUid: string;
  dayStartHour: number;
}): Promise<void> {
  const {
    station,
    mode,
    billingType = 'hourly',
    customerName,
    hourlyRate,
    staffName,
    shiftId,
    actorUid,
    dayStartHour,
  } = params;
  const now = Date.now();
  const session: ActiveSession = {
    sessionId: generateId('sess'),
    mode,
    billingType,
    matchCount: billingType === 'match' ? 1 : 0,
    discount: null,
    customerName: cleanStr(customerName, 80),
    startedAtMs: now,
    lastResumedAtMs: now,
    accumulatedMs: 0,
    priorMs: 0,
    accruedPlayCost: 0,
    hourlyRate: Math.max(0, round2(hourlyRate)),
    extras: [],
    staffName: cleanStr(staffName, 80),
    shiftId: cleanStr(shiftId, 128),
  };

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'stations', station.id), {
      status: 'running',
      activeSession: session,
      updatedAt: serverTimestamp(),
    });
    const custText = session.customerName ? ` (${session.customerName})` : '';
    const typeLabel = billingType === 'match' ? 'ماتش ' : '';
    addLogToBatch(
      batch,
      'بدء جلسة',
      `بدء جلسة ${typeLabel}${getPlayModeLabel(mode)} على ${station.name}${custText}`,
      staffName,
      actorUid,
      getBusinessDateKey(now, dayStartHour)
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `stations/${station.id}`);
  }
}

export async function pauseStationSession(
  station: Station,
  actorName: string,
  actorUid: string,
  dayStartHour: number
): Promise<void> {
  if (!station.activeSession || station.status !== 'running') return;
  const now = Date.now();
  const segMs = getCurrentSegmentMs(station.activeSession, now);

  const updatedSession: ActiveSession = {
    ...station.activeSession,
    accumulatedMs: segMs,
    lastResumedAtMs: null,
  };

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'stations', station.id), {
      status: 'paused',
      activeSession: updatedSession,
      updatedAt: serverTimestamp(),
    });
    addLogToBatch(
      batch,
      'إيقاف مؤقت',
      `تم إيقاف الجلسة مؤقتاً على ${station.name}`,
      actorName,
      actorUid,
      getBusinessDateKey(now, dayStartHour)
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `stations/${station.id}`);
  }
}

export async function resumeStationSession(
  station: Station,
  actorName: string,
  actorUid: string,
  dayStartHour: number
): Promise<void> {
  if (!station.activeSession || station.status !== 'paused') return;
  const now = Date.now();

  const updatedSession: ActiveSession = {
    ...station.activeSession,
    lastResumedAtMs: now,
  };

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'stations', station.id), {
      status: 'running',
      activeSession: updatedSession,
      updatedAt: serverTimestamp(),
    });
    addLogToBatch(
      batch,
      'استكمال جلسة',
      `تم استكمال الجلسة على ${station.name}`,
      actorName,
      actorUid,
      getBusinessDateKey(now, dayStartHour)
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `stations/${station.id}`);
  }
}

export async function switchStationMode(params: {
  station: Station;
  newMode: PlayMode;
  newRate: number;
  actorName: string;
  actorUid: string;
  dayStartHour: number;
}): Promise<void> {
  const { station, newMode, newRate, actorName, actorUid, dayStartHour } = params;
  if (!station.activeSession || station.activeSession.mode === newMode) return;
  const now = Date.now();
  const s = station.activeSession;

  let updatedSession: ActiveSession;
  if (s.billingType === 'match') {
    updatedSession = {
      ...s,
      mode: newMode,
      hourlyRate: Math.max(0, round2(newRate)),
    };
  } else {
    const segMs = getCurrentSegmentMs(s, now);
    const segMinutes = Math.floor(segMs / 60000);
    const segCost = (segMinutes / 60) * s.hourlyRate;
    const isRunning = station.status === 'running';

    updatedSession = {
      ...s,
      mode: newMode,
      hourlyRate: Math.max(0, round2(newRate)),
      accruedPlayCost: round2((s.accruedPlayCost || 0) + segCost),
      priorMs: (s.priorMs || 0) + segMs,
      accumulatedMs: 0,
      lastResumedAtMs: isRunning ? now : null,
    };
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'stations', station.id), {
      activeSession: updatedSession,
      updatedAt: serverTimestamp(),
    });
    addLogToBatch(
      batch,
      'تغيير نوع اللعب',
      `تبديل اللعب على ${station.name} إلى ${getPlayModeLabel(newMode)}`,
      actorName,
      actorUid,
      getBusinessDateKey(now, dayStartHour)
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `stations/${station.id}`);
  }
}

export async function updateSessionMatchCount(
  station: Station,
  matchCount: number
): Promise<void> {
  if (!station.activeSession) return;
  const safeCount = Math.max(1, Math.min(500, Math.round(matchCount)));
  try {
    await updateDoc(doc(db, 'stations', station.id), {
      activeSession: {
        ...station.activeSession,
        matchCount: safeCount,
      },
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `stations/${station.id}`);
  }
}

export async function updateSessionCustomer(station: Station, customerName: string): Promise<void> {
  if (!station.activeSession) return;
  try {
    await updateDoc(doc(db, 'stations', station.id), {
      activeSession: {
        ...station.activeSession,
        customerName: cleanStr(customerName, 80),
      },
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `stations/${station.id}`);
  }
}

export async function updateSessionExtras(
  station: Station,
  extras: InvoiceLineItem[],
  actorName: string,
  actorUid: string,
  dayStartHour: number
): Promise<void> {
  if (!station.activeSession) return;
  const cleaned = sanitizeExtras(extras);
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'stations', station.id), {
      activeSession: {
        ...station.activeSession,
        extras: cleaned,
      },
      updatedAt: serverTimestamp(),
    });
    addLogToBatch(
      batch,
      'تحديث خدمات الجلسة',
      `تحديث طلبات وإضافات ${station.name} (${cleaned.length} صنف)`,
      actorName,
      actorUid,
      getBusinessDateKey(Date.now(), dayStartHour)
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `stations/${station.id}`);
  }
}

export async function updateSessionDiscount(params: {
  station: Station;
  discount: SessionDiscount | null;
  actorName: string;
  actorUid: string;
  dayStartHour: number;
  currency: string;
}): Promise<void> {
  const { station, discount, actorName, actorUid, dayStartHour, currency } = params;
  if (!station.activeSession) return;

  const cleanedDiscount: SessionDiscount | null = discount
    ? {
        type: discount.type,
        value: Math.max(0, round2(discount.value)),
        reason: cleanStr(discount.reason, 200),
        appliedByName: cleanStr(discount.appliedByName || actorName, 80),
        appliedByUid: discount.appliedByUid || actorUid,
        appliedAtMs: discount.appliedAtMs || Date.now(),
      }
    : null;

  const now = Date.now();
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'stations', station.id), {
      activeSession: {
        ...station.activeSession,
        discount: cleanedDiscount,
      },
      updatedAt: serverTimestamp(),
    });
    if (cleanedDiscount && cleanedDiscount.value > 0) {
      const label = formatDiscountLabel(cleanedDiscount.type, cleanedDiscount.value, currency);
      const reasonTxt = cleanedDiscount.reason ? ` - السبب: ${cleanedDiscount.reason}` : '';
      addLogToBatch(
        batch,
        'تطبيق خصم على الجلسة',
        `تطبيق خصم (${label}) على ${station.name}${reasonTxt}`,
        actorName,
        actorUid,
        getBusinessDateKey(now, dayStartHour)
      );
    } else {
      addLogToBatch(
        batch,
        'إزالة خصم الجلسة',
        `تمت إزالة الخصم من جلسة ${station.name}`,
        actorName,
        actorUid,
        getBusinessDateKey(now, dayStartHour)
      );
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `stations/${station.id}`);
  }
}

export async function transferStationSession(params: {
  fromStation: Station;
  toStation: Station;
  actorName: string;
  actorUid: string;
  dayStartHour: number;
}): Promise<void> {
  const { fromStation, toStation, actorName, actorUid, dayStartHour } = params;
  if (!fromStation.activeSession || fromStation.status === 'available') return;
  if (toStation.status !== 'available') {
    throw new Error('الجهاز المستهدف غير متاح حالياً');
  }

  const now = Date.now();
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'stations', toStation.id), {
      status: fromStation.status,
      activeSession: fromStation.activeSession,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'stations', fromStation.id), {
      status: 'available',
      activeSession: null,
      updatedAt: serverTimestamp(),
    });
    addLogToBatch(
      batch,
      'نقل جلسة',
      `تم نقل الجلسة من ${fromStation.name} إلى ${toStation.name}`,
      actorName,
      actorUid,
      getBusinessDateKey(now, dayStartHour)
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `stations/${fromStation.id}->${toStation.id}`);
  }
}

export async function checkoutStationSession(params: {
  station: Station;
  extras: InvoiceLineItem[];
  discount: SessionDiscount | null;
  manualFinalTotal: number | null;
  customerName: string;
  settings: CafeSettings;
  activeShift: Shift | null;
  actorName: string;
  actorUid: string;
  actorRole: UserRole;
  checkoutAtMs: number;
}): Promise<Invoice> {
  const {
    station,
    extras,
    discount,
    manualFinalTotal,
    customerName,
    settings,
    activeShift,
    actorName,
    actorUid,
    actorRole,
    checkoutAtMs,
  } = params;

  if (!station.activeSession) {
    throw new Error('لا توجد جلسة نشطة على هذا الجهاز');
  }

  const s = station.activeSession;
  const cleanedExtras = sanitizeExtras(extras);
  const durationMinutes = getTotalElapsedMinutes(s, checkoutAtMs);
  const playCost = calculatePlayCost(s, checkoutAtMs);
  const extrasTotal = calculateExtrasTotal(cleanedExtras);
  const originalTotal = round2(playCost + extrasTotal);

  const activeDiscount = discount && discount.value > 0 ? discount : null;
  const discountAmount = activeDiscount
    ? calculateDiscountAmount(originalTotal, activeDiscount.type, activeDiscount.value)
    : 0;

  const calculatedTotal = round2(Math.max(0, originalTotal - discountAmount));
  const finalTotal =
    manualFinalTotal !== null && manualFinalTotal >= 0
      ? round2(manualFinalTotal)
      : calculatedTotal;
  const roundingDiff = round2(finalTotal - calculatedTotal);

  const dateKey = getBusinessDateKey(checkoutAtMs, settings.dayStartHour);
  const seq = settings.nextInvoiceSeq || 1;
  const invoiceNumber = formatInvoiceNumber(seq, dateKey);
  const invoiceId = generateId('inv');

  const hasDiscount = discountAmount > 0 && !!activeDiscount;
  const appliedByUid = hasDiscount ? activeDiscount.appliedByUid || actorUid : '';
  const appliedByName = hasDiscount
    ? cleanStr(activeDiscount.appliedByName || actorName, 80)
    : '';
  const appliedByRole: UserRole =
    hasDiscount && appliedByUid === actorUid ? actorRole : 'manager';

  const invoiceData: Invoice = {
    id: invoiceId,
    invoiceNumber,
    dateKey,
    stationId: station.id,
    stationName: cleanStr(station.name, 60),
    mode: s.mode,
    billingType: s.billingType || 'hourly',
    matchCount: s.matchCount || 0,
    originalTotal,
    discountType: hasDiscount ? activeDiscount.type : 'none',
    discountValue: hasDiscount ? round2(activeDiscount.value) : 0,
    discountAmount,
    discountReason: hasDiscount ? cleanStr(activeDiscount.reason, 200) : '',
    discountAppliedBy: appliedByName,
    discountAppliedByUid: appliedByUid,
    customerName: cleanStr(customerName || s.customerName, 80),
    startedAtMs: s.startedAtMs,
    endedAtMs: checkoutAtMs,
    durationMinutes,
    hourlyRate: s.hourlyRate,
    playCost,
    extras: cleanedExtras,
    extrasTotal,
    calculatedTotal,
    roundingDiff,
    finalTotal,
    shiftId: activeShift?.id || s.shiftId || '',
    staffName: cleanStr(actorName || s.staffName || 'الموظف', 80),
    status: 'paid',
    cancelReason: '',
    cancelledBy: '',
    createdByUid: actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);

    // 1. Free station
    batch.update(doc(db, 'stations', station.id), {
      status: 'available',
      activeSession: null,
      updatedAt: serverTimestamp(),
    });

    // 2. Create invoice
    batch.set(doc(db, 'invoices', invoiceId), invoiceData);

    // 3. Create discount record if discounted
    if (hasDiscount && activeDiscount) {
      const discountId = generateId('disc');
      const discountRecord: DiscountRecord = {
        id: discountId,
        invoiceId,
        invoiceNumber,
        sessionId: s.sessionId,
        stationId: station.id,
        stationName: cleanStr(station.name, 60),
        mode: s.mode,
        dateKey,
        shiftId: activeShift?.id || s.shiftId || '',
        staffName: cleanStr(actorName || s.staffName || 'الموظف', 80),
        originalTotal,
        discountType: activeDiscount.type,
        discountValue: round2(activeDiscount.value),
        discountAmount,
        finalAmount: finalTotal,
        reason: cleanStr(activeDiscount.reason, 200),
        appliedByName,
        appliedByUid,
        appliedByRole,
        appliedAtMs: activeDiscount.appliedAtMs || checkoutAtMs,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      batch.set(doc(db, 'discounts', discountId), discountRecord);
    }

    // 4. Increment invoice sequence
    batch.update(doc(db, 'settings', 'general'), {
      nextInvoiceSeq: seq + 1,
      updatedBy: actorUid,
      updatedAt: serverTimestamp(),
    });

    // 5. Log activity
    const discountNote = hasDiscount ? ` (بعد خصم ${discountAmount} ${settings.currency})` : '';
    addLogToBatch(
      batch,
      'إصدار فاتورة',
      `فاتورة ${invoiceNumber} (${station.name} - ${getPlayModeLabel(s.mode)}) بقيمة ${finalTotal} ${settings.currency}${discountNote}`,
      actorName,
      actorUid,
      dateKey
    );

    await batch.commit();
    return invoiceData;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `invoices/${invoiceId}`);
  }
}

export async function cancelInvoice(params: {
  invoice: Invoice;
  reason: string;
  actorName: string;
  actorUid: string;
  dayStartHour: number;
  activeDiscounts?: DiscountRecord[];
}): Promise<void> {
  const { invoice, reason, actorName, actorUid, dayStartHour, activeDiscounts = [] } = params;
  const cleanReason = cleanStr(reason, 200);
  if (!cleanReason) {
    throw new Error('يرجى كتابة سبب إلغاء الفاتورة');
  }
  const now = Date.now();
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'invoices', invoice.id), {
      status: 'cancelled',
      cancelReason: cleanReason,
      cancelledBy: cleanStr(actorName, 100),
      updatedAt: serverTimestamp(),
    });
    for (const rec of activeDiscounts) {
      if (rec.invoiceId === invoice.id && rec.status === 'active') {
        batch.update(doc(db, 'discounts', rec.id), {
          status: 'cancelled',
          updatedAt: serverTimestamp(),
        });
      }
    }
    addLogToBatch(
      batch,
      'إلغاء فاتورة',
      `تم إلغاء الفاتورة ${invoice.invoiceNumber} - السبب: ${cleanReason}`,
      actorName,
      actorUid,
      getBusinessDateKey(now, dayStartHour)
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `invoices/${invoice.id}`);
  }
}

export async function correctInvoiceDiscount(params: {
  invoice: Invoice;
  existingDiscounts: DiscountRecord[];
  newDiscount: SessionDiscount | null;
  correctionReason: string;
  managerName: string;
  managerUid: string;
  dayStartHour: number;
  currency: string;
}): Promise<void> {
  const {
    invoice,
    existingDiscounts,
    newDiscount,
    correctionReason,
    managerName,
    managerUid,
    dayStartHour,
    currency,
  } = params;

  const cleanReason = cleanStr(correctionReason, 200);
  if (!cleanReason) {
    throw new Error('يرجى كتابة سبب تصحيح الخصم (إلزامي)');
  }
  if (invoice.status !== 'paid') {
    throw new Error('لا يمكن تعديل خصم فاتورة ملغاة');
  }

  const originalTotal = round2(
    invoice.originalTotal ?? invoice.playCost + (invoice.extrasTotal || 0)
  );
  const activeNew = newDiscount && newDiscount.value > 0 ? newDiscount : null;
  const newDiscountAmount = activeNew
    ? calculateDiscountAmount(originalTotal, activeNew.type, activeNew.value)
    : 0;
  const hasNewDiscount = newDiscountAmount > 0 && !!activeNew;
  const newCalculatedTotal = round2(Math.max(0, originalTotal - newDiscountAmount));
  const newFinalTotal = newCalculatedTotal;
  const now = Date.now();

  try {
    const batch = writeBatch(db);

    batch.update(doc(db, 'invoices', invoice.id), {
      discountType: hasNewDiscount ? activeNew.type : 'none',
      discountValue: hasNewDiscount ? round2(activeNew.value) : 0,
      discountAmount: newDiscountAmount,
      discountReason: hasNewDiscount ? cleanReason : '',
      discountAppliedBy: hasNewDiscount ? cleanStr(managerName, 80) : '',
      discountAppliedByUid: hasNewDiscount ? managerUid : '',
      calculatedTotal: newCalculatedTotal,
      roundingDiff: 0,
      finalTotal: newFinalTotal,
      updatedAt: serverTimestamp(),
    });

    for (const rec of existingDiscounts) {
      if (rec.invoiceId === invoice.id && rec.status === 'active') {
        batch.update(doc(db, 'discounts', rec.id), {
          status: 'corrected',
          updatedAt: serverTimestamp(),
        });
      }
    }

    if (hasNewDiscount && activeNew) {
      const discountId = generateId('disc');
      const discountRecord: DiscountRecord = {
        id: discountId,
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        sessionId: invoice.id,
        stationId: invoice.stationId,
        stationName: invoice.stationName,
        mode: invoice.mode,
        dateKey: invoice.dateKey,
        shiftId: invoice.shiftId || '',
        staffName: invoice.staffName,
        originalTotal,
        discountType: activeNew.type,
        discountValue: round2(activeNew.value),
        discountAmount: newDiscountAmount,
        finalAmount: newFinalTotal,
        reason: cleanReason,
        appliedByName: cleanStr(managerName, 80),
        appliedByUid: managerUid,
        appliedByRole: 'manager',
        appliedAtMs: now,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      batch.set(doc(db, 'discounts', discountId), discountRecord);
    }

    const oldAmt = invoice.discountAmount ?? 0;
    const summaryLabel = hasNewDiscount
      ? `خصم جديد ${formatDiscountLabel(activeNew?.type, activeNew?.value, currency)} (${newDiscountAmount} ${currency})`
      : 'إزالة الخصم بالكامل';
    addLogToBatch(
      batch,
      'تصحيح خصم فاتورة',
      `فاتورة ${invoice.invoiceNumber}: خصم سابق ${oldAmt} ${currency} -> ${summaryLabel} | النهائي: ${newFinalTotal} ${currency} | السبب: ${cleanReason}`,
      managerName,
      managerUid,
      getBusinessDateKey(now, dayStartHour)
    );

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `invoices/${invoice.id}`);
  }
}

export async function openNewShift(params: {
  staffName: string;
  actorUid: string;
  dayStartHour: number;
}): Promise<Shift> {
  const { staffName, actorUid, dayStartHour } = params;
  const cleanStaff = cleanStr(staffName, 80);
  if (!cleanStaff) throw new Error('يرجى اختيار أو إدخال اسم الموظف');

  const now = Date.now();
  const dateKey = getBusinessDateKey(now, dayStartHour);
  const shiftId = generateId('shift');
  const shift: Shift = {
    id: shiftId,
    staffName: cleanStaff,
    openedByUid: actorUid,
    status: 'open',
    startedAtMs: now,
    endedAtMs: null,
    dateKey,
    totalRevenue: 0,
    totalExpenses: 0,
    netRevenue: 0,
    invoiceCount: 0,
    notes: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'shifts', shiftId), shift);
    addLogToBatch(
      batch,
      'فتح شيفت',
      `بدء شيفت جديد باسم ${cleanStaff}`,
      cleanStaff,
      actorUid,
      dateKey
    );
    await batch.commit();
    return shift;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `shifts/${shiftId}`);
  }
}

export async function recordExpense(params: {
  shift: Shift;
  title: string;
  category: string;
  amount: number;
  staffName: string;
  actorUid: string;
  dayStartHour: number;
}): Promise<void> {
  const { shift, title, category, amount, staffName, actorUid, dayStartHour } = params;
  const cleanTitle = cleanStr(title, 100);
  const cleanCat = cleanStr(category || 'تشغيل', 50);
  const cleanAmount = round2(amount);
  if (!cleanTitle || cleanAmount <= 0) {
    throw new Error('يرجى إدخال بيان المصروف ومبلغ صحيح');
  }

  const now = Date.now();
  const dateKey = getBusinessDateKey(now, dayStartHour);
  const expId = generateId('exp');

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'expenses', expId), {
      id: expId,
      shiftId: shift.id,
      dateKey,
      title: cleanTitle,
      category: cleanCat,
      amount: cleanAmount,
      staffName: cleanStr(staffName, 80),
      createdByUid: actorUid,
      createdAt: serverTimestamp(),
    });
    addLogToBatch(
      batch,
      'تسجيل مصروف',
      `مصروف "${cleanTitle}" بقيمة ${cleanAmount}`,
      staffName,
      actorUid,
      dateKey
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `expenses/${expId}`);
  }
}

export async function closeActiveShift(params: {
  shift: Shift;
  totalRevenue: number;
  totalExpenses: number;
  invoiceCount: number;
  notes: string;
  actorName: string;
  actorUid: string;
  dayStartHour: number;
}): Promise<Shift> {
  const {
    shift,
    totalRevenue,
    totalExpenses,
    invoiceCount,
    notes,
    actorName,
    actorUid,
    dayStartHour,
  } = params;
  const now = Date.now();
  const netRevenue = round2(totalRevenue - totalExpenses);
  const closedShift: Shift = {
    ...shift,
    status: 'closed',
    endedAtMs: now,
    totalRevenue: round2(totalRevenue),
    totalExpenses: round2(totalExpenses),
    netRevenue,
    invoiceCount,
    notes: cleanStr(notes, 300),
  };

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'shifts', shift.id), {
      status: 'closed',
      endedAtMs: now,
      totalRevenue: round2(totalRevenue),
      totalExpenses: round2(totalExpenses),
      netRevenue,
      invoiceCount,
      notes: cleanStr(notes, 300),
      updatedAt: serverTimestamp(),
    });
    addLogToBatch(
      batch,
      'إغلاق شيفت',
      `إغلاق شيفت ${shift.staffName} — الإيراد: ${round2(totalRevenue)}، المصروفات: ${round2(totalExpenses)}، الصافي: ${netRevenue}`,
      actorName,
      actorUid,
      getBusinessDateKey(now, dayStartHour)
    );
    await batch.commit();
    return closedShift;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `shifts/${shift.id}`);
  }
}

export async function updateCafeSettings(
  settings: CafeSettings,
  actorUid: string,
  actorName: string
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'settings', 'general'), {
      cafeName: cleanStr(settings.cafeName, 100),
      singleRate: Math.max(0, round2(settings.singleRate)),
      multiRate: Math.max(0, round2(settings.multiRate)),
      singleMatchRate: Math.max(0, round2(settings.singleMatchRate ?? 10)),
      multiMatchRate: Math.max(0, round2(settings.multiMatchRate ?? 20)),
      staffMaxDiscountPercent: Math.max(
        0,
        Math.min(100, round2(settings.staffMaxDiscountPercent ?? DEFAULT_STAFF_MAX_DISCOUNT_PERCENT))
      ),
      staffMaxDiscountFixed: Math.max(
        0,
        Math.min(100000, round2(settings.staffMaxDiscountFixed ?? DEFAULT_STAFF_MAX_DISCOUNT_FIXED))
      ),
      discountReasonThreshold: Math.max(
        0,
        Math.min(
          100000,
          round2(settings.discountReasonThreshold ?? DEFAULT_DISCOUNT_REASON_THRESHOLD)
        )
      ),
      currency: cleanStr(settings.currency || 'EGP', 12),
      dayStartHour: Math.max(0, Math.min(23, Math.floor(settings.dayStartHour))),
      dayEndHour: Math.max(0, Math.min(23, Math.floor(settings.dayEndHour))),
      nextInvoiceSeq: Math.max(1, Math.floor(settings.nextInvoiceSeq || 1)),
      updatedBy: actorUid,
      updatedAt: serverTimestamp(),
    });
    addLogToBatch(
      batch,
      'تعديل الإعدادات',
      `تحديث الأسعار (${settings.singleRate} فردي / ${settings.multiRate} مالتي) وحدود الخصم وإعدادات اليوم`,
      actorName,
      actorUid,
      getBusinessDateKey(Date.now(), settings.dayStartHour)
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/general');
  }
}

export async function addStation(
  name: string,
  order: number,
  actorUid: string,
  actorName: string,
  dayStartHour: number
): Promise<void> {
  const id = generateId('ps');
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'stations', id), {
      id,
      name: cleanStr(name, 60),
      order,
      status: 'available',
      activeSession: null,
      updatedAt: serverTimestamp(),
    });
    addLogToBatch(
      batch,
      'إضافة جهاز',
      `إضافة جهاز جديد: ${cleanStr(name, 60)}`,
      actorName,
      actorUid,
      getBusinessDateKey(Date.now(), dayStartHour)
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `stations/${id}`);
  }
}

export async function renameStation(station: Station, newName: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'stations', station.id), {
      name: cleanStr(newName, 60),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `stations/${station.id}`);
  }
}

export async function removeStation(
  station: Station,
  actorUid: string,
  actorName: string,
  dayStartHour: number
): Promise<void> {
  if (station.status !== 'available') {
    throw new Error('لا يمكن حذف جهاز عليه جلسة مفتوحة');
  }
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'stations', station.id));
    addLogToBatch(
      batch,
      'حذف جهاز',
      `تم حذف الجهاز ${station.name}`,
      actorName,
      actorUid,
      getBusinessDateKey(Date.now(), dayStartHour)
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `stations/${station.id}`);
  }
}

export async function addEmployee(name: string, roleLabel: string): Promise<void> {
  const id = generateId('emp');
  try {
    await setDoc(doc(db, 'employees', id), {
      id,
      name: cleanStr(name, 80),
      roleLabel: cleanStr(roleLabel || 'موظف كاشير', 40),
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `employees/${id}`);
  }
}

export async function removeEmployee(employeeId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'employees', employeeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `employees/${employeeId}`);
  }
}

export async function addCatalogItem(name: string, category: string, price: number): Promise<void> {
  const id = generateId('cat');
  try {
    await setDoc(doc(db, 'catalog_items', id), {
      id,
      name: cleanStr(name, 80),
      category: cleanStr(category || 'مشروبات', 40),
      price: Math.max(0, round2(price)),
      active: true,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `catalog_items/${id}`);
  }
}

export async function removeCatalogItem(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'catalog_items', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `catalog_items/${id}`);
  }
}

export interface BackupPayload {
  version: number;
  exportedAt: string;
  settings: CafeSettings | null;
  stations: Station[];
  employees: Employee[];
  catalogItems: CatalogItem[];
  shifts: Shift[];
  invoices: Invoice[];
  expenses: Expense[];
  discounts?: DiscountRecord[];
  activityLogs: ActivityLog[];
}

export function buildBackupPayload(data: Omit<BackupPayload, 'version' | 'exportedAt'>): BackupPayload {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    ...data,
  };
}

export async function restoreFromBackup(
  backup: BackupPayload,
  actorUid: string,
  actorName: string
): Promise<void> {
  if (!backup || backup.version !== 1 || !Array.isArray(backup.stations)) {
    throw new Error('ملف النسخة الاحتياطية غير صالح');
  }

  try {
    const writes: Array<() => Promise<void>> = [];
    const batchOps: Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown> }> = [];

    if (backup.settings) {
      batchOps.push({
        ref: doc(db, 'settings', 'general'),
        data: {
          ...backup.settings,
          updatedBy: actorUid,
          updatedAt: serverTimestamp(),
        },
      });
    }

    for (const st of backup.stations) {
      batchOps.push({
        ref: doc(db, 'stations', st.id),
        data: { ...st, updatedAt: serverTimestamp() },
      });
    }

    for (const emp of backup.employees || []) {
      batchOps.push({
        ref: doc(db, 'employees', emp.id),
        data: { ...emp, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      });
    }

    for (const cat of backup.catalogItems || []) {
      batchOps.push({
        ref: doc(db, 'catalog_items', cat.id),
        data: { ...cat, createdAt: serverTimestamp() },
      });
    }

    // Write shifts before expenses to satisfy relational exists() rule
    for (const sh of backup.shifts || []) {
      batchOps.push({
        ref: doc(db, 'shifts', sh.id),
        data: {
          ...sh,
          openedByUid: actorUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    }

    for (const inv of backup.invoices || []) {
      batchOps.push({
        ref: doc(db, 'invoices', inv.id),
        data: {
          ...inv,
          createdByUid: actorUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    }

    for (const exp of backup.expenses || []) {
      batchOps.push({
        ref: doc(db, 'expenses', exp.id),
        data: {
          ...exp,
          createdByUid: actorUid,
          createdAt: serverTimestamp(),
        },
      });
    }

    for (const disc of backup.discounts || []) {
      batchOps.push({
        ref: doc(db, 'discounts', disc.id),
        data: {
          ...disc,
          appliedByUid: actorUid,
          appliedByRole: 'manager',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    }

    // Commit in chunks of 400 (Firestore max 500 per batch)
    for (let i = 0; i < batchOps.length; i += 400) {
      const chunk = batchOps.slice(i, i + 400);
      writes.push(async () => {
        const b = writeBatch(db);
        for (const op of chunk) {
          b.set(op.ref, op.data);
        }
        await b.commit();
      });
    }

    for (const run of writes) {
      await run();
    }

    const logId = generateId('log');
    await setDoc(doc(db, 'activity_logs', logId), {
      id: logId,
      action: 'استعادة نسخة احتياطية',
      details: `تمت استعادة البيانات من نسخة بتاريخ ${backup.exportedAt.slice(0, 10)}`,
      actorName: cleanStr(actorName, 80),
      actorUid,
      dateKey: getBusinessDateKey(Date.now(), backup.settings?.dayStartHour ?? 6),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'restore_backup');
  }
}

export async function fetchShiftInvoices(shiftId: string): Promise<Invoice[]> {
  try {
    const q = query(collection(db, 'invoices'), where('shiftId', '==', shiftId), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Invoice);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'invoices');
  }
}
