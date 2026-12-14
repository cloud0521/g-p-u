import { lazy, Suspense, useEffect, useState, useRef } from 'react'
import { BrowserRouter, Routes, Route, useParams, Link } from 'react-router-dom'
import { weddingConfig } from './weddingConfig'
import { createUploadSession, getUploadQuota, putToDrive } from './uploadApi'
import LedDisplay from './LedDisplay'
import Admin from './Admin'
import './App.css'

const OwnerPortal = lazy(() => import('./OwnerPortal'))

const DEVICE_ID_KEY = 'wedding-photo-device-id'
const MAX_PHOTOS_PER_DEVICE = 5
const SUPPORTED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'])
const SUPPORTED_IMAGE_EXTENSIONS = /\.(jpe?g|png|webp|heic|heif)$/i

function getDeviceId() {
  const existingId = localStorage.getItem(DEVICE_ID_KEY)
  if (existingId) return existingId

  const deviceId = crypto.randomUUID()
  localStorage.setItem(DEVICE_ID_KEY, deviceId)
  return deviceId
}

async function getFunctionError(fnData, fnError, fallback) {
  let detail = fnData?.error

  if (!detail && fnError?.context) {
    try {
      const errorBody = await fnError.context.json()
      detail = errorBody?.error
    } catch {
      // The function may return an empty or non-JSON error response.
    }
  }

  return detail || fnError?.message || fallback
}

function CameraIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M4 7.5h3l1.4-2h7.2l1.4 2h3A1.5 1.5 0 0 1 21.5 9v9A1.5 1.5 0 0 1 20 19.5H4A1.5 1.5 0 0 1 2.5 18V9A1.5 1.5 0 0 1 4 7.5Z" stroke="currentColor" strokeWidth="1.5"/><circle cx="12" cy="13" r="3.5" stroke="currentColor" strokeWidth="1.5"/></svg>
}

function NotFound() {
  return (
    <div style={styles.container}>
      <div style={styles.card}>
        <div style={styles.heartIcon}>♡</div>
        <h1 style={styles.title}>Page not found</h1>
        <p style={styles.errorText}>Please check the invitation link and try again.</p>
        <Link to="/" style={styles.demoButton}>RETURN HOME</Link>
      </div>
    </div>
  )
}

// Browser-side image compression helper
async function compressImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const reader = new FileReader()

    reader.onload = (e) => {
      img.src = e.target.result
    }
    reader.onerror = reject

    img.onload = () => {
      const canvas = document.createElement('canvas')
      let width = img.width
      let height = img.height
      const MAX_DIMENSION = 2048

      if (width > height) {
        if (width > MAX_DIMENSION) {
          height = Math.round((height * MAX_DIMENSION) / width)
          width = MAX_DIMENSION
        }
      } else {
        if (height > MAX_DIMENSION) {
          width = Math.round((width * MAX_DIMENSION) / height)
          height = MAX_DIMENSION
        }
      }

      canvas.width = width
      canvas.height = height

      const ctx = canvas.getContext('2d')
      ctx.drawImage(img, 0, 0, width, height)

      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error('Canvas compression failed'))
            return
          }
          const originalNameWithoutExt = file.name.replace(/\.[^/.]+$/, '')
          const compressedFile = new File([blob], `${originalNameWithoutExt}.webp`, {
            type: 'image/webp',
            lastModified: Date.now(),
          })
          resolve(compressedFile)
        },
        'image/webp',
        0.85
      )
    }

    img.onerror = reject
    reader.readAsDataURL(file)
  })
}

// 2. Event Validation & Mobile Upload Page
function EventUploadPage() {
  const { eventCode: routeEventCode } = useParams()
  const [backendNotice, setBackendNotice] = useState('')
  const [uploadStage, setUploadStage] = useState('landing')
  const [isProcessing, setIsProcessing] = useState(false)

  // Upload progress & state
  const [isUploading, setIsUploading] = useState(false)

  // Guest inputs & photo state
  const [guestName, setGuestName] = useState('')
  const [message, setMessage] = useState('')
  const [selectedPhotos, setSelectedPhotos] = useState([])
  const [deviceId] = useState(getDeviceId)
  const [uploadedCount, setUploadedCount] = useState(null)
  
  const fileInputRef = useRef(null)
  const MAX_FILE_SIZE_MB = 25
  const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024

  useEffect(() => {
    if (uploadStage !== 'review') return undefined
    let cancelled = false

    async function loadUploadAllowance() {
      const quotaData = await getUploadQuota(deviceId)
      if (cancelled) return
      setUploadedCount(quotaData.uploaded_count)
      setBackendNotice('')
    }

    loadUploadAllowance().catch((error) => {
      if (!cancelled) setBackendNotice(error.message || 'Photo sharing is temporarily unavailable.')
    })

    return () => { cancelled = true }
  }, [deviceId, routeEventCode, uploadStage])

  const handleFileSelect = async (e) => {
    const files = Array.from(e.target.files)
    if (!files.length) return

    const pendingSelections = selectedPhotos.filter((photo) => photo.status !== 'success').length
    const availableSlots = MAX_PHOTOS_PER_DEVICE - (uploadedCount ?? 0) - pendingSelections

    if (files.length > availableSlots) {
      alert(availableSlots > 0
        ? `You can choose ${availableSlots} more photo${availableSlots === 1 ? '' : 's'} on this phone.`
        : 'This phone has already reached its 5-photo limit.')
      e.target.value = null
      return
    }

    setIsProcessing(true)
    const validNewPhotos = []

    for (const file of files) {
      if (!SUPPORTED_IMAGE_TYPES.has(file.type.toLowerCase()) && !SUPPORTED_IMAGE_EXTENSIONS.test(file.name)) {
        alert(`"${file.name}" is not supported. Please choose a JPEG, PNG, WebP, HEIC, or HEIF photo.`)
        continue
      }

      if (file.size > MAX_FILE_SIZE_BYTES) {
        alert(`"${file.name}" exceeds the ${MAX_FILE_SIZE_MB}MB size limit and was skipped.`)
        continue
      }

      try {
        validNewPhotos.push({
          id: crypto.randomUUID(),
          file,
          previewUrl: URL.createObjectURL(file),
          status: 'idle',
          errorMsg: null,
        })
      } catch (err) {
        console.error('Compression error:', err)
        alert(`Could not prepare "${file.name}" for upload.`)
      }
    }

    if (validNewPhotos.length > 0) {
      setSelectedPhotos((prev) => [...prev, ...validNewPhotos])
      setUploadStage('review')
    }
    
    setIsProcessing(false)
    e.target.value = null
  }

  const handleRemovePhoto = (id) => {
    setSelectedPhotos((prev) => {
      const target = prev.find((p) => p.id === id)
      if (target) {
        URL.revokeObjectURL(target.previewUrl)
      }
      const next = prev.filter((p) => p.id !== id)
      if (next.length === 0) {
        setGuestName('')
        setMessage('')
        setBackendNotice('')
        setUploadStage('landing')
      }
      return next
    })
  }

  const uploadSinglePhoto = async (photo) => {
    const sessionId = sessionStorage.getItem('wedding-submission-id') || crypto.randomUUID()
    sessionStorage.setItem('wedding-submission-id', sessionId)
    const session = await createUploadSession({ file: photo.file, deviceId, submissionId: sessionId, guestName: guestName.trim(), message: message.trim() })
    await putToDrive(session.signedUrl, photo.file, undefined, session.contentType)

    setUploadedCount((count) => count + 1)
  }

  const handleShareClick = async (e) => {
    e.preventDefault()
    const pendingPhotos = selectedPhotos.filter((p) => p.status !== 'success')

    if (pendingPhotos.length === 0) {
      alert('All photos have already been successfully uploaded.')
      return
    }

    setIsUploading(true)
    setUploadStage('uploading')

    for (let i = 0; i < pendingPhotos.length; i++) {
      const photo = pendingPhotos[i]

      setSelectedPhotos((prev) =>
        prev.map((p) => (p.id === photo.id ? { ...p, status: 'uploading', errorMsg: null } : p))
      )

      try {
        await uploadSinglePhoto(photo)

        setSelectedPhotos((prev) =>
          prev.map((p) => (p.id === photo.id ? { ...p, status: 'success' } : p))
        )
      } catch (err) {
        console.error(`Upload error for photo ${photo.file.name}:`, err)
        setBackendNotice(err.message || 'This photo could not be shared. Please try again.')
        setSelectedPhotos((prev) =>
          prev.map((p) => (p.id === photo.id ? { ...p, status: 'error', errorMsg: err.message } : p))
        )
      }
    }

    setIsUploading(false)

    setTimeout(() => {
      setSelectedPhotos((currentPhotos) => {
        const allSuccessful = currentPhotos.length > 0 && currentPhotos.every((p) => p.status === 'success')
        if (allSuccessful) {
          currentPhotos.forEach((p) => URL.revokeObjectURL(p.previewUrl))
          setUploadStage('success')
        } else {
          setUploadStage('review')
        }
        return currentPhotos
      })
    }, 100)
  }

  const handleUploadMore = () => {
    selectedPhotos.forEach((p) => URL.revokeObjectURL(p.previewUrl))
    setSelectedPhotos([])
    setGuestName('')
    setMessage('')
    setBackendNotice('')
    setUploadStage('landing')
  }

  const handleBackToLanding = () => {
    if (isUploading) return
    selectedPhotos.forEach((p) => URL.revokeObjectURL(p.previewUrl))
    setSelectedPhotos([])
    setGuestName('')
    setMessage('')
    setBackendNotice('')
    setUploadStage('landing')
  }

  const hasErrors = selectedPhotos.some((p) => p.status === 'error')
  const completedCount = selectedPhotos.filter((p) => p.status === 'success').length
  const carouselPhotos = [
    { src: weddingConfig.assets.polaroidLeft, alt: 'Cloyd and Cyrin together' },
    { src: weddingConfig.heroPhotograph, alt: 'Cloyd and Cyrin on their wedding day' },
    { src: weddingConfig.assets.polaroidRight, alt: 'Cloyd and Cyrin together' },
  ]
  const [orbitAngle, setOrbitAngle] = useState(0)
  const dragStartRef = useRef(null)
  const dragMovedRef = useRef(false)
  const orbitFrameRef = useRef(null)
  const orbitPendingRef = useRef(null)
  const orbitVelocityRef = useRef(0)
  const [isOrbitDragging, setIsOrbitDragging] = useState(false)
  const baseAngles = [-120, 0, 120]
  const movePhoto = (direction) => setOrbitAngle((current) => current - direction * 120)
  const rotateToPhoto = (index) => {
    const desired = -baseAngles[index]
    const turns = Math.round((orbitAngle - desired) / 360)
    setOrbitAngle(desired + turns * 360)
  }
  const orbitStyle = (index) => {
    const angle = ((baseAngles[index] + orbitAngle) * Math.PI) / 180
    const depth = Math.cos(angle)
    const x = Math.sin(angle) * 76
    const y = (1 - depth) * 7
    const scale = 0.78 + ((depth + 1) / 2) * 0.22
    const rotateY = -Math.sin(angle) * 16
    const rotateZ = [-13, -4, 12][index] + Math.sin(angle) * 2
    return {
      '--orbit-x': `${x}px`,
      '--orbit-y': `${y}px`,
      '--orbit-z': `${depth * 36}px`,
      '--orbit-scale': scale,
      '--orbit-rotate-y': `${rotateY}deg`,
      '--orbit-rotate-z': `${rotateZ}deg`,
      zIndex: Math.round((depth + 1) * 100),
      opacity: 0.72 + ((depth + 1) / 2) * 0.28,
    }
  }
  const queueOrbitAngle = (nextAngle) => {
    orbitPendingRef.current = nextAngle
    if (orbitFrameRef.current) return
    orbitFrameRef.current = requestAnimationFrame(() => {
      setOrbitAngle(orbitPendingRef.current)
      orbitFrameRef.current = null
    })
  }
  const handleCarouselPointerDown = (event) => {
    dragStartRef.current = { x: event.clientX, y: event.clientY, angle: orbitAngle, time: performance.now() }
    orbitVelocityRef.current = 0
    setIsOrbitDragging(true)
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }
  const handleCarouselPointerMove = (event) => {
    if (!dragStartRef.current) return
    const dx = event.clientX - dragStartRef.current.x
    if (Math.abs(dx) > 8) {
      dragMovedRef.current = true
      event.preventDefault()
      const elapsed = Math.max(16, performance.now() - dragStartRef.current.time)
      orbitVelocityRef.current = (dx / elapsed) * 0.18
      queueOrbitAngle(dragStartRef.current.angle + dx * 0.72)
    }
  }
  const handleCarouselPointerUp = (event) => {
    if (!dragStartRef.current) return
    const dx = event.clientX - dragStartRef.current.x
    if (orbitFrameRef.current) {
      cancelAnimationFrame(orbitFrameRef.current)
      orbitFrameRef.current = null
    }
    const currentAngle = orbitPendingRef.current ?? orbitAngle
    orbitPendingRef.current = null
    const momentumAngle = currentAngle + orbitVelocityRef.current * 80
    const snappedAngle = Math.round(momentumAngle / 120) * 120
    setOrbitAngle(Math.abs(dx) > 48 ? snappedAngle : Math.round(currentAngle / 120) * 120)
    dragStartRef.current = null
    setIsOrbitDragging(false)
    window.setTimeout(() => { dragMovedRef.current = false }, 0)
  }

  if (uploadStage !== 'landing') {
    if (uploadStage === 'success') {
      return (
        <div className="keepsake-upload-screen keepsake-success-screen">
          <img className="upload-screen-monogram" src={weddingConfig.monogramImage} alt={weddingConfig.monogram} />
          <p className="upload-screen-kicker">CLOYD &amp; CYRIN</p>
          <h1>Memories Received!</h1>
          <p className="success-message">Thank you for sharing these beautiful moments with us. Every photograph is a memory we will treasure forever.</p>
          <p className="success-signature">With love, Cloyd &amp; Cyrin.</p>
          <div className="success-actions">
            <button type="button" className="keepsake-button" onClick={handleUploadMore}><CameraIcon /> Share More Photos</button>
            <button type="button" className="keepsake-secondary" onClick={handleBackToLanding}>Return to Home</button>
          </div>
        </div>
      )
    }

    return (
      <div className="keepsake-upload-screen">
        <header className="upload-screen-header">
          <img className="upload-screen-monogram" src={weddingConfig.monogramImage} alt={weddingConfig.monogram} />
          <p className="upload-screen-kicker">CLOYD &amp; CYRIN</p>
          <h1>Your Keepsakes</h1>
          <p>{selectedPhotos.length} photo{selectedPhotos.length === 1 ? '' : 's'} selected</p>
        </header>
        <input type="file" ref={fileInputRef} onChange={handleFileSelect} multiple accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" className="visually-hidden" aria-label="Choose wedding photos" />
        <form onSubmit={handleShareClick} className="keepsake-review-form">
          <div className="keepsake-photo-grid">
            {selectedPhotos.map((photo) => (
              <figure key={photo.id} className="review-polaroid">
                <img src={photo.previewUrl} alt="Selected wedding photo" draggable="false" />
                {photo.status === 'uploading' && <figcaption>Sharing…</figcaption>}
                {photo.status === 'success' && <figcaption className="review-success">✓ Shared</figcaption>}
                {photo.status === 'error' && <figcaption className="review-error">Failed — retry</figcaption>}
                {(photo.status === 'idle' || photo.status === 'error') && !isUploading && <button type="button" className="review-remove" onClick={() => handleRemovePhoto(photo.id)} aria-label="Remove photo">×</button>}
              </figure>
            ))}
          </div>
          {!isUploading && selectedPhotos.length < MAX_PHOTOS_PER_DEVICE && (
            <button type="button" className="review-add" onClick={() => fileInputRef.current?.click()}>+ Add Photos</button>
          )}
          {backendNotice && <p className="review-notice" role="status">{backendNotice}</p>}
          {isUploading && <p className="review-progress" role="status">Sharing {completedCount} of {selectedPhotos.length} photos…</p>}
          <input type="text" placeholder="Your name · optional" value={guestName} onChange={(e) => setGuestName(e.target.value)} disabled={isUploading} className="review-input" />
          <textarea placeholder="A note for the couple · optional" value={message} onChange={(e) => setMessage(e.target.value)} disabled={isUploading} rows={3} className="review-input review-message" />
          <button type="submit" className="keepsake-button review-submit" disabled={isProcessing || isUploading || selectedPhotos.length === 0 || completedCount === selectedPhotos.length}>
            <CameraIcon /> {hasErrors ? 'Retry Failed Photos' : isUploading ? `Sharing… ${completedCount} of ${selectedPhotos.length}` : 'Send Photos'}
          </button>
        </form>
      </div>
    )
  }

  return (
    <div className="keepsake-page">
      <input type="file" ref={fileInputRef} onChange={handleFileSelect} multiple accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" className="visually-hidden" aria-label="Choose wedding photos" />
      <img className="floral floral-top-right" src={weddingConfig.assets.floralTopRight} alt="" />
      <img className="floral floral-bottom-left" src={weddingConfig.assets.floralBottomLeft} alt="" />
      <header className="keepsake-branding">
        <img className="keepsake-monogram" src={weddingConfig.monogramImage} alt={weddingConfig.monogram} />
        <p className="keepsake-names">{weddingConfig.coupleNames}</p>
        <p className="keepsake-date">{new Intl.DateTimeFormat('en', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${weddingConfig.weddingDate}T00:00:00Z`))}</p>
      </header>
      <section className={`polaroid-collage${isOrbitDragging ? ' is-orbit-dragging' : ''}`} aria-label="Cloyd and Cyrin photographs" tabIndex="0" onKeyDown={(event) => { if (event.key === 'ArrowLeft') movePhoto(-1); if (event.key === 'ArrowRight') movePhoto(1) }} onPointerDown={handleCarouselPointerDown} onPointerMove={handleCarouselPointerMove} onPointerUp={handleCarouselPointerUp} onPointerCancel={handleCarouselPointerUp}>
        <img className="ribbon" src={weddingConfig.assets.ribbon} alt="" />
        {carouselPhotos.map((photo, index) => {
          const angle = ((baseAngles[index] + orbitAngle) % 360 + 360) % 360
          const isCenter = angle < 30 || angle > 330
          return <figure key={photo.src} className={`polaroid orbit-photo orbit-photo-${index}`} onClick={() => !dragMovedRef.current && !isCenter && rotateToPhoto(index)} style={orbitStyle(index)}>
            <img src={photo.src} alt={photo.alt} draggable="false" loading={isCenter ? 'eager' : 'lazy'} />
            {isCenter && <span className="polaroid-heart" aria-hidden="true">♥</span>}
          </figure>
        })}
      </section>
      <p className="swipe-instruction" aria-hidden="true">‹ Swipe to explore ›</p>
      <main className="keepsake-content">
          <h1><span>Through</span><span>Your Eyes</span></h1>
          <img className="heading-swoosh" src={weddingConfig.assets.headingSwoosh} alt="" />

        {false ? (
          <div className="cinematic-success">
            <div className="success-heart">♡</div>
            <h2>Thank You</h2>
            <p>
              {selectedPhotos.length} photo{selectedPhotos.length === 1 ? '' : 's'} lovingly shared with the couple.
            </p>
            {uploadedCount < MAX_PHOTOS_PER_DEVICE && (
              <button
                type="button"
                onClick={handleUploadMore}
                className="metal-button"
              >
                <CameraIcon /> Share More Photos
              </button>
            )}
          </div>
        ) : (
          <>
            <p className="content-description">{weddingConfig.description}</p>
            {!false ? (
              <button type="button" className="keepsake-button landing-button" onClick={() => fileInputRef.current?.click()}>
                <CameraIcon /> Share Your Photos
              </button>
            ) : (
              <>
                <p className={`quota-note${backendNotice ? ' quota-error' : ''}`} role={backendNotice ? 'status' : undefined}>
                  {backendNotice || (uploadedCount === null
                    ? 'Checking this phone’s sharing allowance…'
                    : uploadedCount < MAX_PHOTOS_PER_DEVICE
                      ? `${MAX_PHOTOS_PER_DEVICE - uploadedCount} photo${MAX_PHOTOS_PER_DEVICE - uploadedCount === 1 ? '' : 's'} remaining on this phone`
                      : 'This phone has shared all 5 photos')}
                </p>
                <form onSubmit={handleShareClick} className="upload-form">
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileSelect}
                multiple
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
                className="visually-hidden"
                aria-label="Choose wedding photos"
              />

              {selectedPhotos.length === 0 ? (
                <div className="empty-upload">
                  <button type="button" className="keepsake-button" disabled={isProcessing || uploadedCount >= MAX_PHOTOS_PER_DEVICE} onClick={() => fileInputRef.current?.click()}>
                    <CameraIcon /> {isProcessing ? 'Preparing Photos…' : 'Choose Photos'}
                  </button>
                  <span className="upload-hint">Choose up to five photos from this phone</span>
                </div>
              ) : (
                <div className="selected-upload">
                  <div className="preview-header">
                    <span className="preview-count">
                      {completedCount} of {selectedPhotos.length} uploaded
                    </span>
                    {(uploadedCount ?? 0) + selectedPhotos.filter((photo) => photo.status !== 'success').length < MAX_PHOTOS_PER_DEVICE && !isProcessing && !isUploading && (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="add-more-button"
                      >
                        + Add More
                      </button>
                    )}
                  </div>
                  <div className="progress-track" aria-label={`${completedCount} of ${selectedPhotos.length} photos uploaded`}>
                    <div
                      style={{
                        background: 'linear-gradient(90deg, #b87968, #f2d4bd)', height: '100%', borderRadius: 999,
                        width: `${selectedPhotos.length ? (completedCount / selectedPhotos.length) * 100 : 0}%`,
                      }}
                    />
                  </div>

                  <div className="thumbnail-grid">
                    {selectedPhotos.map((photo) => (
                      <div key={photo.id} className="thumbnail-container">
                        <img src={photo.previewUrl} alt="Photo preview" />

                        {photo.status === 'uploading' && (
                          <div className="photo-overlay">
                            <span>Sharing…</span>
                          </div>
                        )}
                        {photo.status === 'success' && (
                          <div className="photo-overlay photo-success">
                            <span>✓</span>
                          </div>
                        )}
                        {photo.status === 'error' && (
                          <div className="photo-overlay photo-error" title={photo.errorMsg}>
                            <span>Failed</span>
                          </div>
                        )}

                        {(photo.status === 'idle' || photo.status === 'error') && !isUploading && (
                          <button
                            type="button"
                            onClick={() => handleRemovePhoto(photo.id)}
                            className="remove-button"
                            title="Remove photo"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                  {isProcessing && <p className="processing-copy">Preparing your photos…</p>}
                </div>
              )}

              <div className="input-group">
                <input
                  type="text"
                  placeholder="Your name · optional"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  disabled={isUploading}
                  className="guest-input"
                />
              </div>

              <div className="input-group">
                <textarea
                  placeholder="A note for the couple · optional"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  disabled={isUploading}
                  rows={2}
                  className="guest-input guest-message"
                />
              </div>

              <button type="submit" className="keepsake-button" disabled={isProcessing || selectedPhotos.length === 0 || completedCount === selectedPhotos.length}>
                <CameraIcon />
                {isUploading
                  ? `Sharing your memories… ${completedCount} of ${selectedPhotos.length}`
                  : hasErrors
                  ? 'Retry Failed Photos'
                  : completedCount > 0 && completedCount === selectedPhotos.length
                  ? 'Photos Shared'
                  : 'Share Your Photos'}
              </button>
                </form>
              </>
            )}
          </>
        )}
        </main>
        <div className="keepsake-features"><span><CameraIcon /> Candid Moments</span><i /><span>♡ Special Memories</span><i /><span>♧ From Our Guests</span></div>
        <footer className="keepsake-footer"><span>✧ Powered by <strong>{weddingConfig.footer}</strong></span></footer>
    </div>
  )
}

// 3. Main App Router Wrapper
export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<EventUploadPage />} />
        <Route path="/display" element={<LedDisplay mode="welcome" />} />
        <Route path="/ledDisplay" element={<LedDisplay mode="welcome" />} />
        <Route path="/admin" element={<Admin />} />
        <Route path={`/photos/${weddingConfig.eventSlug}`} element={<EventUploadPage />} />
        <Route path="/photos/:eventCode" element={<EventUploadPage />} />
        <Route path="/owner" element={<Suspense fallback={<div style={styles.container}>Opening private collection…</div>}><OwnerPortal /></Suspense>} />
        <Route path="/photos/:eventCode/owner" element={<Suspense fallback={<div style={styles.container}>Opening private collection…</div>}><OwnerPortal /></Suspense>} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </BrowserRouter>
  )
}

// Minimalist mobile-first styling matching design philosophy
const styles = {
  container: {
    minHeight: '100vh',
    backgroundColor: '#faf8f5',
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    padding: '20px',
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    color: '#2c2c2c',
  },
  card: {
    width: '100%',
    maxWidth: '420px',
    backgroundColor: '#ffffff',
    borderRadius: '16px',
    padding: '36px 24px',
    boxShadow: '0 4px 24px rgba(0, 0, 0, 0.04)',
    textAlign: 'center',
    boxSizing: 'border-box',
  },
  title: {
    fontSize: '24px',
    fontWeight: '400',
    letterSpacing: '1px',
    marginBottom: '12px',
  },
  subtitle: {
    fontSize: '11px',
    letterSpacing: '2.5px',
    color: '#777777',
    marginBottom: '16px',
    textTransform: 'uppercase',
  },
  coupleNames: {
    fontSize: '26px',
    fontWeight: '400',
    letterSpacing: '0.5px',
    marginBottom: '6px',
    color: '#1a1a1a',
  },
  instruction: {
    fontSize: '14px',
    color: '#666666',
    marginBottom: '24px',
    lineHeight: '1.4',
  },
  heartIcon: {
    fontSize: '22px',
    color: '#c5a059',
    marginBottom: '12px',
  },
  errorTitle: {
    fontSize: '20px',
    fontWeight: '400',
    marginBottom: '12px',
  },
  errorText: {
    fontSize: '14px',
    color: '#666666',
    lineHeight: '1.5',
  },
  successContainer: {
    padding: '24px 0',
    textAlign: 'center',
  },
  successTitle: {
    fontSize: '22px',
    fontWeight: '400',
    color: '#1a1a1a',
    marginBottom: '12px',
    letterSpacing: '0.5px',
  },
  successText: {
    fontSize: '14px',
    color: '#666666',
    lineHeight: '1.6',
    marginBottom: '28px',
  },
  loadingText: {
    fontSize: '14px',
    letterSpacing: '1px',
    color: '#666666',
  },
  processingText: {
    fontSize: '12px',
    color: '#c5a059',
    textAlign: 'center',
    marginTop: '8px',
    letterSpacing: '0.5px',
  },
  demoButton: {
    display: 'inline-block',
    marginTop: '16px',
    padding: '12px 24px',
    backgroundColor: '#2c2c2c',
    color: '#ffffff',
    textDecoration: 'none',
    borderRadius: '8px',
    fontSize: '14px',
    letterSpacing: '0.5px',
  },
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
    textAlign: 'left',
  },
  addPhotosBox: {
    border: '1.5px dashed #dcd6cd',
    borderRadius: '12px',
    padding: '24px 16px',
    textAlign: 'center',
    backgroundColor: '#fcfbfa',
    cursor: 'pointer',
  },
  addPhotosText: {
    display: 'block',
    fontSize: '14px',
    fontWeight: '600',
    letterSpacing: '1px',
    color: '#2c2c2c',
    marginBottom: '4px',
  },
  subtextInstruction: {
    fontSize: '12px',
    color: '#888888',
  },
  previewHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '8px',
  },
  previewCount: {
    fontSize: '13px',
    fontWeight: '500',
    color: '#444444',
  },
  progressTrack: {
    width: '100%',
    height: '4px',
    backgroundColor: '#eee9e1',
    borderRadius: '999px',
    overflow: 'hidden',
    marginBottom: '12px',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#c5a059',
    borderRadius: '999px',
    transition: 'width 240ms ease',
  },
  addMoreButton: {
    background: 'none',
    border: 'none',
    color: '#c5a059',
    fontSize: '13px',
    fontWeight: '500',
    cursor: 'pointer',
    padding: '0',
  },
  thumbnailGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(3, 1fr)',
    gap: '8px',
    maxHeight: '220px',
    overflowY: 'auto',
    paddingBottom: '4px',
  },
  thumbnailContainer: {
    position: 'relative',
    width: '100%',
    paddingBottom: '100%', /* 1:1 Aspect Ratio */
    borderRadius: '8px',
    overflow: 'hidden',
    backgroundColor: '#f0ece4',
  },
  thumbnailImage: {
    position: 'absolute',
    top: '0',
    left: '0',
    width: '100%',
    height: '100%',
    objectFit: 'cover',
  },
  overlayUploading: {
    position: 'absolute',
    top: '0',
    left: '0',
    width: '100%',
    height: '100%',
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlaySuccess: {
    position: 'absolute',
    top: '0',
    left: '0',
    width: '100%',
    height: '100%',
    backgroundColor: 'rgba(76, 175, 80, 0.6)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlayError: {
    position: 'absolute',
    top: '0',
    left: '0',
    width: '100%',
    height: '100%',
    backgroundColor: 'rgba(229, 57, 53, 0.7)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlayText: {
    color: '#ffffff',
    fontSize: '11px',
    fontWeight: '600',
    letterSpacing: '0.5px',
  },
  removeButton: {
    position: 'absolute',
    top: '4px',
    right: '4px',
    width: '22px',
    height: '22px',
    borderRadius: '50%',
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    color: '#ffffff',
    border: 'none',
    fontSize: '14px',
    lineHeight: '1',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  inputGroup: {
    display: 'flex',
    flexDirection: 'column',
  },
  input: {
    width: '100%',
    padding: '12px 14px',
    borderRadius: '8px',
    border: '1px solid #e2ded8',
    backgroundColor: '#ffffff',
    fontSize: '14px',
    color: '#2c2c2c',
    outline: 'none',
    boxSizing: 'border-box',
  },
  textarea: {
    width: '100%',
    padding: '12px 14px',
    borderRadius: '8px',
    border: '1px solid #e2ded8',
    backgroundColor: '#ffffff',
    fontSize: '14px',
    color: '#2c2c2c',
    outline: 'none',
    resize: 'none',
    boxSizing: 'border-box',
    fontFamily: 'inherit',
  },
  shareButton: {
    width: '100%',
    padding: '14px',
    backgroundColor: '#2c2c2c',
    color: '#ffffff',
    border: 'none',
    borderRadius: '8px',
    fontSize: '14px',
    fontWeight: '500',
    letterSpacing: '1px',
    cursor: 'pointer',
    marginTop: '4px',
  }
}
