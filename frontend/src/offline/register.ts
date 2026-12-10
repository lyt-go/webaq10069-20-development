let bootedOnline = typeof navigator === 'undefined' ? true : navigator.onLine

export function isBootedOnline(): boolean {
  return bootedOnline
}

export function liveOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine
}

export function registerOfflineShell(): void {
  if (typeof window === 'undefined') return
  bootedOnline = navigator.onLine
  if (!('serviceWorker' in navigator)) return
  const start = () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
      // 离线能力不可用时不影响在线业务
    })
  }
  if (document.readyState === 'complete') {
    start()
  } else {
    window.addEventListener('load', start, { once: true })
  }
}