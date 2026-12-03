const crypto = require('node:crypto');
const express = require('express');
const db = require('./database/database');

const router = express.Router();
const COOKIE = 'trading_session';
const COOKIE_MAX_AGE = 315360000; // 10 years; browsers may still clear cookies when users clear site data.
const AUTH_SECRET = process.env.AUTH_SECRET || 'ark-trader-session-secret-change-in-vercel';
const cookieSecure = req => process.env.AUTH_COOKIE_SECURE === 'true' || req.get('x-forwarded-proto') === 'https' || process.env.PUBLIC_HTTPS === 'true';
const cookieOptions = req => `Path=/; HttpOnly; SameSite=${cookieSecure(req) ? 'None; Secure' : 'Lax'}; Max-Age=${COOKIE_MAX_AGE}`;
const clearCookie = req => `Path=/; HttpOnly; SameSite=${cookieSecure(req) ? 'None; Secure' : 'Lax'}; Max-Age=0`;
const fail = (status, message) => { const error = new Error(message); error.status = status; throw error; };
const normalizeUsername = value => String(value || '').trim().toLowerCase().replace(/\s+/g, '');
const sign = value => crypto.createHmac('sha256', AUTH_SECRET).update(value).digest('base64url');
const makeToken = user => { const payload = Buffer.from(JSON.stringify({ id: user.id, username: user.username, exp: Date.now() + COOKIE_MAX_AGE * 1000 })).toString('base64url'); return `${payload}.${sign(payload)}`; };
const readToken = token => {
  const [payload, signature] = String(token || '').split('.');
  if (!payload || !signature || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(sign(payload)))) return null;
  const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  return data.exp > Date.now() ? data : null;
};
const cookieValue = req => String((req.headers.cookie || '').split(';').map(value => value.trim()).find(value => value.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) || '');

router.post('/login', (req, res) => {
  const username = normalizeUsername(req.body?.username);
  const password = String(req.body?.password || '');
  if (!username || !password || !/^[a-z0-9._-]{3,40}$/.test(username)) fail(400, 'Enter a valid client ID and password.');
  const user = db.prepare('SELECT * FROM users WHERE username=?').get(username);
  const supplied = Buffer.from(db.hashPassword(password), 'hex');
  const stored = user ? Buffer.from(user.password_hash, 'hex') : Buffer.alloc(supplied.length);
  if (!user || supplied.length !== stored.length || !crypto.timingSafeEqual(supplied, stored)) fail(401, 'Invalid client ID or password.');
  // There is intentionally no device check, account lock, or session row: the signed cookie is portable.
  res.setHeader('Set-Cookie', `${COOKIE}=${makeToken(user)}; ${cookieOptions(req)}`);
  res.json({ ok: true, username: user.username, persistentLogin: true });
});

router.get('/me', (req, res) => {
  if (!req.user) return res.status(401).json({ authenticated: false });
  res.json({ authenticated: true, username: req.user.username });
});
router.post('/logout', (req, res) => { res.setHeader('Set-Cookie', `${COOKIE}=; ${clearCookie(req)}`); res.json({ ok: true }); });

function requireAuth(req, res, next) {
  try {
    const token = readToken(cookieValue(req));
    if (!token) return res.status(401).json({ error: 'Authentication required.' });
    const user = db.prepare('SELECT id,username FROM users WHERE id=? AND username=?').get(token.id, token.username);
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    req.user = user;
    next();
  } catch (error) { next(error); }
}
module.exports = { router, requireAuth, COOKIE };
