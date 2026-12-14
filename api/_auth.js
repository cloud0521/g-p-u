import crypto from 'node:crypto'

const COOKIE = 'wedding_admin_session'
const secret = () => process.env.ADMIN_SESSION_SECRET || 'local-development-secret-change-me'
const sign = (value) => crypto.createHmac('sha256', secret()).update(value).digest('base64url')
export const cookieName = COOKIE
export function makeSession() { const payload = Buffer.from(JSON.stringify({ exp: Date.now() + 8 * 60 * 60 * 1000 })).toString('base64url'); return `${payload}.${sign(payload)}` }
export function validSession(req) { try { const raw = req.headers.cookie?.match(new RegExp(`${COOKIE}=([^;]+)`))?.[1]; if (!raw) return false; const [payload, signature] = raw.split('.'); const expected = sign(payload || ''); return Boolean(payload && signature && signature.length === expected.length && crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected)) && JSON.parse(Buffer.from(payload, 'base64url')).exp > Date.now()) } catch { return false } }
export function setSession(res, value) { res.setHeader('Set-Cookie', `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`) }
export function clearSession(res) { res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; Max-Age=0; SameSite=Strict`) }
export function requireAdmin(req, res) { if (!validSession(req)) { res.status(401).json({ error: 'Administrator authentication required.' }); return false } return true }
