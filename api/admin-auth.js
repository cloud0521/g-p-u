import { clearSession, cookieName, makeSession, setSession, validSession } from './_auth.js'
const reply = (res, status, body) => res.status(status).setHeader('Cache-Control', 'no-store').json(body)
export default async function handler(req, res) {
  if (req.method !== 'POST') return reply(res, 405, { error: 'Method not allowed.' })
  const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {})
  if (body.action === 'logout') { clearSession(res); return reply(res, 200, { ok: true }) }
  if (body.action === 'me') return reply(res, 200, { authenticated: validSession(req) })
  if (!process.env.ADMIN_PASSWORD || body.password !== process.env.ADMIN_PASSWORD) return reply(res, 401, { error: 'Incorrect password.' })
  setSession(res, makeSession()); return reply(res, 200, { authenticated: true })
}
