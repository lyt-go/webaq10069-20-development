/** 本标签页代表的工作位。sessionStorage 按标签页隔离，刷新后不变，新标签页另起一个。 */

const STATION_KEY = 'chunk-station:workstation'

function randomTag(): string {
  const bytes = new Uint8Array(3)
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256)
  }
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase()
}

export function currentStation(): string {
  if (typeof window === 'undefined') return 'W-LOCAL'
  try {
    const saved = window.sessionStorage.getItem(STATION_KEY)
    if (saved) return saved
    const generated = `W-${randomTag()}`
    window.sessionStorage.setItem(STATION_KEY, generated)
    return generated
  } catch {
    return 'W-LOCAL'
  }
}

export function renameCurrentStation(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) return currentStation()
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(STATION_KEY, trimmed)
    } catch {
      // 存不下时只用当前内存值
    }
  }
  return trimmed
}
