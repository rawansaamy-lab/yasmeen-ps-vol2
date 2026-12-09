import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';

type UserRole = 'manager' | 'staff';

interface StoredAccount {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  active: boolean;
  passwordHash: string;
  createdAt: number;
  updatedAt: number;
}

interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  active: boolean;
  isEnvManaged?: boolean;
}

interface TokenPayload {
  sub: string;
  username: string;
  displayName: string;
  role: UserRole;
  iat: number;
  exp: number;
  jti: string;
}

interface AuthenticatedRequest extends Request {
  authUser?: AuthUser;
  tokenJti?: string;
  tokenExp?: number;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolvePort(): number {
  const portArgIdx = process.argv.indexOf('--port');
  if (portArgIdx !== -1 && process.argv[portArgIdx + 1]) {
    const parsed = Number(process.argv[portArgIdx + 1]);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  if (process.env.NODE_ENV === 'production') {
    return Number(process.env.PORT) || 3000;
  }
  return 3000;
}

const PORT = resolvePort();
const DATA_DIR = path.resolve(__dirname, '.data');
const AUTH_STORE_PATH = path.join(DATA_DIR, 'auth-users.json');

const SESSION_TTL_MS = 16 * 60 * 60 * 1000; // 16 hours
const SESSION_SECRET =
  (process.env.AUTH_SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');

const ENV_ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const ENV_ADMIN_USERNAME = normalizeUsername(process.env.ADMIN_USERNAME || 'admin') || 'admin';

const USERNAME_REGEX = /^[a-zA-Z0-9_.\-]{3,32}$/;

const revokedTokens = new Map<string, number>(); // jti -> expMs
const failedLoginAttempts = new Map<string, { count: number; resetAt: number }>();

function normalizeUsername(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase();
}

function isValidUsername(username: string): boolean {
  return USERNAME_REGEX.test(username);
}

function isValidPassword(password: unknown): password is string {
  return typeof password === 'string' && password.length >= 6 && password.length <= 128;
}

function cleanDisplayName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, 80);
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, hashHex] = parts;
  if (!salt || !hashHex) return false;
  try {
    const expected = Buffer.from(hashHex, 'hex');
    const actual = crypto.scryptSync(password, salt, 64);
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

function verifyEnvPassword(input: string, envSecret: string): boolean {
  const a = crypto.createHash('sha256').update(input, 'utf8').digest();
  const b = crypto.createHash('sha256').update(envSecret, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

function loadAccounts(): StoredAccount[] {
  try {
    if (!fs.existsSync(AUTH_STORE_PATH)) return [];
    const raw = fs.readFileSync(AUTH_STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is StoredAccount =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as StoredAccount).id === 'string' &&
        typeof (item as StoredAccount).username === 'string' &&
        typeof (item as StoredAccount).passwordHash === 'string'
    );
  } catch {
    return [];
  }
}

function saveAccounts(accounts: StoredAccount[]): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
  const tmpPath = `${AUTH_STORE_PATH}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(accounts, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, AUTH_STORE_PATH);
}

let accounts: StoredAccount[] = loadAccounts();

function hasActiveManagerAccount(): boolean {
  return accounts.some((a) => a.active && a.role === 'manager');
}

function isEnvAdminConfigured(): boolean {
  return ENV_ADMIN_PASSWORD.length > 0;
}

function needsFirstRunSetup(): boolean {
  return !isEnvAdminConfigured() && !hasActiveManagerAccount();
}

function toPublicUser(acc: StoredAccount): AuthUser {
  return {
    id: acc.id,
    username: acc.username,
    displayName: acc.displayName,
    role: acc.role,
    active: acc.active,
  };
}

function signToken(user: AuthUser): string {
  const now = Date.now();
  const payload: TokenPayload = {
    sub: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    iat: now,
    exp: now + SESSION_TTL_MS,
    jti: crypto.randomBytes(16).toString('hex'),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sigB64}`;
}

function verifyToken(token: string): { payload: TokenPayload; user: AuthUser } | null {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const payloadB64 = token.slice(0, dotIdx);
  const sigB64 = token.slice(dotIdx + 1);
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');

  const sigBuf = Buffer.from(sigB64, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  let payload: TokenPayload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as TokenPayload;
  } catch {
    return null;
  }

  const now = Date.now();
  if (!payload || typeof payload.exp !== 'number' || payload.exp <= now) {
    return null;
  }
  if (revokedTokens.has(payload.jti)) {
    return null;
  }

  if (payload.sub === 'env_admin') {
    if (!isEnvAdminConfigured()) return null;
    return {
      payload,
      user: {
        id: 'env_admin',
        username: ENV_ADMIN_USERNAME,
        displayName: 'المدير الرئيسي',
        role: 'manager',
        active: true,
        isEnvManaged: true,
      },
    };
  }

  const found = accounts.find((a) => a.id === payload.sub);
  if (!found || !found.active) {
    return null;
  }
  return { payload, user: toPublicUser(found) };
}

function pruneTransientMaps(): void {
  const now = Date.now();
  for (const [jti, exp] of revokedTokens.entries()) {
    if (exp <= now) revokedTokens.delete(jti);
  }
  for (const [ip, entry] of failedLoginAttempts.entries()) {
    if (entry.resetAt <= now) failedLoginAttempts.delete(ip);
  }
}

function checkRateLimit(ip: string): boolean {
  pruneTransientMaps();
  const entry = failedLoginAttempts.get(ip);
  if (!entry) return true;
  if (entry.resetAt <= Date.now()) {
    failedLoginAttempts.delete(ip);
    return true;
  }
  return entry.count < 15;
}

function recordFailedAttempt(ip: string): void {
  const now = Date.now();
  const entry = failedLoginAttempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    failedLoginAttempts.set(ip, { count: 1, resetAt: now + 15 * 60 * 1000 });
  } else {
    entry.count += 1;
  }
}

function clearFailedAttempts(ip: string): void {
  failedLoginAttempts.delete(ip);
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'يرجى تسجيل الدخول أولاً' });
    return;
  }
  const token = header.slice(7).trim();
  const verified = verifyToken(token);
  if (!verified) {
    res.status(401).json({ error: 'انتهت الجلسة، يرجى تسجيل الدخول مرة أخرى' });
    return;
  }
  req.authUser = verified.user;
  req.tokenJti = verified.payload.jti;
  req.tokenExp = verified.payload.exp;
  next();
}

function requireManager(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.authUser || req.authUser.role !== 'manager') {
    res.status(403).json({ error: 'هذه العملية متاحة لحساب المدير فقط' });
    return;
  }
  next();
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '64kb' }));

  // --- Auth Status & Bootstrap ---
  app.get('/api/auth/status', (_req: Request, res: Response) => {
    res.json({
      needsSetup: needsFirstRunSetup(),
      envConfigured: isEnvAdminConfigured(),
    });
  });

  app.post('/api/auth/bootstrap', (req: Request, res: Response) => {
    if (!needsFirstRunSetup()) {
      res.status(403).json({ error: 'تم إعداد حساب المدير مسبقاً' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const username = normalizeUsername(body.username);
    const displayName = cleanDisplayName(body.displayName) || 'المدير';
    const password = body.password;

    if (!isValidUsername(username)) {
      res.status(400).json({
        error: 'اسم المستخدم يجب أن يكون 3 إلى 32 حرفاً باللغة الإنجليزية أو الأرقام أو (_ . -)',
      });
      return;
    }
    if (!isValidPassword(password)) {
      res.status(400).json({ error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل' });
      return;
    }

    const now = Date.now();
    const manager: StoredAccount = {
      id: `usr_${crypto.randomBytes(8).toString('hex')}`,
      username,
      displayName,
      role: 'manager',
      active: true,
      passwordHash: hashPassword(password),
      createdAt: now,
      updatedAt: now,
    };

    accounts = [...accounts, manager];
    saveAccounts(accounts);

    const publicUser = toPublicUser(manager);
    const token = signToken(publicUser);
    res.status(201).json({ token, user: publicUser });
  });

  // --- Login / Logout / Me ---
  app.post('/api/auth/login', (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(clientIp)) {
      res.status(429).json({
        error: 'محاولات دخول متكررة، يرجى الانتظار بضع دقائق ثم المحاولة مرة أخرى',
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const username = normalizeUsername(body.username);
    const password = body.password;

    if (!username || typeof password !== 'string' || !password) {
      res.status(400).json({ error: 'يرجى إدخال اسم المستخدم وكلمة المرور' });
      return;
    }

    // Environment-configured admin overrides fallback hash for that username
    if (isEnvAdminConfigured() && username === ENV_ADMIN_USERNAME) {
      if (!verifyEnvPassword(password, ENV_ADMIN_PASSWORD)) {
        recordFailedAttempt(clientIp);
        res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
        return;
      }
      clearFailedAttempts(clientIp);
      const envUser: AuthUser = {
        id: 'env_admin',
        username: ENV_ADMIN_USERNAME,
        displayName: 'المدير الرئيسي',
        role: 'manager',
        active: true,
        isEnvManaged: true,
      };
      res.json({ token: signToken(envUser), user: envUser });
      return;
    }

    const found = accounts.find((a) => a.username === username);
    if (!found || !verifyPassword(password, found.passwordHash)) {
      recordFailedAttempt(clientIp);
      res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
      return;
    }

    if (!found.active) {
      res.status(403).json({ error: 'تم تعطيل هذا الحساب. تواصل مع المدير' });
      return;
    }

    clearFailedAttempts(clientIp);
    const publicUser = toPublicUser(found);
    res.json({ token: signToken(publicUser), user: publicUser });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    if (req.tokenJti && req.tokenExp) {
      revokedTokens.set(req.tokenJti, req.tokenExp);
    }
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ user: req.authUser });
  });

  app.post('/api/auth/change-password', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    if (user.id === 'env_admin') {
      res.status(400).json({
        error: 'كلمة مرور المدير الرئيسي محددة من إعدادات البيئة (ADMIN_PASSWORD)',
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const currentPassword = body.currentPassword;
    const newPassword = body.newPassword;

    if (typeof currentPassword !== 'string' || !currentPassword) {
      res.status(400).json({ error: 'يرجى إدخال كلمة المرور الحالية' });
      return;
    }
    if (!isValidPassword(newPassword)) {
      res.status(400).json({ error: 'كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل' });
      return;
    }

    const idx = accounts.findIndex((a) => a.id === user.id);
    if (idx === -1) {
      res.status(404).json({ error: 'الحساب غير موجود' });
      return;
    }
    if (!verifyPassword(currentPassword, accounts[idx].passwordHash)) {
      res.status(401).json({ error: 'كلمة المرور الحالية غير صحيحة' });
      return;
    }

    accounts[idx] = {
      ...accounts[idx],
      passwordHash: hashPassword(newPassword),
      updatedAt: Date.now(),
    };
    saveAccounts(accounts);
    res.json({ ok: true });
  });

  // --- Manager Account Administration ---
  app.get('/api/users', requireAuth, requireManager, (_req: AuthenticatedRequest, res: Response) => {
    const list: AuthUser[] = accounts.map(toPublicUser);
    if (isEnvAdminConfigured()) {
      list.unshift({
        id: 'env_admin',
        username: ENV_ADMIN_USERNAME,
        displayName: 'المدير الرئيسي',
        role: 'manager',
        active: true,
        isEnvManaged: true,
      });
    }
    res.json({ users: list });
  });

  app.post('/api/users', requireAuth, requireManager, (req: AuthenticatedRequest, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const username = normalizeUsername(body.username);
    const displayName = cleanDisplayName(body.displayName);
    const password = body.password;
    const role: UserRole = body.role === 'manager' ? 'manager' : 'staff';

    if (!isValidUsername(username)) {
      res.status(400).json({
        error: 'اسم المستخدم يجب أن يكون 3 إلى 32 حرفاً باللغة الإنجليزية أو الأرقام أو (_ . -)',
      });
      return;
    }
    if (!displayName) {
      res.status(400).json({ error: 'يرجى إدخال الاسم الظاهر للموظف' });
      return;
    }
    if (!isValidPassword(password)) {
      res.status(400).json({ error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل' });
      return;
    }
    if (
      (isEnvAdminConfigured() && username === ENV_ADMIN_USERNAME) ||
      accounts.some((a) => a.username === username)
    ) {
      res.status(409).json({ error: 'اسم المستخدم مستخدم بالفعل' });
      return;
    }

    const now = Date.now();
    const created: StoredAccount = {
      id: `usr_${crypto.randomBytes(8).toString('hex')}`,
      username,
      displayName,
      role,
      active: true,
      passwordHash: hashPassword(password),
      createdAt: now,
      updatedAt: now,
    };
    accounts = [...accounts, created];
    saveAccounts(accounts);
    res.status(201).json({ user: toPublicUser(created) });
  });

  app.patch(
    '/api/users/:id',
    requireAuth,
    requireManager,
    (req: AuthenticatedRequest, res: Response) => {
      const targetId = req.params.id;
      if (targetId === 'env_admin') {
        res.status(400).json({ error: 'لا يمكن تعديل حساب البيئة الرئيسي من هنا' });
        return;
      }
      const idx = accounts.findIndex((a) => a.id === targetId);
      if (idx === -1) {
        res.status(404).json({ error: 'الحساب غير موجود' });
        return;
      }

      const current = accounts[idx];
      const body = (req.body || {}) as Record<string, unknown>;

      const nextRole: UserRole =
        body.role === 'manager' || body.role === 'staff' ? body.role : current.role;
      const nextActive = typeof body.active === 'boolean' ? body.active : current.active;
      const nextDisplayName =
        typeof body.displayName === 'string' && cleanDisplayName(body.displayName)
          ? cleanDisplayName(body.displayName)
          : current.displayName;

      if (body.newPassword !== undefined && body.newPassword !== '') {
        if (!isValidPassword(body.newPassword)) {
          res.status(400).json({ error: 'كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل' });
          return;
        }
      }

      // Prevent disabling or demoting the last active manager
      if (!isEnvAdminConfigured() && current.role === 'manager' && current.active) {
        const remainingManagers = accounts.filter(
          (a) => a.id !== current.id && a.active && a.role === 'manager'
        );
        if (remainingManagers.length === 0 && (!nextActive || nextRole !== 'manager')) {
          res.status(400).json({ error: 'يجب الإبقاء على حساب مدير واحد نشط على الأقل' });
          return;
        }
      }

      accounts[idx] = {
        ...current,
        displayName: nextDisplayName,
        role: nextRole,
        active: nextActive,
        passwordHash:
          typeof body.newPassword === 'string' && body.newPassword.length >= 6
            ? hashPassword(body.newPassword)
            : current.passwordHash,
        updatedAt: Date.now(),
      };
      saveAccounts(accounts);
      res.json({ user: toPublicUser(accounts[idx]) });
    }
  );

  app.delete(
    '/api/users/:id',
    requireAuth,
    requireManager,
    (req: AuthenticatedRequest, res: Response) => {
      const targetId = req.params.id;
      if (targetId === 'env_admin') {
        res.status(400).json({ error: 'لا يمكن حذف حساب البيئة الرئيسي' });
        return;
      }
      if (req.authUser?.id === targetId) {
        res.status(400).json({ error: 'لا يمكنك حذف حسابك أثناء تسجيل الدخول' });
        return;
      }
      const target = accounts.find((a) => a.id === targetId);
      if (!target) {
        res.status(404).json({ error: 'الحساب غير موجود' });
        return;
      }
      if (!isEnvAdminConfigured() && target.role === 'manager' && target.active) {
        const remainingManagers = accounts.filter(
          (a) => a.id !== target.id && a.active && a.role === 'manager'
        );
        if (remainingManagers.length === 0) {
          res.status(400).json({ error: 'لا يمكن حذف آخر حساب مدير نشط' });
          return;
        }
      }

      accounts = accounts.filter((a) => a.id !== targetId);
      saveAccounts(accounts);
      res.json({ ok: true });
    }
  );

  // Return JSON 404 for unknown /api routes
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Not found' });
  });

  // Ensure JSON/body-parser or unexpected errors on /api return JSON instead of HTML
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (!req.path.startsWith('/api')) {
      next(err);
      return;
    }
    console.error('API Error:', err);
    const status =
      typeof err === 'object' &&
      err !== null &&
      'status' in err &&
      typeof (err as { status: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 500;
    res.status(status).json({
      error: status === 400 ? 'بيانات الطلب غير صالحة' : 'حدث خطأ في الخادم، يرجى المحاولة مرة أخرى',
    });
  });

  const httpServer = http.createServer(app);

  // Frontend middleware / static serving
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        watch: null,
        ws: { server: httpServer },
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
