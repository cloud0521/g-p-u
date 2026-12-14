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
  onProgress?.(0)
  return fetch(sessionUrl, { method: 'PUT', body: file })
    .then(async (response) => {
      if (!response.ok) throw new Error(`Google Drive storage upload failed (${response.status}).`)
      onProgress?.(1)
    })
    .catch((error) => {
      if (error.message?.startsWith('Google Drive storage')) throw error
      throw new Error('The photo upload was interrupted. Check the browser connection and try again.')
    })
}
