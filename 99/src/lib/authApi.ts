import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db } from './firebase';
import type { AuthAccount, UserRole } from '../types/cafe';

const ACCOUNTS_COLLECTION = 'cafe_accounts';
const USERNAME_REGEX = /^[a-z0-9_.-]{3,32}$/;
const PBKDF2_ITERATIONS = 100_000;

interface CafeAccountDoc {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  active: boolean;
  passwordSalt: string;
  passwordHash: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuthStatusResponse {
  needsSetup: boolean;
}

export interface AuthSessionResponse {
  token: string;
  user: AuthAccount;
}

function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

function assertValidUsername(raw: string): string {
  const username = normalizeUsername(raw);
  if (!USERNAME_REGEX.test(username) || (username.startsWith('__') && username.endsWith('__'))) {
    throw new Error(
      'اسم المستخدم يجب أن يكون 3 إلى 32 حرفاً (أحرف إنجليزية وأرقام أو _ . - فقط)'
    );
  }
  return username;
}

function assertValidDisplayName(raw: string): string {
  const clean = raw.trim();
  if (clean.length < 1 || clean.length > 80) {
    throw new Error('الاسم الظاهر يجب أن يكون بين 1 و 80 حرفاً');
  }
  return clean;
}

function assertValidPassword(password: string): void {
  if (typeof password !== 'string' || password.length < 6 || password.length > 128) {
    throw new Error('كلمة المرور يجب أن تكون بين 6 و 128 حرفاً');
  }
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function generateSaltHex(): string {
  const salt = new Uint8Array(16);
  globalThis.crypto.getRandomValues(salt);
  return bytesToHex(salt);
}

async function hashPasswordPBKDF2(password: string, saltHex: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('المتصفح لا يدعم التشفير الآمن لكلمة المرور');
  }
  const encoder = new TextEncoder();
  const keyMaterial = await subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derivedBits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: encoder.encode(saltHex),
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(derivedBits));
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function toPublicAccount(acc: CafeAccountDoc): AuthAccount {
  return {
    id: acc.id,
    username: acc.username,
    displayName: acc.displayName,
    role: acc.role,
    active: acc.active,
  };
}

function mapFirestoreAuthError(err: unknown, fallback: string): Error {
  if (err instanceof Error) {
    const code = (err as { code?: string }).code || '';
    const msg = err.message || '';
    if (code === 'permission-denied' || msg.includes('Missing or insufficient permissions')) {
      return new Error('تعذر إتمام الطلب بسبب صلاحيات قاعدة البيانات.');
    }
    if (
      code === 'unavailable' ||
      msg.includes('client is offline') ||
      msg.includes('Failed to get document because the client is offline')
    ) {
      return new Error('تعذر الاتصال بقاعدة البيانات، تحقق من اتصال الإنترنت ثم حاول مجدداً.');
    }
    return err;
  }
  return new Error(fallback);
}

async function getAccountDocFresh(accountId: string): Promise<CafeAccountDoc | null> {
  const ref = doc(db, ACCOUNTS_COLLECTION, accountId);
  try {
    const snap = await getDocFromServer(ref);
    return snap.exists() ? (snap.data() as CafeAccountDoc) : null;
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'unavailable') {
      const cached = await getDoc(ref);
      return cached.exists() ? (cached.data() as CafeAccountDoc) : null;
    }
    throw err;
  }
}

async function listAllAccountDocsFresh(): Promise<CafeAccountDoc[]> {
  const q = query(collection(db, ACCOUNTS_COLLECTION), limit(100));
  try {
    const snap = await getDocsFromServer(q);
    return snap.docs.map((d) => d.data() as CafeAccountDoc);
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'unavailable') {
      const cached = await getDocs(q);
      return cached.docs.map((d) => d.data() as CafeAccountDoc);
    }
    throw err;
  }
}

async function assertActiveManager(actorId: string): Promise<CafeAccountDoc> {
  const cleanId = normalizeUsername(actorId);
  if (!cleanId) {
    throw new Error('انتهت جلسة الدخول، يرجى تسجيل الدخول مجدداً');
  }
  const actor = await getAccountDocFresh(cleanId);
  if (!actor || !actor.active || actor.role !== 'manager') {
    throw new Error('هذه العملية متاحة لحساب المدير فقط');
  }
  return actor;
}

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  try {
    const accounts = await listAllAccountDocsFresh();
    const hasActiveManager = accounts.some((acc) => acc.role === 'manager' && acc.active);
    return { needsSetup: !hasActiveManager };
  } catch (err) {
    throw mapFirestoreAuthError(err, 'تعذر التحقق من حالة الحسابات');
  }
}

export async function bootstrapManagerAccount(params: {
  username: string;
  displayName: string;
  password: string;
}): Promise<AuthSessionResponse> {
  try {
    const username = assertValidUsername(params.username);
    const displayName = assertValidDisplayName(params.displayName || 'المدير');
    assertValidPassword(params.password);

    const existingAccounts = await listAllAccountDocsFresh();
    if (existingAccounts.some((acc) => acc.role === 'manager' && acc.active)) {
      throw new Error('يوجد حساب مدير بالفعل، يرجى تسجيل الدخول');
    }
    if (existingAccounts.some((acc) => acc.id === username)) {
      throw new Error('اسم المستخدم مستخدم بالفعل');
    }

    const passwordSalt = generateSaltHex();
    const passwordHash = await hashPasswordPBKDF2(params.password, passwordSalt);

    const docData: CafeAccountDoc = {
      id: username,
      username,
      displayName,
      role: 'manager',
      active: true,
      passwordSalt,
      passwordHash,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(doc(db, ACCOUNTS_COLLECTION, username), docData);

    return {
      token: username,
      user: toPublicAccount(docData),
    };
  } catch (err) {
    throw mapFirestoreAuthError(err, 'تعذر إنشاء حساب المدير');
  }
}

export async function loginWithUsernamePassword(params: {
  username: string;
  password: string;
}): Promise<AuthSessionResponse> {
  try {
    const username = normalizeUsername(params.username || '');
    if (!USERNAME_REGEX.test(username) || !params.password) {
      throw new Error('اسم المستخدم أو كلمة المرور غير صحيحة');
    }

    const account = await getAccountDocFresh(username);
    if (!account) {
      throw new Error('اسم المستخدم أو كلمة المرور غير صحيحة');
    }
    if (!account.active) {
      throw new Error('هذا الحساب معطّل حالياً، يرجى التواصل مع المدير');
    }

    const candidateHash = await hashPasswordPBKDF2(params.password, account.passwordSalt);
    if (!constantTimeEqual(candidateHash, account.passwordHash)) {
      throw new Error('اسم المستخدم أو كلمة المرور غير صحيحة');
    }

    return {
      token: account.id,
      user: toPublicAccount(account),
    };
  } catch (err) {
    throw mapFirestoreAuthError(err, 'تعذر تسجيل الدخول');
  }
}

export async function logoutSession(_token: string): Promise<void> {
  return Promise.resolve();
}

export async function changeOwnPassword(
  accountId: string,
  params: { currentPassword: string; newPassword: string }
): Promise<void> {
  try {
    const cleanId = normalizeUsername(accountId);
    if (!params.currentPassword) {
      throw new Error('يرجى إدخال كلمة المرور الحالية');
    }
    assertValidPassword(params.newPassword);

    const account = await getAccountDocFresh(cleanId);
    if (!account || !account.active) {
      throw new Error('الحساب غير موجود أو معطّل');
    }

    const currentHash = await hashPasswordPBKDF2(
      params.currentPassword,
      account.passwordSalt
    );
    if (!constantTimeEqual(currentHash, account.passwordHash)) {
      throw new Error('كلمة المرور الحالية غير صحيحة');
    }

    const nextSalt = generateSaltHex();
    const nextHash = await hashPasswordPBKDF2(params.newPassword, nextSalt);

    await updateDoc(doc(db, ACCOUNTS_COLLECTION, cleanId), {
      passwordSalt: nextSalt,
      passwordHash: nextHash,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    throw mapFirestoreAuthError(err, 'تعذر تغيير كلمة المرور');
  }
}

export async function listUserAccounts(actorId: string): Promise<AuthAccount[]> {
  try {
    await assertActiveManager(actorId);
    const docs = await listAllAccountDocsFresh();
    return docs
      .map(toPublicAccount)
      .sort((a, b) => {
        if (a.role !== b.role) return a.role === 'manager' ? -1 : 1;
        return a.username.localeCompare(b.username);
      });
  } catch (err) {
    throw mapFirestoreAuthError(err, 'تعذر تحميل قائمة الحسابات');
  }
}

export async function createUserAccount(
  actorId: string,
  params: { username: string; displayName: string; password: string; role: UserRole }
): Promise<AuthAccount> {
  try {
    await assertActiveManager(actorId);
    const username = assertValidUsername(params.username);
    const displayName = assertValidDisplayName(params.displayName);
    assertValidPassword(params.password);
    if (params.role !== 'manager' && params.role !== 'staff') {
      throw new Error('صلاحية الحساب غير صالحة');
    }

    const existing = await getAccountDocFresh(username);
    if (existing) {
      throw new Error('اسم المستخدم مستخدم بالفعل');
    }

    const passwordSalt = generateSaltHex();
    const passwordHash = await hashPasswordPBKDF2(params.password, passwordSalt);

    const docData: CafeAccountDoc = {
      id: username,
      username,
      displayName,
      role: params.role,
      active: true,
      passwordSalt,
      passwordHash,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(doc(db, ACCOUNTS_COLLECTION, username), docData);
    return toPublicAccount(docData);
  } catch (err) {
    throw mapFirestoreAuthError(err, 'تعذر إنشاء الحساب');
  }
}

export async function updateUserAccount(
  actorId: string,
  targetId: string,
  params: { displayName?: string; role?: UserRole; active?: boolean; newPassword?: string }
): Promise<AuthAccount> {
  try {
    const actor = await assertActiveManager(actorId);
    const cleanTargetId = normalizeUsername(targetId);
    const target = await getAccountDocFresh(cleanTargetId);
    if (!target) {
      throw new Error('الحساب غير موجود');
    }

    if (actor.id === cleanTargetId && params.active === false) {
      throw new Error('لا يمكنك تعطيل حسابك الحالي');
    }
    if (actor.id === cleanTargetId && params.role === 'staff') {
      throw new Error('لا يمكنك تخفيض صلاحية حسابك الحالي');
    }

    const nextRole = params.role ?? target.role;
    const nextActive = params.active ?? target.active;
    if (target.role === 'manager' && target.active && (nextRole !== 'manager' || !nextActive)) {
      const all = await listAllAccountDocsFresh();
      const otherActiveManagers = all.filter(
        (acc) => acc.id !== cleanTargetId && acc.role === 'manager' && acc.active
      );
      if (otherActiveManagers.length === 0) {
        throw new Error('يجب بقاء حساب مدير نشط واحد على الأقل');
      }
    }

    const updates: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    const nextDoc: CafeAccountDoc = { ...target };

    if (params.displayName !== undefined) {
      const cleanName = assertValidDisplayName(params.displayName);
      updates.displayName = cleanName;
      nextDoc.displayName = cleanName;
    }
    if (params.role !== undefined) {
      if (params.role !== 'manager' && params.role !== 'staff') {
        throw new Error('صلاحية الحساب غير صالحة');
      }
      updates.role = params.role;
      nextDoc.role = params.role;
    }
    if (params.active !== undefined) {
      updates.active = params.active;
      nextDoc.active = params.active;
    }
    if (params.newPassword !== undefined) {
      assertValidPassword(params.newPassword);
      const nextSalt = generateSaltHex();
      const nextHash = await hashPasswordPBKDF2(params.newPassword, nextSalt);
      updates.passwordSalt = nextSalt;
      updates.passwordHash = nextHash;
      nextDoc.passwordSalt = nextSalt;
      nextDoc.passwordHash = nextHash;
    }

    await updateDoc(doc(db, ACCOUNTS_COLLECTION, cleanTargetId), updates);
    return toPublicAccount(nextDoc);
  } catch (err) {
    throw mapFirestoreAuthError(err, 'تعذر تحديث الحساب');
  }
}

export async function deleteUserAccount(actorId: string, targetId: string): Promise<void> {
  try {
    const actor = await assertActiveManager(actorId);
    const cleanTargetId = normalizeUsername(targetId);
    if (actor.id === cleanTargetId) {
      throw new Error('لا يمكنك حذف حسابك الحالي');
    }

    const target = await getAccountDocFresh(cleanTargetId);
    if (!target) {
      throw new Error('الحساب غير موجود');
    }

    if (target.role === 'manager' && target.active) {
      const all = await listAllAccountDocsFresh();
      const otherActiveManagers = all.filter(
        (acc) => acc.id !== cleanTargetId && acc.role === 'manager' && acc.active
      );
      if (otherActiveManagers.length === 0) {
        throw new Error('لا يمكن حذف آخر حساب مدير نشط في النظام');
      }
    }

    await deleteDoc(doc(db, ACCOUNTS_COLLECTION, cleanTargetId));
  } catch (err) {
    throw mapFirestoreAuthError(err, 'تعذر حذف الحساب');
  }
}
