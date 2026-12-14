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

export function putToDrive(sessionUrl, file, onProgress) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('PUT', sessionUrl)
    request.setRequestHeader('Content-Type', file.type)
    request.upload.onprogress = (event) => { if (event.lengthComputable) onProgress?.(event.loaded / event.total) }
    request.onload = () => request.status >= 200 && request.status < 300 ? resolve() : reject(new Error('Google Drive storage upload failed.'))
    request.onerror = () => reject(new Error('The photo upload was interrupted.'))
    request.onabort = () => reject(new Error('The photo upload was interrupted.'))
    request.send(file)
  })
}
