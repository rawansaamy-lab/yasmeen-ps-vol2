import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Download,
  Gamepad2,
  KeyRound,
  Plus,
  Save,
  Shield,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  UserX,
} from 'lucide-react';
import type {
  ActivityLog,
  AuthAccount,
  CafeSettings,
  CatalogItem,
  DiscountRecord,
  Employee,
  Expense,
  Invoice,
  Shift,
  Station,
  UserRole,
} from '../types/cafe';
import { buildBackupPayload, type BackupPayload } from '../lib/cafeService';
import {
  createUserAccount,
  deleteUserAccount,
  listUserAccounts,
  updateUserAccount,
} from '../lib/authApi';
import {
  DEFAULT_DISCOUNT_REASON_THRESHOLD,
  DEFAULT_STAFF_MAX_DISCOUNT_FIXED,
  DEFAULT_STAFF_MAX_DISCOUNT_PERCENT,
} from '../lib/billing';

interface SettingsViewProps {
  settings: CafeSettings;
  stations: Station[];
  employees: Employee[];
  catalogItems: CatalogItem[];
  shifts: Shift[];
  invoices: Invoice[];
  expenses: Expense[];
  discounts: DiscountRecord[];
  activityLogs: ActivityLog[];
  userRole: UserRole;
  authToken: string;
  currentUser: AuthAccount;
  onSaveSettings: (next: CafeSettings) => Promise<void>;
  onAddStation: (name: string) => Promise<void>;
  onRenameStation: (station: Station, newName: string) => Promise<void>;
  onDeleteStation: (station: Station) => Promise<void>;
  onAddEmployee: (name: string, roleLabel: string) => Promise<void>;
  onDeleteEmployee: (id: string) => Promise<void>;
  onRestoreBackup: (payload: BackupPayload) => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  stations,
  employees,
  catalogItems,
  shifts,
  invoices,
  expenses,
  discounts,
  activityLogs,
  userRole,
  authToken,
  currentUser,
  onSaveSettings,
  onAddStation,
  onRenameStation,
  onDeleteStation,
  onAddEmployee,
  onDeleteEmployee,
  onRestoreBackup,
}) => {
  const [formSettings, setFormSettings] = useState<CafeSettings>({
    ...settings,
    singleMatchRate: settings.singleMatchRate ?? 10,
    multiMatchRate: settings.multiMatchRate ?? 20,
    staffMaxDiscountPercent: settings.staffMaxDiscountPercent ?? DEFAULT_STAFF_MAX_DISCOUNT_PERCENT,
    staffMaxDiscountFixed: settings.staffMaxDiscountFixed ?? DEFAULT_STAFF_MAX_DISCOUNT_FIXED,
    discountReasonThreshold: settings.discountReasonThreshold ?? DEFAULT_DISCOUNT_REASON_THRESHOLD,
  });
  const [newStationName, setNewStationName] = useState('');
  const [renameDrafts, setRenameDrafts] = useState<Record<string, string>>({});
  const [newEmpName, setNewEmpName] = useState('');
  const [newEmpRole, setNewEmpRole] = useState('موظف كاشير');

  // Login accounts state
  const [accounts, setAccounts] = useState<AuthAccount[]>([]);
  const [accUsername, setAccUsername] = useState('');
  const [accDisplayName, setAccDisplayName] = useState('');
  const [accPassword, setAccPassword] = useState('');
  const [accRole, setAccRole] = useState<UserRole>('staff');
  const [resetTargetId, setResetTargetId] = useState<string | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isManager = userRole === 'manager';

  const showNotice = (msg: string) => {
    setErrorMessage(null);
    setStatusMessage(msg);
    setTimeout(() => setStatusMessage(null), 4000);
  };

  const showErr = (err: unknown) => {
    setStatusMessage(null);
    setErrorMessage(err instanceof Error ? err.message : 'تعذر تنفيذ العملية');
    setTimeout(() => setErrorMessage(null), 4500);
  };

  const refreshAccounts = useCallback(async () => {
    if (!isManager || !authToken) return;
    try {
      const list = await listUserAccounts(authToken);
      setAccounts(list);
    } catch {
      // ignore initial fetch error
    }
  }, [isManager, authToken]);

  useEffect(() => {
    refreshAccounts();
  }, [refreshAccounts]);

  if (!isManager) {
    return (
      <div className="rounded-2xl bg-[#11131a] border border-zinc-800 p-8 text-center space-y-2 max-w-lg mx-auto">
        <Shield className="w-8 h-8 text-amber-400 mx-auto" />
        <h2 className="text-base font-bold text-white">صلاحية المدير مطلوبة</h2>
        <p className="text-xs text-zinc-400">
          تعديل الأسعار وحدود الخصم وإدارة الأجهزة والحسابات والنسخ الاحتياطي متاح لحساب المدير
          فقط.
        </p>
      </div>
    );
  }

  const handleSaveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onSaveSettings(formSettings);
      showNotice('تم حفظ الإعدادات والأسعار بنجاح');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadBackup = () => {
    const payload = buildBackupPayload({
      settings,
      stations,
      employees,
      catalogItems,
      shifts,
      invoices,
      expenses,
      discounts,
      activityLogs,
    });
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `elyasmeen_ps_backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showNotice('تم تحميل ملف النسخة الاحتياطية');
  };

  const handleFileRestore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as BackupPayload;
      await onRestoreBackup(parsed);
      showNotice('تمت استعادة البيانات من النسخة الاحتياطية بنجاح');
    } catch {
      showNotice('تعذر قراءة ملف النسخة الاحتياطية');
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await createUserAccount(authToken, {
        username: accUsername.trim(),
        displayName: accDisplayName.trim(),
        password: accPassword,
        role: accRole,
      });
      setAccUsername('');
      setAccDisplayName('');
      setAccPassword('');
      setAccRole('staff');
      await refreshAccounts();
      showNotice('تم إنشاء حساب الدخول بنجاح');
    } catch (err) {
      showErr(err);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleAccountRole = async (acc: AuthAccount) => {
    setBusy(true);
    try {
      await updateUserAccount(authToken, acc.id, {
        role: acc.role === 'manager' ? 'staff' : 'manager',
      });
      await refreshAccounts();
      showNotice(`تم تحديث صلاحية ${acc.displayName}`);
    } catch (err) {
      showErr(err);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleAccountActive = async (acc: AuthAccount) => {
    setBusy(true);
    try {
      await updateUserAccount(authToken, acc.id, { active: !acc.active });
      await refreshAccounts();
      showNotice(acc.active ? `تم تعطيل حساب ${acc.displayName}` : `تم تفعيل حساب ${acc.displayName}`);
    } catch (err) {
      showErr(err);
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async (id: string) => {
    if (!resetPasswordVal || resetPasswordVal.length < 6) {
      showErr(new Error('كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل'));
      return;
    }
    setBusy(true);
    try {
      await updateUserAccount(authToken, id, { newPassword: resetPasswordVal });
      setResetTargetId(null);
      setResetPasswordVal('');
      showNotice('تم تحديث كلمة المرور بنجاح');
    } catch (err) {
      showErr(err);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAccount = async (acc: AuthAccount) => {
    setBusy(true);
    try {
      await deleteUserAccount(authToken, acc.id);
      await refreshAccounts();
      showNotice(`تم حذف الحساب ${acc.username}`);
    } catch (err) {
      showErr(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {statusMessage && (
        <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/40 px-4 py-3 text-xs font-bold text-emerald-300">
          {statusMessage}
        </div>
      )}
      {errorMessage && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-500/40 px-4 py-3 text-xs font-bold text-rose-300">
          {errorMessage}
        </div>
      )}

      {/* General & Pricing */}
      <form
        onSubmit={handleSaveGeneral}
        className="rounded-2xl bg-[#11131a] border border-zinc-800/90 p-5 space-y-4"
      >
        <h2 className="text-base font-extrabold text-white">الأسعار وإعدادات العمل</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs text-zinc-400 mb-1.5">اسم المحل</label>
            <input
              type="text"
              required
              maxLength={100}
              value={formSettings.cafeName}
              onChange={(e) => setFormSettings({ ...formSettings, cafeName: e.target.value })}
              className="w-full min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-sm text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-400 mb-1.5">سعر الساعة فردي</label>
            <input
              type="number"
              required
              min="0"
              step="0.5"
              value={formSettings.singleRate}
              onChange={(e) =>
                setFormSettings({ ...formSettings, singleRate: parseFloat(e.target.value) || 0 })
              }
              className="w-full min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-sm font-mono-num text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-400 mb-1.5">سعر الساعة مالتي</label>
            <input
              type="number"
              required
              min="0"
              step="0.5"
              value={formSettings.multiRate}
              onChange={(e) =>
                setFormSettings({ ...formSettings, multiRate: parseFloat(e.target.value) || 0 })
              }
              className="w-full min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-sm font-mono-num text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-400 mb-1.5">سعر الماتش فردي</label>
            <input
              type="number"
              required
              min="0"
              step="0.5"
              value={formSettings.singleMatchRate ?? 10}
              onChange={(e) =>
                setFormSettings({
                  ...formSettings,
                  singleMatchRate: parseFloat(e.target.value) || 0,
                })
              }
              className="w-full min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-sm font-mono-num text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-400 mb-1.5">سعر الماتش مالتي</label>
            <input
              type="number"
              required
              min="0"
              step="0.5"
              value={formSettings.multiMatchRate ?? 20}
              onChange={(e) =>
                setFormSettings({
                  ...formSettings,
                  multiMatchRate: parseFloat(e.target.value) || 0,
                })
              }
              className="w-full min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-sm font-mono-num text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-400 mb-1.5">العملة</label>
            <select
              value={formSettings.currency}
              onChange={(e) => setFormSettings({ ...formSettings, currency: e.target.value })}
              className="w-full min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-sm text-white"
            >
              <option value="EGP">جنيه مصري (EGP)</option>
              <option value="SAR">ريال سعودي (SAR)</option>
              <option value="USD">دولار (USD)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-zinc-400 mb-1.5">ساعة بداية اليوم (0–23)</label>
            <input
              type="number"
              min="0"
              max="23"
              value={formSettings.dayStartHour}
              onChange={(e) =>
                setFormSettings({
                  ...formSettings,
                  dayStartHour: Math.max(0, Math.min(23, parseInt(e.target.value, 10) || 0)),
                })
              }
              className="w-full min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-sm font-mono-num text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-400 mb-1.5">ساعة نهاية اليوم (0–23)</label>
            <input
              type="number"
              min="0"
              max="23"
              value={formSettings.dayEndHour}
              onChange={(e) =>
                setFormSettings({
                  ...formSettings,
                  dayEndHour: Math.max(0, Math.min(23, parseInt(e.target.value, 10) || 0)),
                })
              }
              className="w-full min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-sm font-mono-num text-white"
            />
          </div>
        </div>

        <div className="pt-3 border-t border-zinc-800/80 space-y-3">
          <h3 className="text-xs font-extrabold text-amber-300">
            إعدادات وحدود خصومات العملاء (للمدير فقط)
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs text-zinc-400 mb-1.5">
                أقصى نسبة خصم للموظف (%)
              </label>
              <input
                type="number"
                required
                min="0"
                max="100"
                step="1"
                value={formSettings.staffMaxDiscountPercent ?? DEFAULT_STAFF_MAX_DISCOUNT_PERCENT}
                onChange={(e) =>
                  setFormSettings({
                    ...formSettings,
                    staffMaxDiscountPercent: Math.max(
                      0,
                      Math.min(100, parseFloat(e.target.value) || 0)
                    ),
                  })
                }
                className="w-full min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-sm font-mono-num text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1.5">
                أقصى خصم ثابت للموظف ({formSettings.currency})
              </label>
              <input
                type="number"
                required
                min="0"
                step="0.5"
                value={formSettings.staffMaxDiscountFixed ?? DEFAULT_STAFF_MAX_DISCOUNT_FIXED}
                onChange={(e) =>
                  setFormSettings({
                    ...formSettings,
                    staffMaxDiscountFixed: Math.max(0, parseFloat(e.target.value) || 0),
                  })
                }
                className="w-full min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-sm font-mono-num text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1.5">
                إلزامية ذكر السبب فوق ({formSettings.currency})
              </label>
              <input
                type="number"
                required
                min="0"
                step="0.5"
                value={formSettings.discountReasonThreshold ?? DEFAULT_DISCOUNT_REASON_THRESHOLD}
                onChange={(e) =>
                  setFormSettings({
                    ...formSettings,
                    discountReasonThreshold: Math.max(0, parseFloat(e.target.value) || 0),
                  })
                }
                className="w-full min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-sm font-mono-num text-white"
              />
            </div>
          </div>
        </div>

        <button
          type="submit"
          disabled={busy}
          className="min-h-[44px] px-5 inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
        >
          <Save className="w-4 h-4" />
          <span>حفظ الإعدادات</span>
        </button>
      </form>

      {/* Stations Management */}
      <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Gamepad2 className="w-5 h-5 text-purple-400" />
          <h2 className="text-base font-extrabold text-white">إدارة الأجهزة ({stations.length})</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {stations.map((st) => {
            const draft = renameDrafts[st.id] ?? st.name;
            return (
              <div
                key={st.id}
                className="flex items-center gap-2 p-2.5 rounded-xl bg-zinc-900/70 border border-zinc-800"
              >
                <input
                  type="text"
                  maxLength={60}
                  value={draft}
                  onChange={(e) => setRenameDrafts({ ...renameDrafts, [st.id]: e.target.value })}
                  className="flex-1 min-h-[38px] rounded-lg bg-zinc-950 border border-zinc-800 px-2.5 text-xs text-white"
                />
                {draft !== st.name && draft.trim() && (
                  <button
                    type="button"
                    onClick={async () => {
                      await onRenameStation(st, draft.trim());
                      showNotice(`تم تغيير اسم ${st.name}`);
                    }}
                    className="p-2 rounded-lg bg-emerald-600 text-white text-xs"
                  >
                    <Save className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  disabled={st.status !== 'available'}
                  onClick={async () => {
                    await onDeleteStation(st);
                    showNotice(`تم حذف ${st.name}`);
                  }}
                  title={
                    st.status !== 'available' ? 'أغلق الجلسة قبل الحذف' : 'حذف الجهاز'
                  }
                  className="p-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 disabled:opacity-30 text-rose-400"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>

        <div className="flex gap-2 max-w-md">
          <input
            type="text"
            maxLength={60}
            value={newStationName}
            onChange={(e) => setNewStationName(e.target.value)}
            placeholder="اسم جهاز جديد (مثال: PS7 - VIP)..."
            className="flex-1 min-h-[42px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-xs text-white"
          />
          <button
            type="button"
            onClick={async () => {
              if (!newStationName.trim()) return;
              await onAddStation(newStationName.trim());
              setNewStationName('');
              showNotice('تمت إضافة الجهاز');
            }}
            className="min-h-[42px] px-4 flex items-center gap-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة جهاز</span>
          </button>
        </div>
      </div>

      {/* Shift Employees */}
      <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Users className="w-5 h-5 text-emerald-400" />
          <h2 className="text-base font-extrabold text-white">أسماء موظفي الشيفتات</h2>
        </div>

        <div className="flex gap-2 max-w-xl">
          <input
            type="text"
            value={newEmpName}
            onChange={(e) => setNewEmpName(e.target.value)}
            placeholder="اسم الموظف..."
            className="flex-1 min-h-[42px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-xs text-white"
          />
          <input
            type="text"
            value={newEmpRole}
            onChange={(e) => setNewEmpRole(e.target.value)}
            placeholder="المسمى"
            className="w-28 min-h-[42px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-xs text-white"
          />
          <button
            type="button"
            onClick={async () => {
              if (!newEmpName.trim()) return;
              await onAddEmployee(newEmpName.trim(), newEmpRole.trim());
              setNewEmpName('');
            }}
            className="min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
          >
            إضافة
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {employees.length === 0 ? (
            <div className="text-xs text-zinc-500">لا يوجد موظفون مضافون بعد.</div>
          ) : (
            employees.map((emp) => (
              <div
                key={emp.id}
                className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-zinc-900/70 border border-zinc-800 text-xs"
              >
                <div>
                  <span className="font-bold text-white">{emp.name}</span>
                  <span className="text-zinc-500 mx-1.5">·</span>
                  <span className="text-zinc-400">{emp.roleLabel}</span>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteEmployee(emp.id)}
                  className="p-1.5 text-rose-400 hover:text-rose-300"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Login Accounts (Username & Password) */}
      <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 p-5 space-y-4">
        <div className="flex items-center gap-2">
          <KeyRound className="w-5 h-5 text-emerald-400" />
          <h2 className="text-base font-extrabold text-white">
            حسابات الدخول (اسم المستخدم وكلمة المرور)
          </h2>
        </div>

        <form onSubmit={handleCreateAccount} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <input
            type="text"
            required
            dir="ltr"
            value={accUsername}
            onChange={(e) => setAccUsername(e.target.value)}
            placeholder="اسم المستخدم (إنجليزي)"
            className="min-h-[42px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-xs text-white text-left"
          />
          <input
            type="text"
            required
            maxLength={80}
            value={accDisplayName}
            onChange={(e) => setAccDisplayName(e.target.value)}
            placeholder="الاسم الظاهر..."
            className="min-h-[42px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-xs text-white"
          />
          <input
            type="password"
            required
            minLength={6}
            value={accPassword}
            onChange={(e) => setAccPassword(e.target.value)}
            placeholder="كلمة المرور (6+ أحرف)"
            className="min-h-[42px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-xs text-white"
          />
          <select
            value={accRole}
            onChange={(e) => setAccRole(e.target.value as UserRole)}
            className="min-h-[42px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-xs text-white"
          >
            <option value="staff">موظف (صلاحيات محدودة)</option>
            <option value="manager">مدير (كامل الصلاحيات)</option>
          </select>
          <button
            type="submit"
            disabled={busy}
            className="min-h-[42px] px-4 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold"
          >
            <UserPlus className="w-4 h-4" />
            <span>إضافة حساب</span>
          </button>
        </form>

        <div className="space-y-2">
          {accounts.map((acc) => {
            const isSelf = acc.id === currentUser.id;
            const isResetting = resetTargetId === acc.id;
            return (
              <div
                key={acc.id}
                className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-3 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="font-bold text-white">{acc.displayName}</span>
                    <span dir="ltr" className="text-zinc-400 font-mono-num">
                      @{acc.username}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                        acc.role === 'manager'
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                          : 'bg-zinc-800 text-zinc-300 border border-zinc-700'
                      }`}
                    >
                      {acc.role === 'manager' ? 'مدير' : 'موظف'}
                    </span>
                    {!acc.active && (
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-500/15 text-rose-300 border border-rose-500/30">
                        معطّل
                      </span>
                    )}
                    {isSelf && (
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-sky-500/15 text-sky-300">
                        الحساب الحالي
                      </span>
                    )}
                    {acc.isEnvManaged && (
                      <span className="px-2 py-0.5 rounded-md text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30">
                        إدارة عبر الأسرار
                      </span>
                    )}
                  </div>

                  {!acc.isEnvManaged && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleToggleAccountRole(acc)}
                        className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] font-bold"
                      >
                        {acc.role === 'manager' ? 'تحويل لموظف' : 'ترقية لمدير'}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setResetTargetId(isResetting ? null : acc.id);
                          setResetPasswordVal('');
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <KeyRound className="w-3 h-3" />
                        <span>كلمة المرور</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy || isSelf}
                        onClick={() => handleToggleAccountActive(acc)}
                        title={acc.active ? 'تعطيل الحساب' : 'تفعيل الحساب'}
                        className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-30 text-amber-300"
                      >
                        {acc.active ? (
                          <UserX className="w-3.5 h-3.5" />
                        ) : (
                          <UserCheck className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={busy || isSelf}
                        onClick={() => handleDeleteAccount(acc)}
                        title="حذف الحساب"
                        className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 disabled:opacity-30 text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {isResetting && (
                  <div className="flex gap-2 pt-2 border-t border-zinc-800/80 max-w-md">
                    <input
                      type="password"
                      minLength={6}
                      value={resetPasswordVal}
                      onChange={(e) => setResetPasswordVal(e.target.value)}
                      placeholder="كلمة المرور الجديدة (6+ أحرف)..."
                      className="flex-1 min-h-[38px] rounded-lg bg-zinc-950 border border-zinc-800 px-3 text-xs text-white"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleResetPassword(acc.id)}
                      className="px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
                    >
                      حفظ
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Backup & Restore */}
      <div className="rounded-2xl bg-[#11131a] border border-zinc-800/90 p-5 space-y-3">
        <h2 className="text-base font-extrabold text-white">النسخ الاحتياطي واستعادة البيانات</h2>
        <p className="text-xs text-zinc-400">
          احفظ نسخة احتياطية كاملة بصيغة JSON من جميع الأجهزة والفواتير والشيفتات والمصروفات، أو
          استعد نسخة سابقة.
        </p>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={handleDownloadBackup}
            className="min-h-[44px] px-4 flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
          >
            <Download className="w-4 h-4" />
            <span>تحميل نسخة احتياطية</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleFileRestore}
            className="hidden"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[44px] px-4 flex items-center gap-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 text-xs font-bold"
          >
            <Upload className="w-4 h-4" />
            <span>استعادة من ملف JSON</span>
          </button>
        </div>
      </div>
    </div>
  );
};
