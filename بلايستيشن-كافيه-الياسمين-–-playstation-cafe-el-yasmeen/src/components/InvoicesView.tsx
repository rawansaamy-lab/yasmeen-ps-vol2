import React, { useMemo, useState } from 'react';
import { Ban, Eye, History, Percent, Printer, Search, X } from 'lucide-react';
import type { ActivityLog, Invoice, UserRole } from '../types/cafe';
import {
  formatDateTimeAr,
  formatDiscountLabel,
  formatMinutesArabic,
  formatMoney,
  getPlayModeLabel,
} from '../lib/billing';

interface InvoicesViewProps {
  invoices: Invoice[];
  activityLogs: ActivityLog[];
  currency: string;
  userRole: UserRole;
  onViewInvoice: (invoice: Invoice) => void;
  onCorrectDiscount: (invoice: Invoice) => void;
  onCancelInvoice: (invoice: Invoice, reason: string) => Promise<void>;
}

export const InvoicesView: React.FC<InvoicesViewProps> = ({
  invoices,
  activityLogs,
  currency,
  userRole,
  onViewInvoice,
  onCorrectDiscount,
  onCancelInvoice,
}) => {
  const [subTab, setSubTab] = useState<'invoices' | 'logs'>('invoices');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'cancelled'>('all');

  const [cancellingInv, setCancellingInv] = useState<Invoice | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelBusy, setCancelBusy] = useState(false);

  const filteredInvoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (statusFilter !== 'all' && inv.status !== statusFilter) return false;
      if (dateFilter && inv.dateKey !== dateFilter) return false;
      if (!q) return true;
      return (
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.customerName.toLowerCase().includes(q) ||
        inv.stationName.toLowerCase().includes(q) ||
        inv.staffName.toLowerCase().includes(q)
      );
    });
  }, [invoices, searchQuery, dateFilter, statusFilter]);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activityLogs.filter((log) => {
      if (dateFilter && log.dateKey !== dateFilter) return false;
      if (!q) return true;
      return (
        log.action.toLowerCase().includes(q) ||
        log.details.toLowerCase().includes(q) ||
        log.actorName.toLowerCase().includes(q)
      );
    });
  }, [activityLogs, searchQuery, dateFilter]);

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancellingInv || !cancelReason.trim()) return;
    setCancelBusy(true);
    try {
      await onCancelInvoice(cancellingInv, cancelReason.trim());
      setCancellingInv(null);
      setCancelReason('');
    } finally {
      setCancelBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Sub-navigation + Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-xl bg-[#11131a] border border-zinc-800 self-start">
          <button
            type="button"
            onClick={() => setSubTab('invoices')}
            className={`min-h-[40px] px-4 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
              subTab === 'invoices' ? 'bg-emerald-600 text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            الفواتير ({invoices.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('logs')}
            className={`min-h-[40px] flex items-center gap-1.5 px-4 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
              subTab === 'logs' ? 'bg-purple-600 text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>سجل العمليات ({activityLogs.length})</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-zinc-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                subTab === 'invoices'
                  ? 'بحث برقم الفاتورة، العميل، الجهاز...'
                  : 'بحث في سجل العمليات...'
              }
              className="w-full min-h-[42px] rounded-xl bg-[#11131a] border border-zinc-800 pr-9 pl-3 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
            />
          </div>
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="min-h-[42px] rounded-xl bg-[#11131a] border border-zinc-800 px-3 text-xs font-mono-num text-zinc-200 focus:outline-none focus:border-emerald-500"
          />
          {dateFilter && (
            <button
              type="button"
              onClick={() => setDateFilter('')}
              className="min-h-[42px] px-3 rounded-xl bg-zinc-800 text-xs text-zinc-300 hover:text-white"
            >
              مسح التاريخ
            </button>
          )}
          {subTab === 'invoices' && (
            <div className="inline-flex p-1 rounded-xl bg-[#11131a] border border-zinc-800">
              {(['all', 'paid', 'cancelled'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    statusFilter === st ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {st === 'all' ? 'الكل' : st === 'paid' ? 'مدفوعة' : 'ملغاة'}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Content */}
      {subTab === 'invoices' ? (
        filteredInvoices.length === 0 ? (
          <div className="rounded-2xl bg-[#11131a] border border-dashed border-zinc-800 p-10 text-center text-sm text-zinc-400">
            لا توجد فواتير مطابقة للبحث.
          </div>
        ) : (
          <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-[#0d1016] border-b border-zinc-800 text-zinc-400">
                  <tr>
                    <th className="py-3 px-4 font-semibold">رقم الفاتورة</th>
                    <th className="py-3 px-4 font-semibold">التاريخ والوقت</th>
                    <th className="py-3 px-4 font-semibold">الجهاز والنوع</th>
                    <th className="py-3 px-4 font-semibold">العميل</th>
                    <th className="py-3 px-4 font-semibold">المدة</th>
                    <th className="py-3 px-4 font-semibold">الإجمالي</th>
                    <th className="py-3 px-4 font-semibold">الحالة</th>
                    <th className="py-3 px-4 font-semibold">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {filteredInvoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-zinc-900/50 transition-colors">
                      <td className="py-3 px-4 font-mono-num font-bold text-white whitespace-nowrap">
                        {inv.invoiceNumber}
                      </td>
                      <td className="py-3 px-4 text-zinc-400 whitespace-nowrap">
                        {formatDateTimeAr(inv.endedAtMs)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="font-bold text-zinc-100">{inv.stationName}</span>
                        <span className="text-zinc-500 mx-1.5">·</span>
                        <span
                          className={
                            inv.mode === 'multi' ? 'text-purple-400' : 'text-emerald-400'
                          }
                        >
                          {inv.billingType === 'match' ? 'ماتش ' : ''}
                          {getPlayModeLabel(inv.mode)}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-zinc-300">{inv.customerName || '—'}</td>
                      <td className="py-3 px-4 font-mono-num text-zinc-300 whitespace-nowrap">
                        {inv.billingType === 'match'
                          ? `${inv.matchCount || 1} ماتش`
                          : formatMinutesArabic(inv.durationMinutes)}
                      </td>
                      <td className="py-3 px-4 font-mono-num whitespace-nowrap">
                        <div className="font-extrabold text-emerald-400">
                          {formatMoney(inv.finalTotal, currency)}
                        </div>
                        {(inv.discountAmount ?? 0) > 0 && (
                          <div className="text-[11px] text-amber-300">
                            خصم{' '}
                            {formatDiscountLabel(inv.discountType, inv.discountValue, currency)} (-
                            {formatMoney(inv.discountAmount || 0, currency)})
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {inv.status === 'paid' ? (
                          <span className="text-emerald-400 font-semibold">مدفوعة</span>
                        ) : (
                          <span className="text-rose-400 font-semibold" title={inv.cancelReason}>
                            ملغاة
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onViewInvoice(inv)}
                            className="p-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                            title="عرض وطباعة"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onViewInvoice(inv)}
                            className="p-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                            title="طباعة"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          {inv.status === 'paid' && userRole === 'manager' && (
                            <>
                              <button
                                type="button"
                                onClick={() => onCorrectDiscount(inv)}
                                className="p-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300"
                                title="تصحيح الخصم (للمدير)"
                              >
                                <Percent className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setCancellingInv(inv);
                                  setCancelReason('');
                                }}
                                className="p-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-400"
                                title="إلغاء الفاتورة"
                              >
                                <Ban className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : filteredLogs.length === 0 ? (
        <div className="rounded-2xl bg-[#11131a] border border-dashed border-zinc-800 p-10 text-center text-sm text-zinc-400">
          لا توجد عمليات مسجلة مطابقة للبحث.
        </div>
      ) : (
        <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 divide-y divide-zinc-800/70">
          {filteredLogs.map((log) => (
            <div
              key={log.id}
              className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-emerald-400">{log.action}</span>
                  <span className="text-zinc-600">·</span>
                  <span className="text-zinc-300">{log.details}</span>
                </div>
                <div className="text-zinc-500">
                  بواسطة: {log.actorName} · تاريخ التشغيل: {log.dateKey}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Cancel Invoice Modal */}
      {cancellingInv && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <form
            onSubmit={handleConfirmCancel}
            className="w-full max-w-md rounded-2xl bg-[#11131a] border border-zinc-800 p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">
                إلغاء فاتورة {cancellingInv.invoiceNumber}
              </h3>
              <button
                type="button"
                onClick={() => setCancellingInv(null)}
                className="p-2 rounded-lg text-zinc-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-zinc-400">
              القيمة: {formatMoney(cancellingInv.finalTotal, currency)} · الجهاز:{' '}
              {cancellingInv.stationName}. يرجى تسجيل سبب الإلغاء (مطلوب):
            </p>
            <textarea
              required
              maxLength={200}
              rows={3}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="مثال: خطأ في الحساب / العميل لم يبدأ اللعب..."
              className="w-full rounded-xl bg-zinc-900 border border-zinc-800 p-3 text-sm text-white focus:outline-none focus:border-rose-500"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setCancellingInv(null)}
                className="flex-1 min-h-[44px] rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-sm font-semibold"
              >
                تراجع
              </button>
              <button
                type="submit"
                disabled={cancelBusy || !cancelReason.trim()}
                className="flex-1 min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-sm font-bold"
              >
                {cancelBusy ? 'جاري الإلغاء...' : 'تأكيد الإلغاء'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
