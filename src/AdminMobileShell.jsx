import AdminModern from './AdminModern'

export default function AdminMobileShell() {
  const go = target => { const element = document.querySelector(target); element?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  return <><AdminModern /><nav className="admin-mobile-nav" aria-label="Admin sections"><button onClick={() => go('.admin-stats')}>⌂<span>Overview</span></button><button onClick={() => go('.admin-sidebar')}>◉<span>LED Controls</span></button><button onClick={() => go('.admin-gallery-panel')}>▦<span>Gallery</span></button><button onClick={() => go('.admin-topbar')}>⚙<span>Settings</span></button></nav></>
}
