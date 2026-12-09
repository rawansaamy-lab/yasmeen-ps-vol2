import { useEffect, useMemo, useState } from 'react';
import { collection, doc, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import {
  BarChart3,
  Clock3,
  Gamepad2,
  ReceiptText,
  Settings as SettingsIcon,
  Shield,
  User,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from './lib/firebase';
import {
  addEmployee,
  addStation,
  cancelInvoice,
  checkoutStationSession,
  closeActiveShift,
  correctInvoiceDiscount,
  DEFAULT_SETTINGS,
  initializeCafeDefaultsIfEmpty,
  openNewShift,
  pauseStationSession,
  recordExpense,
  removeEmployee,
  removeStation,
  renameStation,
  restoreFromBackup,
  resumeStationSession,
  startStationSession,
  switchStationMode,
  transferStationSession,
  updateCafeSettings,
  updateSessionCustomer,
  updateSessionDiscount,
  updateSessionMatchCount,
} from './lib/cafeService';
import { getBusinessDateKey, calculatePlayCost } from './lib/billing';
import type {
  ActivityLog,
  AppTab,
  BillingType,
  CafeSettings,
  CatalogItem,
  DiscountRecord,
  Employee,
  Expense,
  Invoice,
  PlayMode,
  Shift,
  Station,
  UserRole,
} from './types/cafe';
import { DashboardView } from './components/DashboardView';
import { InvoicesView } from './components/InvoicesView';
import { ShiftsView } from './components/ShiftsView';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import { CheckoutModal, DiscountModal, TransferModal } from './components/SessionModals';
import { InvoiceReceiptModal } from './components/InvoiceReceiptModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';

const OPERATOR_STORAGE_KEY = 'elyasmeen_operator_v1';

interface LocalOperator {
  uid: string;
  role: UserRole;
  displayName: string;
}

function loadLocalOperator(): LocalOperator {
  try {
    const raw = window.localStorage.getItem(OPERATOR_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalOperator>;
      const role: UserRole = parsed.role === 'staff' ? 'staff' : 'manager';
      const displayName = (parsed.displayName || '').trim() || (role === 'manager' ? 'المدير' : 'الموظف');
      return {
        uid: role === 'manager' ? 'local_manager' : 'local_staff',
        role,
        displayName,
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    uid: 'local_manager',
    role: 'manager',
    displayName: 'المدير',
  };
}

const NAV_ITEMS: Array<{ id: AppTab; label: string; shortLabel: string; icon: typeof Gamepad2 }> = [
  { id: 'dashboard', label: 'لوحة التحكم والأجهزة', shortLabel: 'الأجهزة', icon: Gamepad2 },
  { id: 'invoices', label: 'الفواتير وسجل العمليات', shortLabel: 'الفواتير', icon: ReceiptText },
  { id: 'shifts', label: 'الشيفتات والمصروفات', shortLabel: 'الشيفتات', icon: Clock3 },
  { id: 'reports', label: 'التقارير والإحصائيات', shortLabel: 'التقارير', icon: BarChart3 },
  { id: 'settings', label: 'الإعدادات', shortLabel: 'الإعدادات', icon: SettingsIcon },
];

export default function App() {
  const [operator, setOperator] = useState<LocalOperator>(() => loadLocalOperator());
  const [dbReady, setDbReady] = useState(false);

  const [activeTab, setActiveTab] = useState<AppTab>('dashboard');
  const [settings, setSettings] = useState<CafeSettings>({
    ...DEFAULT_SETTINGS,
    updatedBy: 'local_manager',
  });
  const [stations, setStations] = useState<Station[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [catalogItems, setCatalogItems] = useState<CatalogItem[]>([]);
  const [discounts, setDiscounts] = useState<DiscountRecord[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [toastError, setToastError] = useState<string | null>(null);

  const [transferStation, setTransferStation] = useState<Station | null>(null);
  const [discountStation, setDiscountStation] = useState<Station | null>(null);
  const [checkoutStation, setCheckoutStation] = useState<Station | null>(null);
  const [correctingInvoice, setCorrectingInvoice] = useState<Invoice | null>(null);
  const [viewingInvoice, setViewingInvoice] = useState<Invoice | null>(null);

  const saveOperator = (next: LocalOperator) => {
    setOperator(next);
    try {
      window.localStorage.setItem(OPERATOR_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const toggleOperatorRole = () => {
    const nextRole: UserRole = operator.role === 'manager' ? 'staff' : 'manager';
    saveOperator({
      uid: nextRole === 'manager' ? 'local_manager' : 'local_staff',
      role: nextRole,
      displayName: nextRole === 'manager' ? 'المدير' : 'الموظف',
    });
  };

  // 1. Initialize cafe defaults once on startup
  useEffect(() => {
    let active = true;
    initializeCafeDefaultsIfEmpty('local_manager', 'المدير')
      .catch((err) => {
        console.error('Failed to initialize cafe defaults:', err);
      })
      .finally(() => {
        if (active) setDbReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  // 2. Live Firestore listeners (no Google login required)
  useEffect(() => {
    if (!dbReady) return;

    const unsubs: Array<() => void> = [];

    unsubs.push(
      onSnapshot(
        doc(db, 'settings', 'general'),
        (snap) => {
          if (snap.exists()) {
            setSettings(snap.data() as CafeSettings);
          }
        },
        (err) => handleFirestoreError(err, OperationType.GET, 'settings/general')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'stations'), orderBy('order', 'asc'), limit(50)),
        (snap) => {
          setStations(snap.docs.map((d) => d.data() as Station));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'stations')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'invoices'), orderBy('endedAtMs', 'desc'), limit(250)),
        (snap) => {
          setInvoices(snap.docs.map((d) => d.data() as Invoice));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'invoices')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'shifts'), orderBy('startedAtMs', 'desc'), limit(60)),
        (snap) => {
          setShifts(snap.docs.map((d) => d.data() as Shift));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'shifts')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'expenses'), orderBy('createdAt', 'desc'), limit(200)),
        (snap) => {
          setExpenses(snap.docs.map((d) => d.data() as Expense));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'expenses')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'employees'), limit(50)),
        (snap) => {
          setEmployees(snap.docs.map((d) => d.data() as Employee));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'employees')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'catalog_items'), limit(100)),
        (snap) => {
          setCatalogItems(snap.docs.map((d) => d.data() as CatalogItem));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'catalog_items')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'discounts'), orderBy('appliedAtMs', 'desc'), limit(250)),
        (snap) => {
          setDiscounts(snap.docs.map((d) => d.data() as DiscountRecord));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'discounts')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'activity_logs'), orderBy('createdAt', 'desc'), limit(150)),
        (snap) => {
          setActivityLogs(snap.docs.map((d) => d.data() as ActivityLog));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'activity_logs')
      )
    );

    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, [dbReady]);

  // 3. Live ticker every 1s when any station is running, or every 30s otherwise
  const hasRunningStation = useMemo(
    () => stations.some((s) => s.status === 'running'),
    [stations]
  );

  useEffect(() => {
    const intervalMs = hasRunningStation ? 1000 : 30000;
    const timer = window.setInterval(() => setNowMs(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [hasRunningStation]);

  const activeShift = useMemo(
    () => shifts.find((s) => s.status === 'open') || null,
    [shifts]
  );

  const showError = (err: unknown) => {
    const msg = err instanceof Error ? err.message : 'حدث خطأ غير متوقع';
    setToastError(msg.startsWith('{') ? 'تعذر تنفيذ العملية (تحقق من الاتصال والبيانات).' : msg);
    window.setTimeout(() => setToastError(null), 4500);
  };

  const runAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const operatorName = activeShift?.staffName || operator.displayName;
  const currentTabTitle = NAV_ITEMS.find((n) => n.id === activeTab)?.label || '';

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 lg:right-0 bg-[#0d0f15] border-l border-zinc-800/90 z-30">
        <div className="p-5 border-b border-zinc-800/80">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
              <Gamepad2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-extrabold text-white truncate">
                {settings.cafeName}
              </div>
              <div className="text-[11px] text-zinc-400 truncate">El Yasmeen PS</div>
            </div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full min-h-[46px] flex items-center gap-3 px-3.5 rounded-xl text-sm font-bold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900/70'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-zinc-800/80 space-y-2.5">
          <div className="text-xs space-y-0.5">
            <div className="font-bold text-white truncate">{operatorName}</div>
            <div className="text-zinc-400">
              {operator.role === 'manager' ? 'الوضع الحالي: مدير' : 'الوضع الحالي: موظف'}
            </div>
          </div>
          <button
            type="button"
            onClick={toggleOperatorRole}
            className={`w-full min-h-[40px] flex items-center justify-center gap-2 rounded-xl border text-xs font-bold transition-colors ${
              operator.role === 'manager'
                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/25'
                : 'bg-amber-500/15 border-amber-500/30 text-amber-300 hover:bg-amber-500/25'
            }`}
          >
            {operator.role === 'manager' ? (
              <>
                <Shield className="w-3.5 h-3.5" />
                <span>تبديل إلى وضع الموظف</span>
              </>
            ) : (
              <>
                <User className="w-3.5 h-3.5" />
                <span>تبديل إلى وضع المدير</span>
              </>
            )}
          </button>
        </div>
      </aside>

      {/* Main Viewport */}
      <div className="flex-1 lg:mr-64 flex flex-col min-w-0 pb-20 lg:pb-8">
        {/* Top Bar (3-zone clean contract) */}
        <header className="no-print sticky top-0 z-20 h-14 sm:h-16 bg-[#09090b]/90 backdrop-blur-md border-b border-zinc-800/90 px-4 sm:px-6 flex items-center justify-between gap-4">
          <h1 className="text-sm sm:text-base font-extrabold text-white truncate whitespace-nowrap">
            {currentTabTitle}
          </h1>

          <div className="hidden md:flex items-center gap-2 text-xs text-zinc-400 whitespace-nowrap">
            <span>التاريخ: {getBusinessDateKey(nowMs, settings.dayStartHour)}</span>
            {activeShift && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-400 font-semibold">
                  شيفت: {activeShift.staffName}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={toggleOperatorRole}
              className={`lg:hidden min-h-[38px] px-3 flex items-center gap-1.5 rounded-xl border text-xs font-bold ${
                operator.role === 'manager'
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                  : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
              }`}
            >
              {operator.role === 'manager' ? (
                <>
                  <Shield className="w-3.5 h-3.5" />
                  <span>مدير</span>
                </>
              ) : (
                <>
                  <User className="w-3.5 h-3.5" />
                  <span>موظف</span>
                </>
              )}
            </button>
          </div>
        </header>

        {/* Error Toast */}
        {toastError && (
          <div className="no-print mx-4 sm:mx-6 mt-4 rounded-xl bg-rose-500/15 border border-rose-500/40 px-4 py-3 text-xs font-bold text-rose-300">
            {toastError}
          </div>
        )}

        {/* Page Content */}
        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          {activeTab === 'dashboard' && (
            <DashboardView
              stations={stations}
              invoices={invoices}
              expenses={expenses}
              activeShift={activeShift}
              settings={settings}
              nowMs={nowMs}
              busy={busy}
              onStartStation={(station, mode, billingType: BillingType, customerName) =>
                runAction(() => {
                  const rate =
                    billingType === 'match'
                      ? mode === 'single'
                        ? settings.singleMatchRate ?? 10
                        : settings.multiMatchRate ?? 20
                      : mode === 'single'
                      ? settings.singleRate
                      : settings.multiRate;
                  return startStationSession({
                    station,
                    mode,
                    billingType,
                    customerName,
                    hourlyRate: rate,
                    staffName: operatorName,
                    shiftId: activeShift?.id || '',
                    actorUid: operator.uid,
                    dayStartHour: settings.dayStartHour,
                  });
                })
              }
              onPauseStation={(station) =>
                runAction(() =>
                  pauseStationSession(
                    station,
                    operatorName,
                    operator.uid,
                    settings.dayStartHour
                  )
                )
              }
              onResumeStation={(station) =>
                runAction(() =>
                  resumeStationSession(
                    station,
                    operatorName,
                    operator.uid,
                    settings.dayStartHour
                  )
                )
              }
              onSwitchMode={(station, newMode: PlayMode) =>
                runAction(() => {
                  const isMatch = station.activeSession?.billingType === 'match';
                  const newRate = isMatch
                    ? newMode === 'single'
                      ? settings.singleMatchRate ?? 10
                      : settings.multiMatchRate ?? 20
                    : newMode === 'single'
                    ? settings.singleRate
                    : settings.multiRate;
                  return switchStationMode({
                    station,
                    newMode,
                    newRate,
                    actorName: operatorName,
                    actorUid: operator.uid,
                    dayStartHour: settings.dayStartHour,
                  });
                })
              }
              onUpdateMatchCount={(station, matchCount) =>
                runAction(() => updateSessionMatchCount(station, matchCount))
              }
              onUpdateCustomer={(station, customerName) =>
                runAction(() => updateSessionCustomer(station, customerName))
              }
              onOpenDiscount={(station) => setDiscountStation(station)}
              onOpenTransfer={(station) => setTransferStation(station)}
              onOpenCheckout={(station) => setCheckoutStation(station)}
              onGoToShifts={() => setActiveTab('shifts')}
            />
          )}

          {activeTab === 'invoices' && (
            <InvoicesView
              invoices={invoices}
              activityLogs={activityLogs}
              currency={settings.currency}
              userRole={operator.role}
              onViewInvoice={(inv) => setViewingInvoice(inv)}
              onCorrectDiscount={(inv) => setCorrectingInvoice(inv)}
              onCancelInvoice={(inv, reason) =>
                cancelInvoice({
                  invoice: inv,
                  reason,
                  actorName: operatorName,
                  actorUid: operator.uid,
                  dayStartHour: settings.dayStartHour,
                  activeDiscounts: discounts,
                })
              }
            />
          )}

          {activeTab === 'shifts' && (
            <ShiftsView
              shifts={shifts}
              activeShift={activeShift}
              stations={stations}
              invoices={invoices}
              expenses={expenses}
              employees={employees}
              defaultOperatorName={operator.displayName}
              currency={settings.currency}
              cafeName={settings.cafeName}
              onOpenShift={async (staffName) => {
                await openNewShift({
                  staffName,
                  actorUid: operator.uid,
                  dayStartHour: settings.dayStartHour,
                });
              }}
              onAddExpense={async (title, category, amount) => {
                if (!activeShift) return;
                await recordExpense({
                  shift: activeShift,
                  title,
                  category,
                  amount,
                  staffName: activeShift.staffName,
                  actorUid: operator.uid,
                  dayStartHour: settings.dayStartHour,
                });
              }}
              onCloseShift={(shift, totalRevenue, totalExpenses, invoiceCount, notes) =>
                closeActiveShift({
                  shift,
                  totalRevenue,
                  totalExpenses,
                  invoiceCount,
                  notes,
                  actorName: operatorName,
                  actorUid: operator.uid,
                  dayStartHour: settings.dayStartHour,
                })
              }
            />
          )}

          {activeTab === 'reports' && (
            <ReportsView
              invoices={invoices}
              expenses={expenses}
              shifts={shifts}
              discounts={discounts}
              settings={settings}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              settings={settings}
              stations={stations}
              employees={employees}
              catalogItems={catalogItems}
              shifts={shifts}
              invoices={invoices}
              expenses={expenses}
              discounts={discounts}
              activityLogs={activityLogs}
              userRole={operator.role}
              onSaveSettings={(next) =>
                updateCafeSettings(next, operator.uid, operatorName)
              }
              onAddStation={(name) =>
                addStation(
                  name,
                  stations.length + 1,
                  operator.uid,
                  operatorName,
                  settings.dayStartHour
                )
              }
              onRenameStation={(st, newName) => renameStation(st, newName)}
              onDeleteStation={(st) =>
                removeStation(
                  st,
                  operator.uid,
                  operatorName,
                  settings.dayStartHour
                )
              }
              onAddEmployee={(name, roleLabel) => addEmployee(name, roleLabel)}
              onDeleteEmployee={(id) => removeEmployee(id)}
              onRestoreBackup={(payload) =>
                restoreFromBackup(payload, operator.uid, operatorName)
              }
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar (<= 15% viewport height) */}
      <nav className="no-print lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#0d0f15]/95 backdrop-blur-md border-t border-zinc-800/90 pb-safe">
        <div className="grid grid-cols-5 h-16 items-center">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center gap-1 h-full min-h-[44px] ${
                  active ? 'text-emerald-400' : 'text-zinc-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-bold whitespace-nowrap">{item.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modals */}
      {transferStation && (
        <TransferModal
          fromStation={transferStation}
          allStations={stations}
          onTransfer={async (toStation) => {
            await transferStationSession({
              fromStation: transferStation,
              toStation,
              actorName: operatorName,
              actorUid: operator.uid,
              dayStartHour: settings.dayStartHour,
            });
          }}
          onClose={() => setTransferStation(null)}
        />
      )}

      {discountStation && discountStation.activeSession && (
        <DiscountModal
          title={`تطبيق خصم · ${discountStation.name}`}
          subtitle="يحسب الخصم على السعر الفعلي للجلسة"
          originalTotal={calculatePlayCost(discountStation.activeSession, nowMs)}
          initialDiscount={discountStation.activeSession.discount}
          settings={settings}
          userRole={operator.role}
          actorName={operatorName}
          actorUid={operator.uid}
          onApply={async (discount) => {
            await updateSessionDiscount({
              station: discountStation,
              discount,
              actorName: operatorName,
              actorUid: operator.uid,
              dayStartHour: settings.dayStartHour,
              currency: settings.currency,
            });
          }}
          onClose={() => setDiscountStation(null)}
        />
      )}

      {checkoutStation && checkoutStation.activeSession && (
        <CheckoutModal
          station={checkoutStation}
          settings={settings}
          userRole={operator.role}
          actorName={operatorName}
          actorUid={operator.uid}
          onConfirm={async ({ discount, manualFinalTotal, customerName, checkoutAtMs }) => {
            const invoice = await checkoutStationSession({
              station: checkoutStation,
              extras: [],
              discount,
              manualFinalTotal,
              customerName,
              settings,
              activeShift,
              actorName: operatorName,
              actorUid: operator.uid,
              actorRole: operator.role,
              checkoutAtMs,
            });
            setCheckoutStation(null);
            setViewingInvoice(invoice);
          }}
          onClose={() => setCheckoutStation(null)}
        />
      )}

      {correctingInvoice && operator.role === 'manager' && (
        <DiscountModal
          title={`تصحيح خصم · ${correctingInvoice.invoiceNumber}`}
          subtitle="تعديل خصم فاتورة مدفوعة (للمدير فقط)"
          originalTotal={correctingInvoice.originalTotal ?? correctingInvoice.playCost}
          initialDiscount={
            correctingInvoice.discountType &&
            correctingInvoice.discountType !== 'none' &&
            (correctingInvoice.discountValue ?? 0) > 0
              ? {
                  type: correctingInvoice.discountType,
                  value: correctingInvoice.discountValue || 0,
                  reason: correctingInvoice.discountReason || '',
                  appliedByName: correctingInvoice.discountAppliedBy || operatorName,
                  appliedByUid: correctingInvoice.discountAppliedByUid || operator.uid,
                  appliedAtMs: correctingInvoice.endedAtMs,
                }
              : null
          }
          settings={settings}
          userRole={operator.role}
          actorName={operatorName}
          actorUid={operator.uid}
          isCorrection
          onApply={async (newDiscount, correctionReason) => {
            await correctInvoiceDiscount({
              invoice: correctingInvoice,
              existingDiscounts: discounts,
              newDiscount,
              correctionReason,
              managerName: operatorName,
              managerUid: operator.uid,
              dayStartHour: settings.dayStartHour,
              currency: settings.currency,
            });
          }}
          onClose={() => setCorrectingInvoice(null)}
        />
      )}

      {viewingInvoice && (
        <InvoiceReceiptModal
          invoice={viewingInvoice}
          cafeName={settings.cafeName}
          currency={settings.currency}
          onClose={() => setViewingInvoice(null)}
        />
      )}

      <OfflineIndicator />
    </div>
  );
}
