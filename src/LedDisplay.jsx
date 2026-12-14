import { useEffect, useState } from 'react'
import './ledDisplay.css'
import './ledDisplayOverrides.css'
import { weddingConfig } from './weddingConfig'

const displayAssets = {
  background: '/display/burgundy-background.webp',
  satinTop: '/display/satin-top-left.webp',
  satinBottom: '/display/satin-bottom-right.webp',
  leavesTop: '/display/rose-gold-leaves-top-left.webp',
  leavesBottom: '/display/rose-gold-leaves-bottom-left.webp',
  leavesRight: '/display/rose-gold-leaves-right.webp',
  monogram: '/display/rose-gold-monogram.webp',
}

function OrnamentalDivider() {
  return <div className="display-divider" aria-hidden="true"><span /><svg className="display-heart" viewBox="0 0 48 42" role="img" aria-label="Heart"><path pathLength="1" d="M24 38S5 27 5 14C5 7 13 3 19 8l5 5 5-5c6-5 14-1 14 6 0 13-19 24-19 24Z" /></svg><span /></div>
}

function MetallicArtwork({ className, src, alt = '' }) {
  return <span className={`display-artwork ${className}`} style={{ '--artwork': `url(${src})` }} role="img" aria-label={alt} />
}

function PhotoPresentation({ src, message = '' }) {
  return <main className="display-shell display-photo-mode" aria-label="Wedding photograph display">
    <img className="display-background" src={displayAssets.background} alt="" />
    <div className="display-ambient" aria-hidden="true" />
    <div className="display-satin display-satin-top"><img src={displayAssets.satinTop} alt="" /></div>
    <div className="display-satin display-satin-bottom"><img src={displayAssets.satinBottom} alt="" /></div>
    <div className="display-leaves display-leaves-top"><MetallicArtwork src={displayAssets.leavesTop} /></div>
    <div className="display-leaves display-leaves-right"><MetallicArtwork src={displayAssets.leavesRight} /></div>
    <div className="display-border" aria-hidden="true" />
    <div className="display-photo-layout">
      <div className="display-photo-stage"><div className="display-photo-frame"><img className="display-photo-image" src={src} alt="Wedding memory" /></div>{message && message !== '—' && <p className="display-photo-message">{message}</p>}</div>
    </div>
  </main>
}

export default function LedDisplay({ mode = 'welcome' }) {
  const [displayState, setDisplayState] = useState(null)
  const [slideIndex, setSlideIndex] = useState(0)
  const [photoUrl, setPhotoUrl] = useState('')
  const [photoVisible, setPhotoVisible] = useState(false)
  const displayKey = new URLSearchParams(window.location.search).get('displayKey') || ''
  useEffect(() => {
    let active = true
    const poll = async () => { try { const response = await fetch('/api/display-state', { headers: { 'x-display-key': displayKey } }); if (response.ok && active) setDisplayState(await response.json()) } catch {} }
    poll(); const timer = window.setInterval(poll, 1500); return () => { active = false; window.clearInterval(timer) }
  }, [displayKey])
  const activeMode = displayState?.mode || mode
  const playlist = displayState?.playlistPhotoIds || []
  const orderedPlaylist = displayState?.shuffle ? [...playlist].sort((a, b) => String(a).localeCompare(String(b))) : playlist
  useEffect(() => { setSlideIndex(0) }, [displayState?.commandId, displayState?.mode])
  useEffect(() => {
    if (displayState?.mode !== 'photo' || !displayState?.activePhotoId) { setPhotoVisible(false); return undefined }
    setPhotoVisible(true)
  }, [displayState?.commandId, displayState?.mode, displayState?.activePhotoId])
  useEffect(() => {
    if (activeMode !== 'photo' || !photoVisible || !photoUrl) return undefined
    const timer = window.setTimeout(() => setPhotoVisible(false), 8000)
    return () => window.clearTimeout(timer)
  }, [activeMode, photoVisible, photoUrl])
  useEffect(() => {
    if (activeMode !== 'slideshow' || displayState?.playbackStatus !== 'playing' || orderedPlaylist.length < 2) return undefined
    const timer = window.setInterval(() => setSlideIndex(index => (index + 1) % orderedPlaylist.length), Math.max(2000, Number(displayState?.intervalMs) || 5000))
    return () => window.clearInterval(timer)
  }, [activeMode, displayState?.playbackStatus, displayState?.intervalMs, orderedPlaylist.length])
  const photoId = activeMode === 'slideshow' && orderedPlaylist.length ? orderedPlaylist[slideIndex % orderedPlaylist.length] : displayState?.activePhotoId
  useEffect(() => {
    if (!photoId || (activeMode !== 'photo' && activeMode !== 'slideshow')) { setPhotoUrl(''); return undefined }
    let cancelled = false
    fetch(`/api/display-photo?id=${encodeURIComponent(photoId)}`, { headers: { 'x-display-key': displayKey } }).then(response => response.ok ? response.blob() : Promise.reject(new Error('photo unavailable'))).then(blob => { if (!cancelled) setPhotoUrl(URL.createObjectURL(blob)) }).catch(() => { if (!cancelled) setPhotoUrl('') })
    return () => { cancelled = true }
  }, [photoId, activeMode, displayKey])
  if (activeMode === 'blackout') return <main className="display-shell display-blackout" aria-label="LED wall black screen" />
  if (activeMode === 'slideshow' && photoId && photoUrl) return <PhotoPresentation src={photoUrl} message={displayState?.activePhotoMessage} />
  if (activeMode === 'photo' && photoVisible && photoId && photoUrl) return <PhotoPresentation src={photoUrl} message={displayState?.activePhotoMessage} />
  return (
    <main className={`display-shell display-mode-${mode}`} aria-label="Cloyd and Cyrin wedding display">
      <img className="display-background" src={displayAssets.background} alt="" />
      <div className="display-ambient" aria-hidden="true" />
      <div className="display-stars" aria-hidden="true">
        {Array.from({ length: 54 }, (_, index) => {
          const x = (index * 47 + 11) % 97
          const y = (index * 71 + 17) % 91
          const size = 3 + ((index * 13) % 10)
          const duration = 9 + ((index * 7) % 11)
          const delay = (index * 1.7) % 18
          const blur = index % 3 === 0 ? .7 : index % 3 === 1 ? .2 : 0
          return <i key={index} style={{ left: `${x}%`, top: `${y}%`, '--star-size': `${size}px`, '--star-duration': `${duration}s`, '--star-delay': `${delay}s`, '--star-blur': `${blur}px` }} />
        })}
      </div>
      <div className="display-satin display-satin-top"><img src={displayAssets.satinTop} alt="" /></div>
      <div className="display-satin display-satin-bottom"><img src={displayAssets.satinBottom} alt="" /></div>
      <div className="display-leaves display-leaves-top"><MetallicArtwork src={displayAssets.leavesTop} /></div>
      <div className="display-leaves display-leaves-bottom"><MetallicArtwork src={displayAssets.leavesBottom} /></div>
      <div className="display-leaves display-leaves-right"><MetallicArtwork src={displayAssets.leavesRight} /></div>
      <div className="display-border" aria-hidden="true" />
      <section className="display-branding">
        {activeMode === 'photo' && photoVisible && photoUrl ? null : <>
          <div className="display-logo-group">
            <div className="display-monogram-wrap"><MetallicArtwork className="display-monogram" src={displayAssets.monogram} alt="C and C monogram" /></div>
          </div>
          <div className="display-text-group">
            <p className="display-names">CLOYD &amp; CYRIN</p>
            <p className="display-date">{new Intl.DateTimeFormat('en', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${weddingConfig.weddingDate}T00:00:00Z`)).toUpperCase()}</p>
            <OrnamentalDivider />
          </div>
        </>}
      </section>
    </main>
  )
}
