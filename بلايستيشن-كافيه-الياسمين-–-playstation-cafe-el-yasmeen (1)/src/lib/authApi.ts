import type { AuthAccount, UserRole } from '../types/cafe';

export interface AuthStatusResponse {
  needsSetup: boolean;
  envConfigured: boolean;
}

export interface AuthSessionResponse {
  token: string;
  user: AuthAccount;
}

async function parseJson<T>(res: Response): Promise<T> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const isHtmlRedirect =
    contentType.includes('text/html') ||
    res.url.includes('__cookie_check') ||
    res.url.includes('accounts.google.com');

  if (isHtmlRedirect) {
    throw new Error('انتهت جلسة المتصفح مع الخادم. يرجى تحديث الصفحة ثم إعادة المحاولة.');
  }

  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    if (!res.ok) {
      throw new Error(`تعذر إتمام الطلب (${res.status})`);
    }
    throw new Error('استجابة غير صالحة من الخادم، يرجى تحديث الصفحة.');
  }

  if (!res.ok) {
    const msg =
      typeof data.error === 'string' && data.error.trim()
        ? data.error
        : `تعذر إتمام الطلب (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

function authHeaders(token: string): HeadersInit {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  const res = await fetch('/api/auth/status', {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  return parseJson<AuthStatusResponse>(res);
}

export async function bootstrapManagerAccount(params: {
  username: string;
  displayName: string;
  password: string;
}): Promise<AuthSessionResponse> {
  const res = await fetch('/api/auth/bootstrap', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJson<AuthSessionResponse>(res);
}

export async function loginWithUsernamePassword(params: {
  username: string;
  password: string;
}): Promise<AuthSessionResponse> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJson<AuthSessionResponse>(res);
}

export async function logoutSession(token: string): Promise<void> {
  await fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'same-origin',
    headers: authHeaders(token),
  }).catch(() => {});
}

export async function changeOwnPassword(
  token: string,
  params: { currentPassword: string; newPassword: string }
): Promise<void> {
  const res = await fetch('/api/auth/change-password', {
    method: 'POST',
    credentials: 'same-origin',
    headers: authHeaders(token),
    body: JSON.stringify(params),
  });
  await parseJson<{ ok: boolean }>(res);
}

export async function listUserAccounts(token: string): Promise<AuthAccount[]> {
  const res = await fetch('/api/users', {
    credentials: 'same-origin',
    headers: authHeaders(token),
  });
  const data = await parseJson<{ users: AuthAccount[] }>(res);
  return data.users;
}

export async function createUserAccount(
  token: string,
  params: { username: string; displayName: string; password: string; role: UserRole }
): Promise<AuthAccount> {
  const res = await fetch('/api/users', {
    method: 'POST',
    credentials: 'same-origin',
    headers: authHeaders(token),
    body: JSON.stringify(params),
  });
  const data = await parseJson<{ user: AuthAccount }>(res);
  return data.user;
}

export async function updateUserAccount(
  token: string,
  id: string,
  params: { displayName?: string; role?: UserRole; active?: boolean; newPassword?: string }
): Promise<AuthAccount> {
  const res = await fetch(`/api/users/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    credentials: 'same-origin',
    headers: authHeaders(token),
    body: JSON.stringify(params),
  });
  const data = await parseJson<{ user: AuthAccount }>(res);
  return data.user;
}

export async function deleteUserAccount(token: string, id: string): Promise<void> {
  const res = await fetch(`/api/users/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
    headers: authHeaders(token),
  });
  await parseJson<{ ok: boolean }>(res);
}
