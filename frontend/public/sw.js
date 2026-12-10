/* 资源拆包站 · 离线外壳
 *
 * 目的：把已经实际访问过的页面与资源留在本机，断网后同一浏览器里的
 * 空白标签页也能冷开「现场路线图册」和「工作台」，而不是直接落到
 * 浏览器的“无法访问”页。从未访问过、或换用无痕窗口/另一份浏览器配置时
 * 没有本机缓存，仍然无法离线打开——这是刻意保留的边界。
 */

const CACHE_NAME = 'chunk-station-shell-v1'
const SHELL_ENTRIES = ['/', '/index.html', '/desk.html', '/desk.js', '/profile.js']
const MAX_WARM_RESOURCES = 160

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME)
      await Promise.allSettled(SHELL_ENTRIES.map((entry) => cache.add(entry)))
      await warmAppShell(cache)
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
      await self.clients.claim()
    })(),
  )
})

// 把页面直接引用的脚本、样式以及脚本再引用的模块一并取回本机。
// dev server 下应用是几十个模块文件，构建产物则是带哈希的 assets；
// 两种形态都用同一套引用扫描覆盖。
async function warmAppShell(cache) {
  const seen = new Set()
  const queue = []

  const enqueue = (url) => {
    if (!url || seen.size >= MAX_WARM_RESOURCES) return
    let absolute
    try {
      absolute = new URL(url, self.location.origin)
    } catch {
      return
    }
    if (absolute.origin !== self.location.origin) return
    if (absolute.pathname === '/sw.js') return
    const key = absolute.href
    if (seen.has(key)) return
    seen.add(key)
    queue.push(absolute.href)
  }

  for (const entry of SHELL_ENTRIES) enqueue(entry)

  while (queue.length && seen.size <= MAX_WARM_RESOURCES) {
    const url = queue.shift()
    let response
    try {
      response = await fetch(url, { cache: 'no-cache' })
    } catch {
      continue
    }
    if (!response.ok) continue
    try {
      await cache.put(url, response.clone())
    } catch {
      // 个别响应不可缓存时跳过
    }

    const contentType = response.headers.get('content-type') || ''
    let text = ''
    try {
      text = await response.clone().text()
    } catch {
      continue
    }
    if (contentType.includes('text/html')) {
      for (const match of text.matchAll(/(?:src|href)="([^"]+)"/g)) enqueue(match[1])
      // 构建产物是内容哈希命名；页面与脚本同目录，这里把引用到的同级文件一起取出。
      for (const match of text.matchAll(/["'](?:[\w./-]*\/)?([A-Za-z0-9_-]+-[A-Za-z0-9_]{6,}\.(?:js|css))["']/g)) {
        enqueue('/assets/' + match[1])
      }
      continue
    }
    if (!contentType.includes('javascript')) continue
    for (const match of text.matchAll(/(?:from|import)\s*(?:\()?\s*["']([^"']+)["']/g)) {
      enqueue(match[1])
    }
    for (const match of text.matchAll(/new URL\(["']([^"']+)["'],\s*import\.meta\.url\)/g)) {
      enqueue(match[1])
    }
    // 构建产物里懒加载的路径由运行时拼接，脚本中仍留着具体文件名片段。
    for (const match of text.matchAll(/["'](?:[\w./-]*\/)?([A-Za-z0-9_-]+-[A-Za-z0-9_]{6,}\.(?:js|css))["']/g)) {
      enqueue('/assets/' + match[1])
    }
  }
}

function isCacheable(response) {
  return (
    response &&
    response.ok &&
    response.status === 200 &&
    (response.type === 'basic' || response.type === 'default')
  )
}

function remember(request, response) {
  if (!isCacheable(response)) return
  const copy = response.clone()
  caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {})
}

async function fromCache(request) {
  // ignoreVary：dev server 的响应带 Vary: Origin，按请求头精确匹配会取不到。
  // ignoreSearch：同一页面地址可能带查询串（dev server 的 ?t= 等）。
  const exact = await caches.match(request, { ignoreVary: true })
  if (exact) return exact
  const url = new URL(request.url)
  return (
    (await caches.match(url.origin + url.pathname, { ignoreVary: true, ignoreSearch: true })) || null
  )
}

async function handleNavigation(event) {
  const request = event.request
  try {
    const response = await fetch(request)
    remember(request, response)
    return response
  } catch {
    const cached = await fromCache(request)
    if (cached) return cached
    const url = new URL(request.url)
    // 只有工作台的前端路由（无扩展名的路径）才回落到应用外壳；
    // /desk.html 这类已命名的页面仍要求自己那份页面真实缓存过。
    if (!url.pathname.split('/').pop()?.includes('.')) {
      const shell = await caches.match('/index.html')
      if (shell) return shell
    }
    return Response.error()
  }
}

async function handleResource(event) {
  const request = event.request
  const cached = await fromCache(request)
  if (cached) {
    // 先给本机缓存，在线时顺手更新，断网时更新失败不影响读取。
    fetch(request)
      .then((response) => remember(request, response))
      .catch(() => {})
    return cached
  }
  try {
    const response = await fetch(request)
    remember(request, response)
    return response
  } catch {
    return Response.error()
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname === '/sw.js') return

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(event))
    return
  }

  event.respondWith(handleResource(event))
})
