import React from 'react';
import { Printer, X } from 'lucide-react';
import type { Invoice } from '../types/cafe';
import {
  formatDateTimeAr,
  formatDiscountLabel,
  formatMinutesArabic,
  formatMoney,
  getPlayModeLabel,
} from '../lib/billing';

interface InvoiceReceiptModalProps {
  invoice: Invoice;
  cafeName: string;
  currency: string;
  onClose: () => void;
}

export const InvoiceReceiptModal: React.FC<InvoiceReceiptModalProps> = ({
  invoice,
  cafeName,
  currency,
  onClose,
}) => {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="print-sheet w-full max-w-md rounded-2xl bg-[#11131a] border border-zinc-800 overflow-hidden shadow-2xl">
        <div className="no-print flex items-center justify-between px-5 py-4 border-b border-zinc-800">
          <h3 className="text-sm font-bold text-white">تفاصيل الفاتورة</h3>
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
              onClick={onClose}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-4 text-sm">
          <div className="text-center space-y-1 border-b border-zinc-800 pb-4">
            <div className="text-lg font-extrabold">{cafeName}</div>
            <div className="text-xs text-zinc-400 font-mono-num">{invoice.invoiceNumber}</div>
            <div className="text-xs text-zinc-500">{formatDateTimeAr(invoice.endedAtMs)}</div>
            {invoice.status === 'cancelled' && (
              <div className="mt-2 text-xs font-bold text-rose-400">
                فاتورة ملغاة — السبب: {invoice.cancelReason}
              </div>
            )}
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-zinc-400">الجهاز:</span>
              <span className="font-bold">{invoice.stationName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-400">نوع اللعب:</span>
              <span className="font-bold">
                {invoice.billingType === 'match' ? 'ماتش ' : ''}
                {getPlayModeLabel(invoice.mode)} (
                {formatMoney(invoice.hourlyRate, currency)}
                {invoice.billingType === 'match' ? '/ماتش' : '/س'})
              </span>
            </div>
            {invoice.customerName && (
              <div className="flex justify-between">
                <span className="text-zinc-400">العميل:</span>
                <span className="font-bold">{invoice.customerName}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-zinc-400">
                {invoice.billingType === 'match' ? 'عدد الماتشات / المدة:' : 'المدة:'}
              </span>
              <span className="font-mono-num font-bold">
                {invoice.billingType === 'match'
                  ? `${invoice.matchCount || 1} ماتش (${formatMinutesArabic(invoice.durationMinutes)})`
                  : formatMinutesArabic(invoice.durationMinutes)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-400">الكاشير:</span>
              <span>{invoice.staffName}</span>
            </div>
          </div>

          <div className="border-t border-zinc-800 pt-3 space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-zinc-300">
                {(invoice.discountAmount ?? 0) > 0 ? 'السعر الأصلي' : 'حساب اللعب'}
              </span>
              <span className="font-mono-num font-semibold">
                {formatMoney(invoice.originalTotal ?? invoice.playCost, currency)}
              </span>
            </div>
            {invoice.extras.map((ex) => (
              <div key={ex.id} className="flex justify-between text-zinc-400">
                <span>
                  {ex.name} × {ex.quantity}
                </span>
                <span className="font-mono-num">
                  {formatMoney(ex.unitPrice * ex.quantity, currency)}
                </span>
              </div>
            ))}
            {(invoice.discountAmount ?? 0) > 0 && (
              <div className="space-y-1 text-amber-400">
                <div className="flex justify-between font-semibold">
                  <span>
                    الخصم (
                    {formatDiscountLabel(invoice.discountType, invoice.discountValue, currency)})
                  </span>
                  <span className="font-mono-num">
                    -{formatMoney(invoice.discountAmount || 0, currency)}
                  </span>
                </div>
                {invoice.discountReason && (
                  <div className="text-[11px] text-zinc-400">
                    سبب الخصم: {invoice.discountReason}
                  </div>
                )}
                {invoice.discountAppliedBy && (
                  <div className="text-[11px] text-zinc-500">
                    مطبق بواسطة: {invoice.discountAppliedBy}
                  </div>
                )}
              </div>
            )}
            {invoice.roundingDiff !== 0 && (
              <div className="flex justify-between text-amber-400">
                <span>التقريب / التعديل</span>
                <span className="font-mono-num">
                  {invoice.roundingDiff > 0 ? '+' : ''}
                  {formatMoney(invoice.roundingDiff, currency)}
                </span>
              </div>
            )}
          </div>

          <div className="border-t border-zinc-800 pt-3 flex items-center justify-between text-base font-extrabold">
            <span>الإجمالي النهائي</span>
            <span className="font-mono-num text-emerald-400">
              {formatMoney(invoice.finalTotal, currency)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
