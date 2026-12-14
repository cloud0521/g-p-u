const MAX_FILE_SIZE = 25 * 1024 * 1024
const MAX_PHOTOS = 5
const WINDOW_MS = 60 * 60 * 1000
const DEFAULT_WEDDING_BUDGET = 8 * 1024 * 1024 * 1024
const requestLog = new Map()

const clean = (value, max = 180) => String(value || '').replace(/[\\/\u0000-\u001f]/g, ' ').trim().slice(0, max)
const required = (name) => { if (!process.env[name]) throw new Error(`Missing server configuration: ${name}`); return process.env[name] }
const reply = (res, status, body) => res.status(status).setHeader('Cache-Control', 'no-store').json(body)

async function token() {
  const response = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: required('GOOGLE_CLIENT_ID'), client_secret: required('GOOGLE_CLIENT_SECRET'), refresh_token: required('GOOGLE_REFRESH_TOKEN'), grant_type: 'refresh_token' }) })
  const data = await response.json()
  if (!response.ok || !data.access_token) {
    const reason = data.error_description || data.error || 'unknown OAuth error'
    console.error('Google OAuth token exchange rejected:', reason)
    throw new Error(`Google Drive authorization failed: ${reason}`)
  }
  return data.access_token
}

async function drive(tokenValue, path, options = {}) {
  const response = await fetch(`https://www.googleapis.com/drive/v3${path}`, { ...options, headers: { Authorization: `Bearer ${tokenValue}`, ...(options.headers || {}) } })
  const text = await response.text(); let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = { raw: text } }
  if (!response.ok) throw new Error(data?.error?.message || 'Google Drive request failed.')
  return data
}

function allowed(req) {
  const key = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || 'unknown'
  const now = Date.now(); const recent = (requestLog.get(key) || []).filter((time) => now - time < WINDOW_MS)
  if (recent.length >= 30) return false
  recent.push(now); requestLog.set(key, recent); return true
}

async function submissionFolder(accessToken, submissionId) {
  const root = required('GOOGLE_DRIVE_FOLDER_ID'); const safeId = clean(submissionId, 80) || crypto.randomUUID()
  const query = `trashed = false and '${root}' in parents and mimeType = 'application/vnd.google-apps.folder' and name = 'submission-${safeId}'`
  const existing = await drive(accessToken, `/files?q=${encodeURIComponent(query)}&fields=files(id)&pageSize=1`)
  if (existing.files?.[0]) return existing.files[0].id
  const created = await drive(accessToken, '/files?fields=id', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: `submission-${safeId}`, mimeType: 'application/vnd.google-apps.folder', parents: [root], appProperties: { submissionId: safeId } }) })
  return created.id
}

async function createSession(accessToken, body) {
  const size = Number(body.size); const rawType = clean(body.contentType, 100).toLowerCase(); const fileName = clean(body.fileName, 160)
  const extension = fileName.split('.').pop()?.toLowerCase()
  const extensionTypes = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif' }
  const contentType = extensionTypes[extension] || (rawType === 'image/jpg' ? 'image/jpeg' : rawType)
  if (!Number.isFinite(size) || size <= 0 || size > MAX_FILE_SIZE) throw new Error('Each photo must be 25 MB or smaller.')
  if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(contentType)) throw new Error('Unsupported image type.')
  if (!fileName) throw new Error('A file name is required.')
  const budget = Number(process.env.GOOGLE_WEDDING_BUDGET_BYTES || DEFAULT_WEDDING_BUDGET)
  const about = await drive(accessToken, '/about?fields=storageQuota(usageInDrive,usage,limit)')
  const used = Number(about.storageQuota?.usageInDrive || about.storageQuota?.usage || 0)
  if (Number.isFinite(budget) && used + size > budget) throw new Error('The wedding photo storage budget is full. Please try again later.')
  const folderId = await submissionFolder(accessToken, body.submissionId)
  const metadata = { name: fileName, parents: [folderId], description: `Wedding Memories | Guest: ${clean(body.guestName, 120) || 'Anonymous'} | Message: ${clean(body.message, 500) || '—'} | Submission: ${clean(body.submissionId, 80)}`, appProperties: { submissionId: clean(body.submissionId, 80), deviceId: clean(body.deviceId, 100), originalName: fileName } }
  const response = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,size', { method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': contentType, 'X-Upload-Content-Length': String(size) }, body: JSON.stringify(metadata) })
  if (!response.ok) throw new Error('Google Drive could not create an upload session.')
  const location = response.headers.get('location'); if (!location) throw new Error('Google Drive returned no upload session.')
  return { signedUrl: location, contentType }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return reply(res, 405, { error: 'Method not allowed.' })
  if (!allowed(req)) return reply(res, 429, { error: 'Too many upload requests. Please try again later.' })
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {}); const action = body.action || 'session'; const accessToken = await token()
    if (action === 'quota') {
      required('GOOGLE_DRIVE_FOLDER_ID'); const deviceId = clean(body.deviceId, 100).replace(/'/g, "\\'")
      const query = `trashed = false and appProperties has { key = 'deviceId' and value = '${deviceId}' }`
      const found = await drive(accessToken, `/files?q=${encodeURIComponent(query)}&fields=files(id)&pageSize=1000`)
      return reply(res, 200, { uploaded_count: found.files?.length || 0, max_photos: MAX_PHOTOS })
    }
    if (action !== 'session') return reply(res, 400, { error: 'Unknown upload action.' })
    return reply(res, 200, await createSession(accessToken, body))
  } catch (error) { console.error('Drive upload session error:', error); return reply(res, 500, { error: error.message || 'Photo upload is temporarily unavailable.' }) }
}
