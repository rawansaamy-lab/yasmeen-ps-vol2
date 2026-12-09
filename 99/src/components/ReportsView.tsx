import React, { useMemo, useState } from 'react';
import { BarChart3, FileSpreadsheet, Percent, Printer } from 'lucide-react';
import type { CafeSettings, DiscountRecord, Expense, Invoice, Shift } from '../types/cafe';
import {
  formatDateTimeAr,
  formatDiscountLabel,
  formatMinutesArabic,
  formatMoney,
  getBusinessDateKey,
  getPlayModeLabel,
  round2,
} from '../lib/billing';
import { exportReportToExcel } from '../lib/exportUtils';

interface ReportsViewProps {
  invoices: Invoice[];
  expenses: Expense[];
  shifts: Shift[];
  discounts: DiscountRecord[];
  settings: CafeSettings;
}

type ReportRange = 'daily' | 'weekly' | 'monthly';
type ReportTab = 'financial' | 'discounts';

export const ReportsView: React.FC<ReportsViewProps> = ({
  invoices,
  expenses,
  shifts,
  discounts,
  settings,
}) => {
  const [reportTab, setReportTab] = useState<ReportTab>('financial');
  const [range, setRange] = useState<ReportRange>('daily');
  const [anchorDate, setAnchorDate] = useState(() =>
    getBusinessDateKey(Date.now(), settings.dayStartHour)
  );

  const dateBounds = useMemo(() => {
    const end = anchorDate;
    const base = new Date(`${anchorDate}T12:00:00`);
    if (range === 'daily') {
      return { start: anchorDate, end, label: `تقرير يوم ${anchorDate}` };
    }
    if (range === 'weekly') {
      const startD = new Date(base);
      startD.setDate(startD.getDate() - 6);
      const start = startD.toISOString().slice(0, 10);
      return { start, end, label: `تقرير أسبوعي (${start} إلى ${end})` };
    }
    const monthPrefix = anchorDate.slice(0, 7);
    return {
      start: `${monthPrefix}-01`,
      end: `${monthPrefix}-31`,
      label: `تقرير شهري (${monthPrefix})`,
    };
  }, [range, anchorDate]);

  const filteredInvoices = useMemo(
    () =>
      invoices.filter(
        (inv) => inv.dateKey >= dateBounds.start && inv.dateKey <= dateBounds.end
      ),
    [invoices, dateBounds]
  );

  const paidInvoices = useMemo(
    () => filteredInvoices.filter((inv) => inv.status === 'paid'),
    [filteredInvoices]
  );

  const filteredExpenses = useMemo(
    () =>
      expenses.filter(
        (exp) => exp.dateKey >= dateBounds.start && exp.dateKey <= dateBounds.end
      ),
    [expenses, dateBounds]
  );

  const filteredShifts = useMemo(
    () =>
      shifts.filter(
        (sh) => sh.dateKey >= dateBounds.start && sh.dateKey <= dateBounds.end
      ),
    [shifts, dateBounds]
  );

  const filteredDiscounts = useMemo(
    () =>
      discounts.filter(
        (d) => d.dateKey >= dateBounds.start && d.dateKey <= dateBounds.end
      ),
    [discounts, dateBounds]
  );

  const activeDiscounts = useMemo(
    () => filteredDiscounts.filter((d) => d.status === 'active'),
    [filteredDiscounts]
  );

  const stats = useMemo(() => {
    // Received revenue only (finalTotal) — discounted amount is NEVER counted as revenue
    const totalRevenue = round2(
      paidInvoices.reduce((sum, inv) => sum + inv.finalTotal, 0)
    );
    const totalDiscounts = round2(
      paidInvoices.reduce((sum, inv) => sum + (inv.discountAmount || 0), 0)
    );
    const totalExpenses = round2(
      filteredExpenses.reduce((sum, exp) => sum + exp.amount, 0)
    );
    const netProfit = round2(totalRevenue - totalExpenses);
    const sessionCount = paidInvoices.length;
    const totalMinutes = paidInvoices.reduce((sum, inv) => sum + inv.durationMinutes, 0);
    const avgDurationMinutes =
      sessionCount > 0 ? Math.round(totalMinutes / sessionCount) : 0;

    // Station usage
    const stationMap = new Map<
      string,
      { name: string; count: number; revenue: number; minutes: number }
    >();
    let singleCount = 0;
    let multiCount = 0;

    for (const inv of paidInvoices) {
      if (inv.mode === 'single') singleCount++;
      else multiCount++;
      const cur = stationMap.get(inv.stationName) || {
        name: inv.stationName,
        count: 0,
        revenue: 0,
        minutes: 0,
      };
      cur.count += 1;
      cur.revenue = round2(cur.revenue + inv.finalTotal);
      cur.minutes += inv.durationMinutes;
      stationMap.set(inv.stationName, cur);
    }

    const stationBreakdown = Array.from(stationMap.values()).sort(
      (a, b) => b.count - a.count || b.revenue - a.revenue
    );

    const mostUsedStation =
      stationBreakdown.length > 0
        ? `${stationBreakdown[0].name} (${stationBreakdown[0].count} جلسة)`
        : '—';

    const mostUsedMode =
      sessionCount === 0
        ? '—'
        : singleCount >= multiCount
        ? `${getPlayModeLabel('single')} (${singleCount})`
        : `${getPlayModeLabel('multi')} (${multiCount})`;

    return {
      totalRevenue,
      totalDiscounts,
      totalExpenses,
      netProfit,
      sessionCount,
      avgDurationMinutes,
      mostUsedStation,
      mostUsedMode,
      singleCount,
      multiCount,
      stationBreakdown,
    };
  }, [paidInvoices, filteredExpenses]);

  const discountStats = useMemo(() => {
    const shiftLookup = new Map<string, Shift>();
    for (const sh of shifts) {
      shiftLookup.set(sh.id, sh);
    }

    const totalDiscountAmount = round2(
      activeDiscounts.reduce((sum, d) => sum + d.discountAmount, 0)
    );
    const discountedCount = activeDiscounts.length;
    const avgDiscount =
      discountedCount > 0 ? round2(totalDiscountAmount / discountedCount) : 0;
    const maxDiscount =
      discountedCount > 0
        ? round2(Math.max(...activeDiscounts.map((d) => d.discountAmount)))
        : 0;

    const byDayMap = new Map<string, { dateKey: string; count: number; total: number }>();
    const byShiftMap = new Map<string, { label: string; count: number; total: number }>();
    const byEmployeeMap = new Map<
      string,
      { name: string; role: string; count: number; total: number }
    >();

    for (const d of activeDiscounts) {
      const dayEntry = byDayMap.get(d.dateKey) || { dateKey: d.dateKey, count: 0, total: 0 };
      dayEntry.count += 1;
      dayEntry.total = round2(dayEntry.total + d.discountAmount);
      byDayMap.set(d.dateKey, dayEntry);

      const shiftKey = d.shiftId || '__no_shift__';
      const sh = d.shiftId ? shiftLookup.get(d.shiftId) : undefined;
      const shiftLabel = sh
        ? `${sh.staffName} (${sh.dateKey})`
        : d.shiftId
        ? `شيفت ${d.staffName || ''}`.trim()
        : 'خارج الشيفت';
      const shEntry = byShiftMap.get(shiftKey) || { label: shiftLabel, count: 0, total: 0 };
      shEntry.count += 1;
      shEntry.total = round2(shEntry.total + d.discountAmount);
      byShiftMap.set(shiftKey, shEntry);

      const empKey = d.appliedByUid || d.appliedByName;
      const empEntry = byEmployeeMap.get(empKey) || {
        name: d.appliedByName,
        role: d.appliedByRole === 'manager' ? 'مدير' : 'موظف',
        count: 0,
        total: 0,
      };
      empEntry.count += 1;
      empEntry.total = round2(empEntry.total + d.discountAmount);
      byEmployeeMap.set(empKey, empEntry);
    }

    return {
      totalDiscountAmount,
      discountedCount,
      avgDiscount,
      maxDiscount,
      byDay: Array.from(byDayMap.values()).sort((a, b) => b.dateKey.localeCompare(a.dateKey)),
      byShift: Array.from(byShiftMap.values()).sort((a, b) => b.total - a.total),
      byEmployee: Array.from(byEmployeeMap.values()).sort((a, b) => b.total - a.total),
    };
  }, [activeDiscounts, shifts]);

  const handleExportExcel = () => {
    exportReportToExcel({
      periodLabel: dateBounds.label,
      currency: settings.currency,
      summary: {
        totalRevenue: stats.totalRevenue,
        totalDiscounts: stats.totalDiscounts,
        sessionCount: stats.sessionCount,
        mostUsedStation: stats.mostUsedStation,
        mostUsedMode: stats.mostUsedMode,
        avgDurationMinutes: stats.avgDurationMinutes,
        totalExpenses: stats.totalExpenses,
        netProfit: stats.netProfit,
      },
      invoices: filteredInvoices,
      expenses: filteredExpenses,
      shifts: filteredShifts,
      discounts: filteredDiscounts,
    });
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="no-print flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-1 rounded-xl bg-[#11131a] border border-zinc-800">
            <button
              type="button"
              onClick={() => setReportTab('financial')}
              className={`min-h-[40px] flex items-center gap-1.5 px-4 rounded-lg text-xs font-bold transition-colors ${
                reportTab === 'financial'
                  ? 'bg-emerald-600 text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>التقرير المالي</span>
            </button>
            <button
              type="button"
              onClick={() => setReportTab('discounts')}
              className={`min-h-[40px] flex items-center gap-1.5 px-4 rounded-lg text-xs font-bold transition-colors ${
                reportTab === 'discounts'
                  ? 'bg-amber-600 text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Percent className="w-3.5 h-3.5" />
              <span>تقرير الخصومات ({activeDiscounts.length})</span>
            </button>
          </div>

          <div className="inline-flex p-1 rounded-xl bg-[#11131a] border border-zinc-800">
            {(
              [
                ['daily', 'يومي'],
                ['weekly', 'أسبوعي'],
                ['monthly', 'شهري'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setRange(key)}
                className={`min-h-[40px] px-4 rounded-lg text-xs font-bold transition-colors ${
                  range === key ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <input
            type="date"
            value={anchorDate}
            onChange={(e) => setAnchorDate(e.target.value)}
            className="min-h-[42px] rounded-xl bg-[#11131a] border border-zinc-800 px-3 text-xs font-mono-num text-white"
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportExcel}
            className="min-h-[42px] flex items-center gap-2 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>تصدير Excel</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-[42px] flex items-center gap-2 px-4 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold whitespace-nowrap"
          >
            <Printer className="w-4 h-4" />
            <span>طباعة / PDF</span>
          </button>
        </div>
      </div>

      {/* Printable Report Body */}
      <div className="print-sheet space-y-6">
        <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
          <div>
            <h2 className="text-lg font-extrabold">{settings.cafeName}</h2>
            <p className="text-xs text-zinc-400">
              {reportTab === 'financial' ? 'التقرير المالي' : 'تقرير الخصومات'} · {dateBounds.label}
            </p>
          </div>
        </div>

        {reportTab === 'financial' ? (
          <>
            {/* Financial Metrics Grid */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
              <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 p-4">
                <div className="text-xs text-zinc-400">الإيرادات المستلمة</div>
                <div className="font-mono-num text-xl font-extrabold text-emerald-400 mt-1">
                  {formatMoney(stats.totalRevenue, settings.currency)}
                </div>
              </div>
              <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 p-4">
                <div className="text-xs text-zinc-400">الخصومات الممنوحة</div>
                <div className="font-mono-num text-xl font-extrabold text-amber-400 mt-1">
                  {formatMoney(stats.totalDiscounts, settings.currency)}
                </div>
              </div>
              <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 p-4">
                <div className="text-xs text-zinc-400">إجمالي المصروفات</div>
                <div className="font-mono-num text-xl font-extrabold text-rose-400 mt-1">
                  {formatMoney(stats.totalExpenses, settings.currency)}
                </div>
              </div>
              <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 p-4">
                <div className="text-xs text-zinc-400">صافي الربح</div>
                <div className="font-mono-num text-xl font-extrabold text-white mt-1">
                  {formatMoney(stats.netProfit, settings.currency)}
                </div>
              </div>
              <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 p-4 col-span-2 lg:col-span-1">
                <div className="text-xs text-zinc-400">عدد الجلسات</div>
                <div className="font-mono-num text-xl font-extrabold text-purple-400 mt-1">
                  {stats.sessionCount}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4">
              <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 p-4">
                <div className="text-xs text-zinc-400">أكثر جهاز استخداماً</div>
                <div className="text-base font-bold text-white mt-1">{stats.mostUsedStation}</div>
              </div>
              <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 p-4">
                <div className="text-xs text-zinc-400">أكثر نوع لعب استخداماً</div>
                <div className="text-base font-bold text-white mt-1">{stats.mostUsedMode}</div>
              </div>
              <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 p-4">
                <div className="text-xs text-zinc-400">متوسط مدة الجلسة</div>
                <div className="font-mono-num text-base font-bold text-white mt-1">
                  {formatMinutesArabic(stats.avgDurationMinutes)}
                </div>
              </div>
            </div>

            {/* Station Usage Breakdown */}
            <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 p-5 space-y-4">
              <h3 className="text-sm font-extrabold text-white">أداء الأجهزة في الفترة</h3>
              {stats.stationBreakdown.length === 0 ? (
                <div className="text-xs text-zinc-500 py-4 text-center">
                  لا توجد جلسات منتهية في هذه الفترة لعرض توزيع الأجهزة.
                </div>
              ) : (
                <div className="space-y-3">
                  {stats.stationBreakdown.map((st) => {
                    const maxRev = Math.max(...stats.stationBreakdown.map((x) => x.revenue), 1);
                    const pct = Math.round((st.revenue / maxRev) * 100);
                    return (
                      <div key={st.name} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-white">
                            {st.name} ·{' '}
                            <span className="text-zinc-400 font-normal">
                              {st.count} جلسة ({formatMinutesArabic(st.minutes)})
                            </span>
                          </span>
                          <span className="font-mono-num font-bold text-emerald-400">
                            {formatMoney(st.revenue, settings.currency)}
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-zinc-900 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-emerald-500"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        ) : (
          <>
            {/* Discounts KPI Grid */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 p-4">
                <div className="text-xs text-zinc-400">إجمالي الخصومات السارية</div>
                <div className="font-mono-num text-xl font-extrabold text-amber-400 mt-1">
                  {formatMoney(discountStats.totalDiscountAmount, settings.currency)}
                </div>
              </div>
              <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 p-4">
                <div className="text-xs text-zinc-400">الفواتير المخفضة</div>
                <div className="font-mono-num text-xl font-extrabold text-white mt-1">
                  {discountStats.discountedCount}
                </div>
              </div>
              <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 p-4">
                <div className="text-xs text-zinc-400">متوسط قيمة الخصم</div>
                <div className="font-mono-num text-xl font-extrabold text-purple-400 mt-1">
                  {formatMoney(discountStats.avgDiscount, settings.currency)}
                </div>
              </div>
              <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 p-4">
                <div className="text-xs text-zinc-400">أعلى خصم</div>
                <div className="font-mono-num text-xl font-extrabold text-emerald-400 mt-1">
                  {formatMoney(discountStats.maxDiscount, settings.currency)}
                </div>
              </div>
            </div>

            {/* Breakdowns: Per Day, Per Shift, Per Employee */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* By Day */}
              <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 p-4 space-y-3">
                <h3 className="text-sm font-extrabold text-white">الخصومات حسب اليوم</h3>
                {discountStats.byDay.length === 0 ? (
                  <div className="text-xs text-zinc-500 py-4 text-center">لا توجد بيانات</div>
                ) : (
                  <div className="space-y-2 text-xs">
                    {discountStats.byDay.map((row) => (
                      <div
                        key={row.dateKey}
                        className="flex items-center justify-between py-2 border-b border-zinc-800/60 last:border-0"
                      >
                        <div>
                          <div className="font-mono-num font-bold text-white">{row.dateKey}</div>
                          <div className="text-[11px] text-zinc-500">{row.count} فاتورة</div>
                        </div>
                        <span className="font-mono-num font-bold text-amber-400">
                          {formatMoney(row.total, settings.currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* By Shift */}
              <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 p-4 space-y-3">
                <h3 className="text-sm font-extrabold text-white">الخصومات حسب الشيفت</h3>
                {discountStats.byShift.length === 0 ? (
                  <div className="text-xs text-zinc-500 py-4 text-center">لا توجد بيانات</div>
                ) : (
                  <div className="space-y-2 text-xs">
                    {discountStats.byShift.map((row, idx) => (
                      <div
                        key={`${row.label}_${idx}`}
                        className="flex items-center justify-between py-2 border-b border-zinc-800/60 last:border-0"
                      >
                        <div>
                          <div className="font-bold text-white">{row.label}</div>
                          <div className="text-[11px] text-zinc-500">{row.count} فاتورة</div>
                        </div>
                        <span className="font-mono-num font-bold text-amber-400">
                          {formatMoney(row.total, settings.currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* By Employee / Manager */}
              <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 p-4 space-y-3">
                <h3 className="text-sm font-extrabold text-white">الخصومات حسب الموظف / المدير</h3>
                {discountStats.byEmployee.length === 0 ? (
                  <div className="text-xs text-zinc-500 py-4 text-center">لا توجد بيانات</div>
                ) : (
                  <div className="space-y-2 text-xs">
                    {discountStats.byEmployee.map((row) => (
                      <div
                        key={row.name}
                        className="flex items-center justify-between py-2 border-b border-zinc-800/60 last:border-0"
                      >
                        <div>
                          <div className="font-bold text-white">
                            {row.name}{' '}
                            <span className="text-zinc-400 font-normal">({row.role})</span>
                          </div>
                          <div className="text-[11px] text-zinc-500">{row.count} عملية خصم</div>
                        </div>
                        <span className="font-mono-num font-bold text-amber-400">
                          {formatMoney(row.total, settings.currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Detailed Discounts Log Table */}
            <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 overflow-hidden">
              <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-white">
                  سجل عمليات الخصم ({filteredDiscounts.length})
                </h3>
              </div>
              {filteredDiscounts.length === 0 ? (
                <div className="p-8 text-center text-xs text-zinc-500">
                  لا توجد خصومات مسجلة في هذه الفترة.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead className="bg-[#0d1016] border-b border-zinc-800 text-zinc-400">
                      <tr>
                        <th className="py-3 px-4 font-semibold">الفاتورة</th>
                        <th className="py-3 px-4 font-semibold">الجهاز</th>
                        <th className="py-3 px-4 font-semibold">الأصلي</th>
                        <th className="py-3 px-4 font-semibold">الخصم</th>
                        <th className="py-3 px-4 font-semibold">المدفوع</th>
                        <th className="py-3 px-4 font-semibold">السبب</th>
                        <th className="py-3 px-4 font-semibold">بواسطة</th>
                        <th className="py-3 px-4 font-semibold">التاريخ</th>
                        <th className="py-3 px-4 font-semibold">الحالة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/70">
                      {filteredDiscounts.map((d) => (
                        <tr key={d.id} className="hover:bg-zinc-900/50">
                          <td className="py-3 px-4 font-mono-num font-bold text-white whitespace-nowrap">
                            <div>{d.invoiceNumber}</div>
                            <div className="text-[10px] text-zinc-500">{d.sessionId}</div>
                          </td>
                          <td className="py-3 px-4 text-zinc-300 whitespace-nowrap">
                            {d.stationName} · {getPlayModeLabel(d.mode)}
                          </td>
                          <td className="py-3 px-4 font-mono-num text-zinc-300 whitespace-nowrap">
                            {formatMoney(d.originalTotal, settings.currency)}
                          </td>
                          <td className="py-3 px-4 font-mono-num text-amber-400 font-bold whitespace-nowrap">
                            -{formatMoney(d.discountAmount, settings.currency)} (
                            {formatDiscountLabel(d.discountType, d.discountValue, settings.currency)})
                          </td>
                          <td className="py-3 px-4 font-mono-num text-emerald-400 font-bold whitespace-nowrap">
                            {formatMoney(d.finalAmount, settings.currency)}
                          </td>
                          <td className="py-3 px-4 text-zinc-300 max-w-[180px] truncate" title={d.reason}>
                            {d.reason || '—'}
                          </td>
                          <td className="py-3 px-4 text-zinc-300 whitespace-nowrap">
                            {d.appliedByName}{' '}
                            <span className="text-zinc-500">
                              ({d.appliedByRole === 'manager' ? 'مدير' : 'موظف'})
                            </span>
                          </td>
                          <td className="py-3 px-4 text-zinc-400 whitespace-nowrap">
                            {formatDateTimeAr(d.appliedAtMs)}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            {d.status === 'active' ? (
                              <span className="text-emerald-400 font-semibold">ساري</span>
                            ) : d.status === 'corrected' ? (
                              <span className="text-amber-400 font-semibold">معدل</span>
                            ) : (
                              <span className="text-rose-400 font-semibold">ملغى</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
