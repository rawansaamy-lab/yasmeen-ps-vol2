import * as XLSX from 'xlsx';
import type { DiscountRecord, Expense, Invoice, Shift } from '../types/cafe';
import {
  formatDateTimeAr,
  formatDiscountLabel,
  formatMinutesArabic,
  getPlayModeLabel,
  round2,
} from './billing';

export interface ReportExportPayload {
  periodLabel: string;
  currency: string;
  summary: {
    totalRevenue: number;
    totalDiscounts?: number;
    sessionCount: number;
    mostUsedStation: string;
    mostUsedMode: string;
    avgDurationMinutes: number;
    totalExpenses: number;
    netProfit: number;
  };
  invoices: Invoice[];
  expenses: Expense[];
  shifts: Shift[];
  discounts?: DiscountRecord[];
}

export function exportReportToExcel(payload: ReportExportPayload): void {
  const wb = XLSX.utils.book_new();

  const summaryRows = [
    { البند: 'الفترة', القيمة: payload.periodLabel },
    { البند: 'إجمالي الإيرادات المستلمة', القيمة: round2(payload.summary.totalRevenue) },
    { البند: 'إجمالي الخصومات الممنوحة', القيمة: round2(payload.summary.totalDiscounts ?? 0) },
    { البند: 'العملة', القيمة: payload.currency },
    { البند: 'عدد الجلسات المدفوعة', القيمة: payload.summary.sessionCount },
    { البند: 'أكثر جهاز استخداماً', القيمة: payload.summary.mostUsedStation },
    { البند: 'أكثر نوع لعب استخداماً', القيمة: payload.summary.mostUsedMode },
    { البند: 'متوسط مدة الجلسة', القيمة: formatMinutesArabic(payload.summary.avgDurationMinutes) },
    { البند: 'إجمالي المصروفات', القيمة: round2(payload.summary.totalExpenses) },
    { البند: 'صافي الربح', القيمة: round2(payload.summary.netProfit) },
  ];
  const summarySheet = XLSX.utils.json_to_sheet(summaryRows);
  XLSX.utils.book_append_sheet(wb, summarySheet, 'الملخص');

  const invoiceRows = payload.invoices.map((inv) => ({
    'رقم الفاتورة': inv.invoiceNumber,
    'تاريخ التشغيل': inv.dateKey,
    'وقت البداية': formatDateTimeAr(inv.startedAtMs),
    'وقت النهاية': formatDateTimeAr(inv.endedAtMs),
    'الجهاز': inv.stationName,
    'نوع اللعب': `${inv.billingType === 'match' ? 'ماتش ' : ''}${getPlayModeLabel(inv.mode)}`,
    'العميل': inv.customerName || '—',
    'المدة / الماتشات':
      inv.billingType === 'match' ? `${inv.matchCount || 1} ماتش` : `${inv.durationMinutes} دقيقة`,
    'السعر الأصلي': round2(inv.originalTotal ?? inv.playCost),
    'الخصم': round2(inv.discountAmount ?? 0),
    'سبب الخصم': inv.discountReason || '—',
    'التقريب': round2(inv.roundingDiff),
    'الإجمالي النهائي المدفوع': round2(inv.finalTotal),
    'الموظف': inv.staffName,
    'الحالة': inv.status === 'paid' ? 'مدفوعة' : `ملغاة (${inv.cancelReason})`,
  }));
  const invoicesSheet = XLSX.utils.json_to_sheet(
    invoiceRows.length > 0 ? invoiceRows : [{ ملاحظة: 'لا توجد فواتير في هذه الفترة' }]
  );
  XLSX.utils.book_append_sheet(wb, invoicesSheet, 'الفواتير');

  const discountRows = (payload.discounts || []).map((d) => ({
    'تاريخ التشغيل': d.dateKey,
    'رقم الفاتورة': d.invoiceNumber,
    'معرف الجلسة': d.sessionId,
    'الجهاز': d.stationName,
    'السعر الأصلي': round2(d.originalTotal),
    'نوع وقيمة الخصم': formatDiscountLabel(d.discountType, d.discountValue, payload.currency),
    'مبلغ الخصم الفعلي': round2(d.discountAmount),
    'المبلغ المدفوع': round2(d.finalAmount),
    'السبب': d.reason || '—',
    'مطبق بواسطة': d.appliedByName,
    'الصلاحية': d.appliedByRole === 'manager' ? 'مدير' : 'موظف',
    'الوقت': formatDateTimeAr(d.appliedAtMs),
    'الحالة': d.status === 'active' ? 'ساري' : d.status === 'corrected' ? 'معدل' : 'ملغى',
  }));
  const discountsSheet = XLSX.utils.json_to_sheet(
    discountRows.length > 0 ? discountRows : [{ ملاحظة: 'لا توجد خصومات مسجلة في هذه الفترة' }]
  );
  XLSX.utils.book_append_sheet(wb, discountsSheet, 'الخصومات');

  const expenseRows = payload.expenses.map((exp) => ({
    'تاريخ التشغيل': exp.dateKey,
    'البيان': exp.title,
    'التصنيف': exp.category,
    'المبلغ': round2(exp.amount),
    'الموظف': exp.staffName,
  }));
  const expensesSheet = XLSX.utils.json_to_sheet(
    expenseRows.length > 0 ? expenseRows : [{ ملاحظة: 'لا توجد مصروفات في هذه الفترة' }]
  );
  XLSX.utils.book_append_sheet(wb, expensesSheet, 'المصروفات');

  const shiftRows = payload.shifts.map((sh) => ({
    'الموظف': sh.staffName,
    'تاريخ التشغيل': sh.dateKey,
    'بداية الشيفت': formatDateTimeAr(sh.startedAtMs),
    'نهاية الشيفت': sh.endedAtMs ? formatDateTimeAr(sh.endedAtMs) : 'مفتوح',
    'إجمالي الإيرادات': round2(sh.totalRevenue),
    'المصروفات': round2(sh.totalExpenses),
    'الصافي': round2(sh.netRevenue),
    'عدد الفواتير': sh.invoiceCount,
  }));
  const shiftsSheet = XLSX.utils.json_to_sheet(
    shiftRows.length > 0 ? shiftRows : [{ ملاحظة: 'لا توجد شيفتات في هذه الفترة' }]
  );
  XLSX.utils.book_append_sheet(wb, shiftsSheet, 'الشيفتات');

  const safeDate = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `ElYasmeen_PS_Report_${safeDate}.xlsx`);
}
