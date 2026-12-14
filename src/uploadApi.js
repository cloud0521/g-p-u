export async function createUploadSession({ file, deviceId, submissionId, guestName, message }) {
  const response = await fetch('/api/upload-session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'session', fileName: file.name, contentType: file.type, size: file.size, deviceId, submissionId, guestName, message }) })
  const data = await response.json().catch(() => ({}))
  if (!response.ok || !data.signedUrl) throw new Error(data.error || 'Google Drive could not prepare this photo.')
  return data
}

export async function getUploadQuota(deviceId) {
  const response = await fetch('/api/upload-session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'quota', deviceId }) })
  const data = await response.json().catch(() => ({}))
  if (!response.ok || typeof data.uploaded_count !== 'number') throw new Error(data.error || 'Photo sharing is temporarily unavailable.')
  return data
}

export function putToDrive(sessionUrl, file, onProgress, contentType = file.type || 'application/octet-stream') {
  const chunkSize = 1024 * 1024
  let uploaded = 0
  const uploadChunk = async () => {
    if (uploaded >= file.size) return
    const end = Math.min(uploaded + chunkSize, file.size)
    const response = await fetch('/api/upload-chunk', {
      method: 'PUT',
      headers: {
        'x-drive-session-url': sessionUrl,
        'x-upload-start': String(uploaded),
        'x-upload-end': String(end - 1),
        'x-upload-total': String(file.size),
      },
      body: file.slice(uploaded, end),
    })
    if (!response.ok && response.status !== 308) {
      const data = await response.json().catch(() => ({}))
      throw new Error(data.error || `Google Drive storage upload failed (${response.status}).`)
    }
    uploaded = end
    onProgress?.(uploaded / file.size)
    return uploadChunk()
  }
  return uploadChunk().catch((error) => {
    if (error.message?.startsWith('Google Drive storage')) throw error
    throw new Error(error.message || 'The photo upload was interrupted.')
  })
}
