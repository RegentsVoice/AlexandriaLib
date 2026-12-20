const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const db = require("./db");

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, "data");
const SESSION_SECRET_FILE = path.join(DATA_DIR, "session.secret");

const SESSION_COOKIE = "al_sid";
const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 32;

const sessions = new Map();

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function getSessionSecret() {
  ensureDataDir();
  if (fs.existsSync(SESSION_SECRET_FILE)) {
    return fs.readFileSync(SESSION_SECRET_FILE, "utf8").trim();
  }
  const secret = crypto.randomBytes(32).toString("hex");
  fs.writeFileSync(SESSION_SECRET_FILE, secret, "utf8");
  return secret;
}

const SESSION_SECRET = getSessionSecret();

function hashPassword(password, salt) {
  const s = salt || crypto.randomBytes(16).toString("hex");
  const hash = crypto
    .scryptSync(password, s, SCRYPT_KEYLEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P })
    .toString("hex");
  return { salt: s, hash };
}

function verifyPassword(password, salt, expectedHash) {
  if (typeof password !== "string" || password.length > 1024) return false;
  try {
    const { hash } = hashPassword(password, salt);
    const a = Buffer.from(hash, "hex");
    const b = Buffer.from(expectedHash, "hex");
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    username: u.username,
    isAdmin: !!u.isAdmin,
    createdAt: u.createdAt,
  };
}

function loadAccessConfig() {
  return db.loadAccessConfig();
}

function saveAccessConfig(cfg) {
  return db.saveAccessConfig(cfg);
}

function getAccessConfig() {
  return db.loadAccessConfig();
}

function loadUsers() {
  return db.loadUsers();
}

function findUserByUsername(username) {
  return db.findUserByUsername(username);
}

function findUserById(id) {
  return db.findUserById(id);
}

function registerUser(username, password) {
  username = String(username || "").trim();
  password = String(password || "");
  if (!username || username.length < 2) {
    return { error: "Имя пользователя: минимум 2 символа", status: 400 };
  }
  if (username.length > 32) {
    return { error: "Имя пользователя слишком длинное", status: 400 };
  }
  if (!/^[a-zA-Z0-9_\u0400-\u04FF.-]+$/.test(username)) {
    return { error: "Имя: только буквы, цифры, _ . -", status: 400 };
  }
  if (password.length < 8 || password.length > 1024) {
    return { error: "Пароль: от 8 до 1024 символов", status: 400 };
  }
  if (findUserByUsername(username)) {
    return { error: "Такой пользователь уже есть", status: 400 };
  }

  const users = loadUsers();
  const isFirst = users.length === 0;
  const { salt, hash } = hashPassword(password);
  const user = db.createUser({
    username,
    passwordHash: hash,
    salt,
    isAdmin: isFirst,
  });
  return { user: publicUser(user) };
}

function loginUser(username, password) {
  const user = findUserByUsername(username);
  if (!user || !verifyPassword(password, user.salt, user.passwordHash)) {
    return { error: "Неверный логин или пароль", status: 401 };
  }
  return { user: publicUser(user) };
}

function reloadSessions() {
  sessions.clear();
  const map = db.loadSessions();
  for (const [sid, s] of map) {
    sessions.set(sid, s);
  }
}

reloadSessions();

function createSession(userId) {
  const sid = crypto.randomBytes(24).toString("hex");
  const expires = Date.now() + SESSION_TTL_MS;
  sessions.set(sid, { userId, expires });
  db.saveSession(sid, userId, expires);
  return { sid, expires };
}

function destroySession(sid) {
  if (sid) {
    sessions.delete(sid);
    db.deleteSession(sid);
  }
}

function destroySessionsForUser(userId) {
  for (const [sid, s] of sessions.entries()) {
    if (s.userId === userId) sessions.delete(sid);
  }
  db.deleteSessionsForUser(userId);
}

function getSession(sid) {
  if (!sid || !/^[a-f0-9]{48}$/.test(sid)) return null;
  let s = sessions.get(sid);
  if (!s) {
    reloadSessions();
    s = sessions.get(sid);
  }
  if (!s) return null;
  if (Date.now() > s.expires) {
    sessions.delete(sid);
    db.deleteSession(sid);
    return null;
  }
  return s;
}

function changePassword(userId, oldPassword, newPassword) {
  const user = findUserById(userId);
  if (!user) return { error: "Пользователь не найден", status: 404 };
  if (!verifyPassword(oldPassword, user.salt, user.passwordHash)) {
    return { error: "Неверный текущий пароль", status: 400 };
  }
  if (!newPassword || String(newPassword).length < 8 || String(newPassword).length > 1024) {
    return { error: "Новый пароль: от 8 до 1024 символов", status: 400 };
  }
  const { salt, hash } = hashPassword(String(newPassword));
  db.updateUserPassword(userId, hash, salt);
  return { ok: true };
}

function resetLocalPassword(targetId, newPassword) {
  const target = findUserById(targetId);
  if (!target) return { error: "Пользователь не найден", status: 404 };
  if (!newPassword || String(newPassword).length < 8 || String(newPassword).length > 1024) {
    return { error: "Пароль: от 8 до 1024 символов", status: 400 };
  }
  const { salt, hash } = hashPassword(String(newPassword));
  db.updateUserPassword(targetId, hash, salt);
  destroySessionsForUser(targetId);
  return { ok: true };
}

function setUserAdminFlag(targetId, isAdmin, actorId) {
  const target = findUserById(targetId);
  if (!target) return { error: "Пользователь не найден", status: 404 };
  if (targetId === actorId && !isAdmin) {
    return { error: "Нельзя снять админку с себя", status: 400 };
  }
  const users = loadUsers();
  const admins = users.filter((u) => u.isAdmin);
  if (target.isAdmin && !isAdmin && admins.length <= 1) {
    return { error: "Должен остаться хотя бы один админ", status: 400 };
  }
  const updated = db.setUserAdmin(targetId, isAdmin);
  return { user: publicUser(updated) };
}

function deleteUserById(targetId, actorId) {
  if (targetId === actorId) {
    return { error: "Нельзя удалить себя", status: 400 };
  }
  const target = findUserById(targetId);
  if (!target) return { error: "Пользователь не найден", status: 404 };
  if (target.isAdmin) {
    const users = loadUsers();
    const admins = users.filter((u) => u.isAdmin);
    if (admins.length <= 1) {
      return { error: "Нельзя удалить последнего админа", status: 400 };
    }
  }
  destroySessionsForUser(targetId);
  db.deleteUser(targetId);
  return { ok: true };
}

function parseCookies(req) {
  const header = req.headers.cookie || "";
  const out = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) {
      try { out[k] = decodeURIComponent(v); } catch (_) {}
    }
  }
  return out;
}

function setSessionCookie(res, sid, expires) {
  const maxAge = Math.max(0, Math.floor((expires - Date.now()) / 1000));
  const secure = process.env.COOKIE_SECURE === "1" || !!res.req?.socket?.encrypted;
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE}=${encodeURIComponent(sid)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`
  );
}

function clearSessionCookie(res) {
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
  );
}

function authMiddleware(req, res, next) {
  const cookies = parseCookies(req);
  const sid = cookies[SESSION_COOKIE];
  const sess = getSession(sid);
  if (sess) {
    const user = findUserById(sess.userId);
    if (user) {
      req.user = publicUser(user);
      req.sessionId = sid;
      req.fullUser = user;
      return next();
    }
    destroySession(sid);
  }
  req.user = null;
  req.sessionId = null;
  req.fullUser = null;
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: "Требуется вход" });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user || !req.user.isAdmin) {
    return res.status(403).json({ error: "Только для администратора" });
  }
  next();
}

function localhostOnlyMiddleware(req, res, next) {
  const cfg = getAccessConfig();
  if (!cfg.localhostOnly) return next();
  const ip = req.ip || req.connection?.remoteAddress || "";
  const clean = String(ip).replace(/^::ffff:/, "");
  if (clean === "127.0.0.1" || clean === "::1" || clean === "localhost") {
    return next();
  }
  if (req.path.startsWith("/api/")) {
    return res.status(403).json({ error: "Доступ только с localhost. Включите сетевой доступ в админке." });
  }
  return res.status(403).send("Доступ только с localhost");
}

function canSeeBook(book, user) {
  return !!(book && user && book.ownerId != null && Number(book.ownerId) === Number(user.id));
}

function canEditBook(book, user) {
  return canSeeBook(book, user);
}


const rateLimitMap = new Map();
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX = 20;

function rateLimitAuth(req, res, next) {
  const ip = req.ip || req.connection?.remoteAddress || "unknown";
  const now = Date.now();
  let entry = rateLimitMap.get(ip);
  if (!entry || now - entry.start > RATE_WINDOW_MS) {
    entry = { start: now, count: 0 };
    rateLimitMap.set(ip, entry);
  }
  entry.count++;
  if (entry.count > RATE_MAX) {
    return res.status(429).json({ error: "Слишком много попыток. Подождите минуту." });
  }
  if (rateLimitMap.size > 5000) {
    for (const [k, v] of rateLimitMap) {
      if (now - v.start > RATE_WINDOW_MS * 2) rateLimitMap.delete(k);
    }
  }
  next();
}

function registerAuthRoutes(app) {
  app.get("/api/auth/me", (req, res) => {
    if (!req.user) return res.json({ user: null });
    res.json({ user: req.user });
  });

  app.get("/api/auth/config", (req, res) => {
    const cfg = getAccessConfig();
    res.json({
      registrationDisabled: !!cfg.registrationDisabled,
      localhostOnly: !!cfg.localhostOnly,
    });
  });

  app.post("/api/auth/register", rateLimitAuth, (req, res) => {
    const cfg = getAccessConfig();
    if (cfg.registrationDisabled) {
      return res.status(403).json({ error: "Регистрация отключена" });
    }
    const { username, password } = req.body || {};
    const result = registerUser(username, password);
    if (result.error) return res.status(result.status || 400).json({ error: result.error });
    const { sid, expires } = createSession(result.user.id);
    setSessionCookie(res, sid, expires);
    res.json({ user: result.user });
  });

  app.post("/api/auth/login", rateLimitAuth, (req, res) => {
    const { username, password } = req.body || {};
    const result = loginUser(username, password);
    if (result.error) return res.status(result.status || 401).json({ error: result.error });
    const { sid, expires } = createSession(result.user.id);
    setSessionCookie(res, sid, expires);
    res.json({ user: result.user });
  });

  app.post("/api/auth/logout", (req, res) => {
    if (req.sessionId) destroySession(req.sessionId);
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.post("/api/auth/change-password", requireAuth, (req, res) => {
    const { oldPassword, newPassword } = req.body || {};
    const result = changePassword(req.user.id, oldPassword, newPassword);
    if (result.error) return res.status(result.status || 400).json({ error: result.error });
    destroySessionsForUser(req.user.id);
    const { sid, expires } = createSession(req.user.id);
    setSessionCookie(res, sid, expires);
    res.json({ ok: true });
  });
}

function registerAdminRoutes(app) {
  app.get("/api/admin/config", requireAuth, requireAdmin, (req, res) => {
    res.json(getAccessConfig());
  });

  app.put("/api/admin/config", requireAuth, requireAdmin, (req, res) => {
    const body = req.body || {};
    const cfg = getAccessConfig();
    if (body.localhostOnly != null) cfg.localhostOnly = !!body.localhostOnly;
    if (body.registrationDisabled != null) cfg.registrationDisabled = !!body.registrationDisabled;
    const saved = saveAccessConfig(cfg);
    res.json(saved);
  });

  app.post("/api/admin/config", requireAuth, requireAdmin, (req, res) => {
    const body = req.body || {};
    const cfg = getAccessConfig();
    if (body.localhostOnly != null) cfg.localhostOnly = !!body.localhostOnly;
    if (body.registrationDisabled != null) cfg.registrationDisabled = !!body.registrationDisabled;
    const saved = saveAccessConfig(cfg);
    res.json(saved);
  });

  app.get("/api/admin/users", requireAuth, requireAdmin, (req, res) => {
    const users = loadUsers().map(publicUser);
    res.json({ users });
  });

  app.delete("/api/admin/users/:id", requireAuth, requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: "Неверный id" });
    if (req.body?.confirmDeletion !== true)
      return res.status(400).json({ error: "Подтвердите удаление аккаунта и его данных" });
    const result = deleteUserById(id, req.user.id);
    if (result.error) return res.status(result.status || 400).json({ error: result.error });
    res.json({ ok: true });
  });

  app.post("/api/admin/users/:id/set-admin", requireAuth, requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: "Неверный id" });
    const makeAdmin = !!(req.body && req.body.isAdmin);
    const result = setUserAdminFlag(id, makeAdmin, req.user.id);
    if (result.error) return res.status(result.status || 400).json({ error: result.error });
    res.json({ ok: true, user: result.user });
  });


}

module.exports = {
  authMiddleware,
  requireAuth,
  requireAdmin,
  registerAuthRoutes,
  registerAdminRoutes,
  localhostOnlyMiddleware,
  canSeeBook,
  canEditBook,
  publicUser,
  resetLocalPassword,
  findUserById,
  loadUsers,
  getAccessConfig,
  loadAccessConfig,
  saveAccessConfig,
};
