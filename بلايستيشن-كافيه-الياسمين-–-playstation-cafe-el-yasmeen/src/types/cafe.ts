export type PlayMode = 'single' | 'multi';
export type BillingType = 'hourly' | 'match';
export type StationStatus = 'available' | 'running' | 'paused';
export type UserRole = 'manager' | 'staff';
export type DiscountType = 'percentage' | 'fixed';

export interface SessionDiscount {
  type: DiscountType;
  value: number;
  reason: string;
  appliedByName: string;
  appliedByUid: string;
  appliedAtMs: number;
}

export interface InvoiceLineItem {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number;
}

export interface ActiveSession {
  sessionId: string;
  mode: PlayMode;
  billingType?: BillingType;
  matchCount?: number;
  discount?: SessionDiscount | null;
  customerName: string;
  startedAtMs: number;
  lastResumedAtMs: number | null;
  accumulatedMs: number;
  priorMs: number;
  accruedPlayCost: number;
  hourlyRate: number;
  extras: InvoiceLineItem[];
  staffName: string;
  shiftId: string;
}

export interface Station {
  id: string;
  name: string;
  order: number;
  status: StationStatus;
  activeSession: ActiveSession | null;
  updatedAt?: unknown;
}

export interface CafeSettings {
  cafeName: string;
  singleRate: number;
  multiRate: number;
  singleMatchRate?: number;
  multiMatchRate?: number;
  staffMaxDiscountPercent?: number;
  staffMaxDiscountFixed?: number;
  discountReasonThreshold?: number;
  currency: string;
  dayStartHour: number;
  dayEndHour: number;
  nextInvoiceSeq: number;
  updatedBy: string;
  updatedAt?: unknown;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StaffInvite {
  email: string;
  name: string;
  role: UserRole;
  active: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Employee {
  id: string;
  name: string;
  roleLabel: string;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  dateKey: string;
  stationId: string;
  stationName: string;
  mode: PlayMode;
  billingType?: BillingType;
  matchCount?: number;
  originalTotal?: number;
  discountType?: 'none' | DiscountType;
  discountValue?: number;
  discountAmount?: number;
  discountReason?: string;
  discountAppliedBy?: string;
  discountAppliedByUid?: string;
  customerName: string;
  startedAtMs: number;
  endedAtMs: number;
  durationMinutes: number;
  hourlyRate: number;
  playCost: number;
  extras: InvoiceLineItem[];
  extrasTotal: number;
  calculatedTotal: number;
  roundingDiff: number;
  finalTotal: number;
  shiftId: string;
  staffName: string;
  status: 'paid' | 'cancelled';
  cancelReason: string;
  cancelledBy: string;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DiscountRecord {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  sessionId: string;
  stationId: string;
  stationName: string;
  mode: PlayMode;
  dateKey: string;
  shiftId: string;
  staffName: string;
  originalTotal: number;
  discountType: DiscountType;
  discountValue: number;
  discountAmount: number;
  finalAmount: number;
  reason: string;
  appliedByName: string;
  appliedByUid: string;
  appliedByRole: UserRole;
  appliedAtMs: number;
  status: 'active' | 'corrected' | 'cancelled';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Shift {
  id: string;
  staffName: string;
  openedByUid: string;
  status: 'open' | 'closed';
  startedAtMs: number;
  endedAtMs: number | null;
  dateKey: string;
  totalRevenue: number;
  totalExpenses: number;
  netRevenue: number;
  invoiceCount: number;
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Expense {
  id: string;
  shiftId: string;
  dateKey: string;
  title: string;
  category: string;
  amount: number;
  staffName: string;
  createdByUid: string;
  createdAt?: unknown;
}

export interface CatalogItem {
  id: string;
  name: string;
  category: string;
  price: number;
  active: boolean;
  createdAt?: unknown;
}

export interface ActivityLog {
  id: string;
  action: string;
  details: string;
  actorName: string;
  actorUid: string;
  dateKey: string;
  createdAt?: unknown;
}

export interface AuthAccount {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  active: boolean;
  isEnvManaged?: boolean;
}

export type AppTab = 'dashboard' | 'invoices' | 'shifts' | 'reports' | 'settings';

