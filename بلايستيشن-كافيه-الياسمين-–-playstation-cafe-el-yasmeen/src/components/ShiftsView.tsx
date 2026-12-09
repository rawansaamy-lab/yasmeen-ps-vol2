import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Lock,
  PlayCircle,
  Plus,
  Printer,
  Wallet,
  X,
} from 'lucide-react';
import type { Employee, Expense, Invoice, Shift, Station } from '../types/cafe';
import {
  formatDateTimeAr,
  formatMoney,
  round2,
} from '../lib/billing';

interface ShiftsViewProps {
  shifts: Shift[];
  activeShift: Shift | null;
  stations: Station[];
  invoices: Invoice[];
  expenses: Expense[];
  employees: Employee[];
  defaultOperatorName: string;
  currency: string;
  cafeName: string;
  onOpenShift: (staffName: string) => Promise<void>;
  onAddExpense: (title: string, category: string, amount: number) => Promise<void>;
  onCloseShift: (
    shift: Shift,
    totalRevenue: number,
    totalExpenses: number,
    invoiceCount: number,
    notes: string
  ) => Promise<Shift>;
}

export const ShiftsView: React.FC<ShiftsViewProps> = ({
  shifts,
  activeShift,
  stations,
  invoices,
  expenses,
  employees,
  defaultOperatorName,
  currency,
  cafeName,
  onOpenShift,
  onAddExpense,
  onCloseShift,
}) => {
  const [staffInput, setStaffInput] = useState(defaultOperatorName);
  const [expTitle, setExpTitle] = useState('');
  const [expCategory, setExpCategory] = useState('تشغيل');
  const [expAmount, setExpAmount] = useState('');
  const [closeNotes, setCloseNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [reportShift, setReportShift] = useState<Shift | null>(null);

  const openStations = useMemo(
    () => stations.filter((s) => s.status !== 'available'),
    [stations]
  );

  const activeShiftInvoices = useMemo(
    () =>
      activeShift
        ? invoices.filter((inv) => inv.shiftId === activeShift.id && inv.status === 'paid')
        : [],
    [activeShift, invoices]
  );

  const activeShiftExpenses = useMemo(
    () => (activeShift ? expenses.filter((e) => e.shiftId === activeShift.id) : []),
    [activeShift, expenses]
  );

  const activeRevenue = useMemo(
    () => round2(activeShiftInvoices.reduce((sum, inv) => sum + inv.finalTotal, 0)),
    [activeShiftInvoices]
  );
  const activeDiscountsTotal = useMemo(
    () => round2(activeShiftInvoices.reduce((sum, inv) => sum + (inv.discountAmount || 0), 0)),
    [activeShiftInvoices]
  );
  const activeExpensesTotal = useMemo(
    () => round2(activeShiftExpenses.reduce((sum, e) => sum + e.amount, 0)),
    [activeShiftExpenses]
  );
  const activeNet = round2(activeRevenue - activeExpensesTotal);

  const handleOpenShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staffInput.trim()) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      await onOpenShift(staffInput.trim());
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر بدء الشيفت';
      setErrorMsg(msg.startsWith('{') ? 'تعذر بدء الشيفت، يرجى المحاولة مرة أخرى.' : msg);
    } finally {
      setBusy(false);
    }
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(expAmount);
    if (!expTitle.trim() || Number.isNaN(amt) || amt <= 0) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      await onAddExpense(expTitle.trim(), expCategory, amt);
      setExpTitle('');
      setExpAmount('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر تسجيل المصروف';
      setErrorMsg(msg.startsWith('{') ? 'تعذر تسجيل المصروف، يرجى المحاولة مرة أخرى.' : msg);
    } finally {
      setBusy(false);
    }
  };

  const handleCloseShift = async () => {
    if (!activeShift || openStations.length > 0) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const closed = await onCloseShift(
        activeShift,
        activeRevenue,
        activeExpensesTotal,
        activeShiftInvoices.length,
        closeNotes.trim()
      );
      setCloseNotes('');
      setReportShift(closed);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر إغلاق الشيفت';
      setErrorMsg(msg.startsWith('{') ? 'تعذر إغلاق الشيفت، يرجى المحاولة مرة أخرى.' : msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {errorMsg && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-500/40 px-4 py-3 text-xs font-bold text-rose-300">
          {errorMsg}
        </div>
      )}
      {/* Active Shift or Open Shift Form */}
      {!activeShift ? (
        <form
          onSubmit={handleOpenShift}
          className="rounded-2xl bg-[#11131a] border border-zinc-800/90 p-5 sm:p-6 space-y-4 max-w-xl"
        >
          <div className="space-y-1">
            <h2 className="text-lg font-extrabold text-white">بدء شيفت جديد</h2>
            <p className="text-xs text-zinc-400">
              اختر اسم الموظف المسؤول عن الشيفت لتسجيل الفواتير والمصروفات باسمه.
            </p>
          </div>

          {employees.filter((e) => e.active).length > 0 && (
            <div className="flex flex-wrap gap-2">
              {employees
                .filter((e) => e.active)
                .map((emp) => (
                  <button
                    key={emp.id}
                    type="button"
                    onClick={() => setStaffInput(emp.name)}
                    className={`min-h-[40px] px-3.5 rounded-xl border text-xs font-bold transition-colors ${
                      staffInput === emp.name
                        ? 'bg-emerald-600/20 border-emerald-500 text-emerald-300'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    {emp.name}
                  </button>
                ))}
            </div>
          )}

          <div>
            <label className="block text-xs text-zinc-400 mb-1.5">اسم الموظف</label>
            <input
              type="text"
              required
              maxLength={80}
              value={staffInput}
              onChange={(e) => setStaffInput(e.target.value)}
              placeholder="اكتب اسم الموظف..."
              className="w-full min-h-[46px] rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 text-sm text-white focus:outline-none focus:border-emerald-500"
            />
          </div>

          <button
            type="submit"
            disabled={busy || !staffInput.trim()}
            className="min-h-[48px] px-6 flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-bold"
          >
            <PlayCircle className="w-4 h-4" />
            <span>{busy ? 'جاري الفتح...' : 'بدء الشيفت الآن'}</span>
          </button>
        </form>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Shift Overview & Close */}
          <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 p-5 space-y-5">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-lg font-extrabold text-white">
                  الشيفت المفتوح · {activeShift.staffName}
                </h2>
                <div className="text-xs text-zinc-400 mt-0.5">
                  بدأ في: {formatDateTimeAr(activeShift.startedAtMs)}
                </div>
              </div>
              <span className="text-xs font-bold text-emerald-400">نشط</span>
            </div>

            <div className="grid grid-cols-3 gap-3 p-4 rounded-xl bg-[#0b0d12] border border-zinc-800">
              <div>
                <div className="text-[11px] text-zinc-400">إجمالي الإيرادات</div>
                <div className="font-mono-num text-base sm:text-lg font-extrabold text-emerald-400">
                  {formatMoney(activeRevenue, currency)}
                </div>
                <div className="text-[11px] text-zinc-500 font-mono-num">
                  {activeShiftInvoices.length} فاتورة
                  {activeDiscountsTotal > 0 && (
                    <span className="text-amber-400">
                      {' '}
                      · خصومات: {formatMoney(activeDiscountsTotal, currency)}
                    </span>
                  )}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-zinc-400">المصروفات</div>
                <div className="font-mono-num text-base sm:text-lg font-extrabold text-rose-400">
                  {formatMoney(activeExpensesTotal, currency)}
                </div>
                <div className="text-[11px] text-zinc-500 font-mono-num">
                  {activeShiftExpenses.length} بند
                </div>
              </div>
              <div>
                <div className="text-[11px] text-zinc-400">صافي الإيراد</div>
                <div className="font-mono-num text-base sm:text-lg font-extrabold text-white">
                  {formatMoney(activeNet, currency)}
                </div>
              </div>
            </div>

            {openStations.length > 0 && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3.5 space-y-1.5 text-xs">
                <div className="flex items-center gap-2 font-bold text-amber-300">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>لا يمكن إغلاق الشيفت لوجود جلسات مفتوحة</span>
                </div>
                <p className="text-zinc-300">
                  يرجى إنهاء الحساب على الأجهزة التالية أولاً:{' '}
                  <strong className="text-white">
                    {openStations.map((s) => s.name).join('، ')}
                  </strong>
                </p>
              </div>
            )}

            <div className="space-y-3 pt-2 border-t border-zinc-800">
              <textarea
                rows={2}
                maxLength={300}
                value={closeNotes}
                onChange={(e) => setCloseNotes(e.target.value)}
                placeholder="ملاحظات إغلاق الشيفت (اختياري)..."
                className="w-full rounded-xl bg-zinc-900 border border-zinc-800 p-3 text-xs text-white focus:outline-none focus:border-purple-500"
              />
              <button
                type="button"
                disabled={busy || openStations.length > 0}
                onClick={handleCloseShift}
                className="w-full min-h-[48px] flex items-center justify-center gap-2 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-bold transition-colors"
              >
                <Lock className="w-4 h-4" />
                <span>إغلاق الشيفت وإظهار التقرير النهائي</span>
              </button>
            </div>
          </div>

          {/* Expenses Recording */}
          <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Wallet className="w-5 h-5 text-rose-400" />
              <h3 className="text-base font-extrabold text-white">تسجيل مصروفات الشيفت</h3>
            </div>

            <form onSubmit={handleAddExpense} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={expTitle}
                  onChange={(e) => setExpTitle(e.target.value)}
                  placeholder="بيان المصروف..."
                  className="sm:col-span-2 min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-xs text-white"
                />
                <select
                  value={expCategory}
                  onChange={(e) => setExpCategory(e.target.value)}
                  className="min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-xs text-white"
                >
                  <option value="تشغيل">تشغيل</option>
                  <option value="مشروبات وبضاعة">مشروبات وبضاعة</option>
                  <option value="صيانة">صيانة</option>
                  <option value="كهرباء ومرافق">كهرباء ومرافق</option>
                  <option value="أخرى">أخرى</option>
                </select>
              </div>
              <div className="flex gap-2">
                <input
                  type="number"
                  required
                  step="0.5"
                  min="0.5"
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  placeholder="المبلغ"
                  className="flex-1 min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-sm font-mono-num text-white"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[44px] px-5 flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold"
                >
                  <Plus className="w-4 h-4" />
                  <span>إضافة مصروف</span>
                </button>
              </div>
            </form>

            <div className="space-y-2 pt-2">
              <div className="text-xs font-semibold text-zinc-400">
                مصروفات هذا الشيفت ({activeShiftExpenses.length})
              </div>
              {activeShiftExpenses.length === 0 ? (
                <div className="py-6 text-center text-xs text-zinc-500 border border-dashed border-zinc-800 rounded-xl">
                  لم يتم تسجيل مصروفات في هذا الشيفت
                </div>
              ) : (
                <div className="divide-y divide-zinc-800/80 border border-zinc-800 rounded-xl bg-zinc-900/40 max-h-64 overflow-y-auto">
                  {activeShiftExpenses.map((exp) => (
                    <div key={exp.id} className="flex items-center justify-between p-3 text-xs">
                      <div>
                        <div className="font-semibold text-white">{exp.title}</div>
                        <div className="text-zinc-500">{exp.category}</div>
                      </div>
                      <span className="font-mono-num font-bold text-rose-400">
                        -{formatMoney(exp.amount, currency)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Past Shifts Log */}
      <div className="space-y-3">
        <h3 className="text-base font-extrabold text-white">سجل الشيفتات</h3>
        {shifts.length === 0 ? (
          <div className="rounded-2xl bg-[#11131a] border border-dashed border-zinc-800 p-8 text-center text-xs text-zinc-500">
            لا توجد شيفتات مسجلة بعد.
          </div>
        ) : (
          <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-[#0d1016] border-b border-zinc-800 text-zinc-400">
                  <tr>
                    <th className="py-3 px-4">الموظف</th>
                    <th className="py-3 px-4">البداية</th>
                    <th className="py-3 px-4">النهاية</th>
                    <th className="py-3 px-4">الإيرادات</th>
                    <th className="py-3 px-4">المصروفات</th>
                    <th className="py-3 px-4">الصافي</th>
                    <th className="py-3 px-4">الحالة</th>
                    <th className="py-3 px-4">التقرير</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {shifts.map((sh) => (
                    <tr key={sh.id} className="hover:bg-zinc-900/50">
                      <td className="py-3 px-4 font-bold text-white whitespace-nowrap">
                        {sh.staffName}
                      </td>
                      <td className="py-3 px-4 text-zinc-400 whitespace-nowrap">
                        {formatDateTimeAr(sh.startedAtMs)}
                      </td>
                      <td className="py-3 px-4 text-zinc-400 whitespace-nowrap">
                        {sh.endedAtMs ? formatDateTimeAr(sh.endedAtMs) : '—'}
                      </td>
                      <td className="py-3 px-4 font-mono-num text-emerald-400 font-bold whitespace-nowrap">
                        {formatMoney(sh.totalRevenue, currency)}
                      </td>
                      <td className="py-3 px-4 font-mono-num text-rose-400 whitespace-nowrap">
                        {formatMoney(sh.totalExpenses, currency)}
                      </td>
                      <td className="py-3 px-4 font-mono-num text-white font-bold whitespace-nowrap">
                        {formatMoney(sh.netRevenue, currency)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {sh.status === 'open' ? (
                          <span className="text-emerald-400 font-semibold">مفتوح</span>
                        ) : (
                          <span className="text-zinc-400">مغلق</span>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {sh.status === 'closed' && (
                          <button
                            type="button"
                            onClick={() => setReportShift(sh)}
                            className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-semibold"
                          >
                            عرض التقرير
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Shift Final Report Modal */}
      {reportShift && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="print-sheet w-full max-w-md rounded-2xl bg-[#11131a] border border-zinc-800 overflow-hidden shadow-2xl">
            <div className="no-print flex items-center justify-between px-5 py-4 border-b border-zinc-800">
              <h3 className="text-sm font-bold text-white">تقرير نهاية الشيفت</h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>طباعة / PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setReportShift(null)}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-6 space-y-4 text-xs">
              <div className="text-center border-b border-zinc-800 pb-4 space-y-1">
                <div className="text-lg font-extrabold">{cafeName}</div>
                <div className="text-zinc-400">تقرير إغلاق شيفت · {reportShift.staffName}</div>
              </div>
              <div className="space-y-2">
                <div className="flex justify-between">
                  <span className="text-zinc-400">وقت البداية:</span>
                  <span>{formatDateTimeAr(reportShift.startedAtMs)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-400">وقت الإغلاق:</span>
                  <span>
                    {reportShift.endedAtMs ? formatDateTimeAr(reportShift.endedAtMs) : '—'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-400">عدد الفواتير المدفوعة:</span>
                  <span className="font-mono-num font-bold">{reportShift.invoiceCount}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-400">إجمالي الإيرادات:</span>
                  <span className="font-mono-num font-bold text-emerald-400">
                    {formatMoney(reportShift.totalRevenue, currency)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-400">إجمالي المصروفات:</span>
                  <span className="font-mono-num font-bold text-rose-400">
                    {formatMoney(reportShift.totalExpenses, currency)}
                  </span>
                </div>
                <div className="border-t border-zinc-800 pt-2 flex justify-between text-sm font-extrabold">
                  <span>صافي الدرج / الإيراد:</span>
                  <span className="font-mono-num text-white">
                    {formatMoney(reportShift.netRevenue, currency)}
                  </span>
                </div>
                {reportShift.notes && (
                  <div className="pt-2 text-zinc-400">ملاحظات: {reportShift.notes}</div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
