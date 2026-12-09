import React from 'react';
import { Clock, DollarSign, Gamepad2, PlayCircle, Receipt } from 'lucide-react';
import type {
  BillingType,
  CafeSettings,
  Expense,
  Invoice,
  PlayMode,
  Shift,
  Station,
} from '../types/cafe';
import {
  formatMinutesArabic,
  formatMoney,
  formatTimeOnlyAr,
  getBusinessDateKey,
  round2,
} from '../lib/billing';
import { StationCard } from './StationCard';

interface DashboardViewProps {
  stations: Station[];
  invoices: Invoice[];
  expenses: Expense[];
  activeShift: Shift | null;
  settings: CafeSettings;
  nowMs: number;
  busy: boolean;
  onStartStation: (
    station: Station,
    mode: PlayMode,
    billingType: BillingType,
    customerName: string
  ) => void;
  onPauseStation: (station: Station) => void;
  onResumeStation: (station: Station) => void;
  onSwitchMode: (station: Station, newMode: PlayMode) => void;
  onUpdateMatchCount: (station: Station, matchCount: number) => void;
  onUpdateCustomer: (station: Station, customerName: string) => void;
  onOpenDiscount: (station: Station) => void;
  onOpenTransfer: (station: Station) => void;
  onOpenCheckout: (station: Station) => void;
  onGoToShifts: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  stations,
  invoices,
  expenses,
  activeShift,
  settings,
  nowMs,
  busy,
  onStartStation,
  onPauseStation,
  onResumeStation,
  onSwitchMode,
  onUpdateMatchCount,
  onUpdateCustomer,
  onOpenDiscount,
  onOpenTransfer,
  onOpenCheckout,
  onGoToShifts,
}) => {
  const todayKey = getBusinessDateKey(nowMs, settings.dayStartHour);
  const todayPaidInvoices = invoices.filter(
    (inv) => inv.dateKey === todayKey && inv.status === 'paid'
  );
  const todayRevenue = round2(
    todayPaidInvoices.reduce((sum, inv) => sum + inv.finalTotal, 0)
  );
  const activeCount = stations.filter((s) => s.status !== 'available').length;
  const availableCount = stations.length - activeCount;
  const todayMinutes = todayPaidInvoices.reduce((sum, inv) => sum + inv.durationMinutes, 0);

  // Active shift summary
  const shiftPaidInvoices = activeShift
    ? invoices.filter((inv) => inv.shiftId === activeShift.id && inv.status === 'paid')
    : [];
  const shiftRevenue = round2(
    shiftPaidInvoices.reduce((sum, inv) => sum + inv.finalTotal, 0)
  );
  const shiftExpensesTotal = activeShift
    ? round2(
        expenses
          .filter((e) => e.shiftId === activeShift.id)
          .reduce((sum, e) => sum + e.amount, 0)
      )
    : 0;
  const shiftNet = round2(shiftRevenue - shiftExpensesTotal);

  return (
    <div className="space-y-6">
      {/* KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>دخل اليوم</span>
            <DollarSign className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="font-mono-num text-xl sm:text-2xl font-extrabold text-emerald-400">
            {formatMoney(todayRevenue, settings.currency)}
          </div>
          <div className="text-[11px] text-zinc-500">تاريخ التشغيل: {todayKey}</div>
        </div>

        <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>الجلسات الحالية</span>
            <Gamepad2 className="w-4 h-4 text-purple-400" />
          </div>
          <div className="font-mono-num text-xl sm:text-2xl font-extrabold text-white">
            {activeCount} / {stations.length}
          </div>
          <div className="text-[11px] text-zinc-500">
            {availableCount} متاح · {activeCount} مشغول
          </div>
        </div>

        <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>الجلسات المنتهية اليوم</span>
            <Receipt className="w-4 h-4 text-zinc-400" />
          </div>
          <div className="font-mono-num text-xl sm:text-2xl font-extrabold text-white">
            {todayPaidInvoices.length}
          </div>
          <div className="text-[11px] text-zinc-500">فواتير مدفوعة</div>
        </div>

        <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>ساعات التشغيل اليوم</span>
            <Clock className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="font-mono-num text-xl sm:text-2xl font-extrabold text-white">
            {formatMinutesArabic(todayMinutes)}
          </div>
          <div className="text-[11px] text-zinc-500">إجمالي وقت اللعب المنتهي</div>
        </div>
      </div>

      {/* Current Shift Summary Strip */}
      <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        {activeShift ? (
          <>
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <span>الشيفت الحالي: {activeShift.staffName}</span>
                <span className="text-xs font-normal text-emerald-400">· مفتوح</span>
              </div>
              <div className="text-xs text-zinc-400 flex flex-wrap items-center gap-2">
                <span>بداية الشيفت: {formatTimeOnlyAr(activeShift.startedAtMs)}</span>
                <span aria-hidden="true">·</span>
                <span>
                  الإيرادات:{' '}
                  <strong className="font-mono-num text-emerald-400">
                    {formatMoney(shiftRevenue, settings.currency)}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  المصروفات:{' '}
                  <strong className="font-mono-num text-rose-400">
                    {formatMoney(shiftExpensesTotal, settings.currency)}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  الصافي:{' '}
                  <strong className="font-mono-num text-white">
                    {formatMoney(shiftNet, settings.currency)}
                  </strong>
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onGoToShifts}
              className="min-h-[42px] px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-bold text-zinc-100 whitespace-nowrap shrink-0"
            >
              إدارة الشيفت والمصروفات
            </button>
          </>
        ) : (
          <>
            <div className="space-y-0.5">
              <div className="text-sm font-bold text-amber-400">لا يوجد شيفت مفتوح حالياً</div>
              <div className="text-xs text-zinc-400">
                يمكنك فتح شيفت جديد باسم الموظف لتتبع الإيرادات والمصروفات بدقة.
              </div>
            </div>
            <button
              type="button"
              onClick={onGoToShifts}
              className="min-h-[44px] flex items-center justify-center gap-2 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold whitespace-nowrap shrink-0"
            >
              <PlayCircle className="w-4 h-4" />
              <span>فتح شيفت جديد</span>
            </button>
          </>
        )}
      </div>

      {/* Stations Grid */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base sm:text-lg font-extrabold text-white">
            الأجهزة ({stations.length})
          </h2>
          <div className="text-xs text-zinc-400 font-mono-num">
            ساعة: {formatMoney(settings.singleRate, settings.currency)} /{' '}
            {formatMoney(settings.multiRate, settings.currency)} · ماتش:{' '}
            {formatMoney(settings.singleMatchRate ?? 10, settings.currency)} /{' '}
            {formatMoney(settings.multiMatchRate ?? 20, settings.currency)}
          </div>
        </div>

        {stations.length === 0 ? (
          <div className="rounded-2xl bg-[#11131a] border border-dashed border-zinc-800 p-10 text-center text-sm text-zinc-400">
            لا توجد أجهزة مضافة حالياً. يمكنك إضافة أجهزة من الإعدادات.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {stations.map((station) => (
              <StationCard
                key={station.id}
                station={station}
                settings={settings}
                nowMs={nowMs}
                busy={busy}
                onStart={onStartStation}
                onPause={onPauseStation}
                onResume={onResumeStation}
                onSwitchMode={onSwitchMode}
                onUpdateMatchCount={onUpdateMatchCount}
                onUpdateCustomer={onUpdateCustomer}
                onOpenDiscount={onOpenDiscount}
                onOpenTransfer={onOpenTransfer}
                onOpenCheckout={onOpenCheckout}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
