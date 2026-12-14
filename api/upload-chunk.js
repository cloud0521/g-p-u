export const config = { api: { bodyParser: false } }

const MAX_CHUNK = 1024 * 1024

function reply(res, status, body) { return res.status(status).setHeader('Cache-Control', 'no-store').json(body) }

async function readBody(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks)
}

export default async function handler(req, res) {
  if (req.method !== 'PUT') return reply(res, 405, { error: 'Method not allowed.' })
  const sessionUrl = req.headers['x-drive-session-url']
  const start = Number(req.headers['x-upload-start'])
  const end = Number(req.headers['x-upload-end'])
  const total = Number(req.headers['x-upload-total'])
  if (!sessionUrl || !String(sessionUrl).startsWith('https://www.googleapis.com/upload/drive/')) return reply(res, 400, { error: 'Invalid upload session.' })
  if (![start, end, total].every(Number.isFinite) || start < 0 || end < start || total <= end || end - start + 1 > MAX_CHUNK) return reply(res, 400, { error: 'Invalid upload chunk.' })
  try {
    const body = await readBody(req)
    if (body.length !== end - start + 1) return reply(res, 400, { error: 'Upload chunk length mismatch.' })
    const response = await fetch(sessionUrl, { method: 'PUT', headers: { 'Content-Length': String(body.length), 'Content-Range': `bytes ${start}-${end}/${total}` }, body })
    const text = await response.text()
    if (!response.ok && response.status !== 308) return reply(res, response.status, { error: text || 'Google Drive rejected this upload chunk.' })
    return res.status(response.status).setHeader('Content-Type', response.headers.get('content-type') || 'application/json').send(text)
  } catch (error) { console.error('Drive chunk upload error:', error); return reply(res, 502, { error: 'The photo upload was interrupted.' }) }
}
