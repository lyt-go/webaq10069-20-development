import type { ActionResult } from '@/data/types'

// 离线工作位交接：把「生产访问资格」从一个工作位交到另一个工作位。
//
// 规则：
// - 同一个交班号只关联原工作位和接班工作位，两处实际可访问的范围分别留在办件里。
// - 一次巡查只允许一个工作位继续签发新的访问结果；签发权先归原工作位，
//   原工作位执行接手确认后转给接班工作位。
// - 接班工作位在真正冷开图册（本次交班开始后在线访问过）之前不能签发新结果。
// - 原工作位接手确认后仍可读历史与办件，但不能再用旧资格续期或签发新结果。

const STORE_KEY = 'chunk-station:handover-v1'
const ATLAS_KEY = 'chunk-station:atlas-visits'

export const TURN_STATUS = ['进行中', '已闭环', '已中止'] as const
export type TurnStatus = (typeof TURN_STATUS)[number]

export const ENTRY_STATUS = ['待接手', '已受理待冷开', '已接手', '已失效'] as const
export type HandoverEntryStatus = (typeof ENTRY_STATUS)[number]

export type AtlasVisit = {
  at: string
  station: string
  online: boolean
  path: string
}

export type HandoverEntry = {
  id: number
  registrationId: string
  path: string
  scope: string
  station: string
  status: HandoverEntryStatus
  issuedAt: string
  note: string
}

export type HandoverEvent = {
  at: string
  station: string
  action: string
  detail: string
}

export type HandoverTurn = {
  id: number
  serial: string
  owner: string
  primary: string
  secondary: string
  status: TurnStatus
  issuer: string
  startedAt: string
  closedAt: string
  secondaryArrivedAt: string
  primaryScope: string
  secondaryScope: string
  entries: HandoverEntry[]
  events: HandoverEvent[]
}

export type HandoverState = { turns: HandoverTurn[] }

function now(): string {
  return new Date().toISOString()
}

function readState(): HandoverState {
  if (typeof window === 'undefined' || !window.localStorage) return { turns: [] }
  try {
    const raw = window.localStorage.getItem(STORE_KEY)
    if (!raw) return { turns: [] }
    const parsed = JSON.parse(raw) as HandoverState
    if (!parsed || !Array.isArray(parsed.turns)) return { turns: [] }
    return parsed
  } catch {
    return { turns: [] }
  }
}

function writeState(state: HandoverState): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  window.localStorage.setItem(STORE_KEY, JSON.stringify(state))
}

export function listTurns(): HandoverTurn[] {
  return readState().turns
}

export function activeTurn(): HandoverTurn | null {
  const turns = listTurns()
  for (let i = turns.length - 1; i >= 0; i--) {
    if (turns[i].status === '进行中') return turns[i]
  }
  return null
}

export function turnBySerial(serial: string): HandoverTurn | null {
  const code = serial.trim()
  return listTurns().find((turn) => turn.serial === code) ?? null
}

export function readAtlasVisits(): AtlasVisit[] {
  if (typeof window === 'undefined' || !window.localStorage) return []
  try {
    const raw = window.localStorage.getItem(ATLAS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as AtlasVisit[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function recordAtlasVisit(station: string, online: boolean, path = '/desk.html'): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  const visits = readAtlasVisits()
  visits.push({ at: now(), station: station || '未标记', online, path })
  window.localStorage.setItem(ATLAS_KEY, JSON.stringify(visits.slice(-50)))
}

// 某个工作位在交班开始后、在线状态下真正打开过图册。
export function stationArrived(turn: HandoverTurn | null, station: string): boolean {
  if (!turn || !station) return false
  if (turn.secondaryArrivedAt && station === turn.secondary) return true
  if (station === turn.primary) return false
  if (turn.secondary && station !== turn.secondary) return false
  return readAtlasVisits().some(
    (visit) =>
      visit.online &&
      visit.at >= turn.startedAt &&
      visit.station === station &&
      (visit.path === '/desk.html' || visit.path.endsWith('desk.html')),
  )
}

// 接班工作位已由办件登记，或已经有一台非原工作位的机器真正冷开过。
export function resolvedSecondary(turn: HandoverTurn | null): string {
  if (!turn) return ''
  if (turn.secondary) return turn.secondary
  const arrival = readAtlasVisits().find(
    (visit) =>
      visit.online &&
      visit.at >= turn.startedAt &&
      visit.station &&
      visit.station !== '未标记' &&
      visit.station !== turn.primary,
  )
  return arrival?.station ?? ''
}

export function secondaryArrived(turn: HandoverTurn | null): boolean {
  if (!turn) return false
  if (turn.secondaryArrivedAt) return true
  const candidate = turn.secondary || resolvedSecondary(turn)
  return Boolean(candidate && stationArrived(turn, candidate))
}

export function canIssue(turn: HandoverTurn | null, station: string): boolean {
  if (!turn || turn.status !== '进行中') return false
  if (turn.issuer !== station) return false
  // 签发权转到接班工作位后，只有该工作位自己真正冷开过图册才能签发。
  if (station !== turn.primary && !stationArrived(turn, station)) return false
  return true
}

export function issueHolderLabel(turn: HandoverTurn | null): string {
  if (!turn) return '暂无进行中的交班'
  if (turn.status !== '进行中') return `交班 ${turn.serial} 已结束`
  if (turn.issuer === turn.primary) {
    return `当前只有原工作位 ${turn.primary} 可以签发新的访问结果`
  }
  if (turn.issuer === PENDING_SECONDARY) {
    return '原工作位已受理原邀请、交出签发权；接班工作位实际冷开图册之前，任何工作位都不能签发新的结果'
  }
  if (!stationArrived(turn, turn.issuer)) {
    return `签发权在 ${turn.issuer}，但该工作位尚未实际冷开图册；原工作位与接班工作位都不能新签`
  }
  return `当前只有接班工作位 ${turn.issuer} 可以签发新的访问结果`
}

export const PENDING_SECONDARY = '（接班工作位待接手）'

function pushEvent(turn: HandoverTurn, station: string, action: string, detail: string): void {
  turn.events.push({ at: now(), station, action, detail })
}

function findTurn(state: HandoverState, turnId: number): HandoverTurn | null {
  return state.turns.find((turn) => turn.id === turnId) ?? null
}

export function openTurn(input: {
  serial: string
  owner: string
  primary: string
  secondary?: string
  primaryScope: string
}): ActionResult {
  const serial = input.serial.trim()
  const owner = input.owner.trim()
  const primary = input.primary.trim()
  const secondary = (input.secondary ?? '').trim()
  if (!serial) return { ok: false, message: '缺少交班号' }
  if (!owner) return { ok: false, message: '缺少值班负责人' }
  if (!primary) return { ok: false, message: '缺少原工作位，无法开启交班' }
  if (secondary && secondary === primary) {
    return { ok: false, message: '原工作位和接班工作位不能是同一位' }
  }
  if (!input.primaryScope.trim()) return { ok: false, message: '缺少原工作位实际可访问范围' }

  const state = readState()
  const running = state.turns.find((turn) => turn.status === '进行中')
  if (running) {
    return {
      ok: false,
      message: `交班号 ${running.serial} 仍在进行中，一次巡查只能有一个进行中的交班`,
    }
  }
  if (state.turns.some((turn) => turn.serial === serial)) {
    return { ok: false, message: `交班号 ${serial} 已经使用过，不能重复开交班` }
  }
  const id = Math.max(0, ...state.turns.map((turn) => turn.id)) + 1
  const turn: HandoverTurn = {
    id,
    serial,
    owner,
    primary,
    secondary,
    status: '进行中',
    issuer: primary,
    startedAt: now(),
    closedAt: '',
    secondaryArrivedAt: '',
    primaryScope: input.primaryScope.trim(),
    secondaryScope: '',
    entries: [],
    events: [],
  }
  pushEvent(
    turn,
    primary,
    '开启交班',
    `交班号 ${serial}，负责人 ${owner}，原工作位 ${primary}；${secondary ? `接班工作位 ${secondary}` : '接班工作位等对方实际冷开图册后确定'}`,
  )
  state.turns.push(turn)
  writeState(state)
  return {
    ok: true,
    message: `交班 ${serial} 已开启：${primary} 保留签发权，对方需实际冷开图册后才能接手`,
  }
}

export function issueAccess(
  turnId: number,
  station: string,
  input: { registrationId: string; path: string; scope: string; note: string },
): ActionResult {
  const state = readState()
  const turn = findTurn(state, turnId)
  if (!turn) return { ok: false, message: `没有找到编号为 ${turnId} 的交班` }
  if (turn.status !== '进行中') {
    return { ok: false, message: `交班 ${turn.serial} 已结束，不能再签发访问结果` }
  }
  if (!canIssue(turn, station)) {
    if (turn.issuer === PENDING_SECONDARY) {
      return {
        ok: false,
        message: `原工作位已受理原邀请并交出签发权；第二台实际冷开图册之前，${station} 不能用旧资格续期或签发新的访问结果`,
      }
    }
    if (turn.issuer !== station) {
      return {
        ok: false,
        message: `交班 ${turn.serial} 的签发权在 ${turn.issuer}，${station} 不能再用旧资格续期或签发新的访问结果`,
      }
    }
    return {
      ok: false,
      message: `接班工作位 ${station} 尚未实际冷开图册，不能签发新的访问结果`,
    }
  }
  const registrationId = input.registrationId.trim()
  const path = input.path.trim()
  const scope = input.scope.trim()
  if (!registrationId) return { ok: false, message: '缺少登记编号' }
  if (!/^ENTR-\d{4}$/.test(registrationId)) {
    return { ok: false, message: '登记编号格式需为 ENTR-XXXX' }
  }
  if (!path.startsWith('/')) return { ok: false, message: '入口路径需以 / 开头' }
  if (!scope) return { ok: false, message: '缺少接入范围' }
  if (turn.entries.some((entry) => entry.registrationId === registrationId && entry.status !== '已失效')) {
    return { ok: false, message: `登记编号 ${registrationId} 已经在交班里使用` }
  }
  const id = Math.max(0, ...turn.entries.map((entry) => entry.id)) + 1
  const renewed = turn.entries.some((entry) => entry.station === station)
  const secondaryName = resolvedSecondary(turn) || '第二台'
  turn.entries.push({
    id,
    registrationId,
    path,
    scope,
    station,
    status: '待接手',
    issuedAt: now(),
    note: input.note.trim(),
  })
  if (station === turn.primary) {
    turn.primaryScope = scope
  } else {
    turn.secondary = station
    turn.secondaryScope = scope
  }
  const message = renewed
    ? `已按旧资格续期签发 ${registrationId}；本次续期只对 ${station} 有效，没有把 ${secondaryName} 判成已可访问`
    : `已签发 ${registrationId}；本次只对 ${station} 有效，${secondaryName} 仍需实际冷开图册才算到达`
  pushEvent(turn, station, renewed ? '续期签发' : '签发访问结果', message)
  writeState(state)
  return { ok: true, message }
}

// 原工作位执行「原邀请的接手确认」：受理后签发权移交给接班工作位，
// 原工作位不再持有旧资格。若对方尚未冷开，本次受理只进入等待状态。
export function acceptTakeover(turnId: number, station: string, entryId: number): ActionResult {
  const state = readState()
  const turn = findTurn(state, turnId)
  if (!turn) return { ok: false, message: `没有找到编号为 ${turnId} 的交班` }
  if (turn.status !== '进行中') {
    return { ok: false, message: `交班 ${turn.serial} 已结束，不能再接手` }
  }
  if (station !== turn.primary) {
    return { ok: false, message: `原邀请只能在原工作位 ${turn.primary} 执行接手确认` }
  }
  const entry = turn.entries.find((item) => item.id === entryId)
  if (!entry) return { ok: false, message: `交班 ${turn.serial} 里没有编号为 ${entryId} 的访问结果` }
  if (entry.station !== turn.primary) {
    return { ok: false, message: '这条访问结果不是原工作位签发的，不能由原工作位接手' }
  }
  if (entry.status !== '待接手') {
    return { ok: false, message: `访问结果 ${entry.registrationId} 当前是「${entry.status}」，不能重复接手` }
  }

  const successor = resolvedSecondary(turn)
  const landed = Boolean(successor && stationArrived(turn, successor))
  if (landed && successor) {
    turn.secondary = successor
    turn.secondaryArrivedAt = turn.secondaryArrivedAt || now()
    entry.status = '已接手'
    turn.issuer = successor
  } else {
    entry.status = '已受理待冷开'
    turn.issuer = successor || PENDING_SECONDARY
  }
  const message = landed
    ? `原邀请 ${entry.registrationId} 已受理并交给 ${successor}；对方已实际冷开图册，签发权已转到接班工作位，原工作位 ${turn.primary} 不能再签发新的结果`
    : `原邀请 ${entry.registrationId} 已受理；本次受理没有把第二台判成已可访问，只能等待对方实际冷开图册。原工作位 ${turn.primary} 仍可读历史，但不能用旧资格续期或签发新的结果`
  pushEvent(turn, station, '接手确认', message)
  writeState(state)
  return { ok: true, message }
}

// 接班工作位恢复网络后真正打开图册，再沿同一交班号继续确认原邀请。
export function confirmArrival(
  turnId: number,
  station: string,
  entryId: number,
  online: boolean,
): ActionResult {
  const state = readState()
  const turn = findTurn(state, turnId)
  if (!turn) return { ok: false, message: `没有找到编号为 ${turnId} 的交班` }
  if (turn.status !== '进行中') return { ok: false, message: `交班 ${turn.serial} 已结束` }
  if (station === turn.primary) {
    return { ok: false, message: `同一交班号应在接班工作位继续确认，原工作位不能代签` }
  }
  if (!online) {
    return { ok: false, message: '当前会话仍在断网状态，接班工作位要恢复网络并真正打开图册后才能确认' }
  }
  if (!stationArrived(turn, station)) {
    return { ok: false, message: `${station} 还没有实际冷开图册，不能把本次交班判成已可访问` }
  }
  if (turn.secondary && turn.secondary !== station) {
    return { ok: false, message: `交班 ${turn.serial} 已关联接班工作位 ${turn.secondary}，${station} 不能接管` }
  }
  const entry = turn.entries.find((item) => item.id === entryId)
  if (!entry) return { ok: false, message: `交班 ${turn.serial} 里没有编号为 ${entryId} 的访问结果` }
  if (entry.status !== '已受理待冷开' && entry.status !== '待接手') {
    return { ok: false, message: `访问结果 ${entry.registrationId} 当前是「${entry.status}」，不能再确认` }
  }
  entry.status = '已接手'
  turn.secondary = station
  turn.secondaryArrivedAt = turn.secondaryArrivedAt || now()
  turn.issuer = station
  turn.secondaryScope = entry.scope
  const message = `${station} 已沿交班号 ${turn.serial} 接手 ${entry.registrationId}；当前只有接班工作位可以签发新的结果`
  pushEvent(turn, station, '接班确认', message)
  writeState(state)
  return { ok: true, message }
}

export function closeTurn(turnId: number, station: string, online: boolean): ActionResult {
  const state = readState()
  const turn = findTurn(state, turnId)
  if (!turn) return { ok: false, message: `没有找到编号为 ${turnId} 的交班` }
  if (turn.status !== '进行中') return { ok: false, message: `交班 ${turn.serial} 已经结束` }
  if (!online) return { ok: false, message: '断网状态不能闭环交班，需恢复网络后由接班工作位确认' }
  if (!stationArrived(turn, station)) {
    return { ok: false, message: `${station} 还没有实际冷开图册，不能闭环` }
  }
  if (station === turn.primary) {
    return { ok: false, message: `交班 ${turn.serial} 只能由接班工作位到达后闭环` }
  }
  if (!turn.entries.some((entry) => entry.status === '已接手')) {
    return { ok: false, message: '还没有任何访问结果在接班工作位接手，不能闭环' }
  }
  turn.secondary = station
  turn.status = '已闭环'
  turn.closedAt = now()
  const message = `交班 ${turn.serial} 已由 ${station} 闭环；原工作位 ${turn.primary} 与接班工作位 ${turn.secondary} 的可访问范围分别留在办件里`
  pushEvent(turn, station, '闭环交班', message)
  writeState(state)
  return { ok: true, message }
}

export function scopesOf(turn: HandoverTurn | null): { station: string; scope: string }[] {
  if (!turn) return []
  const items: { station: string; scope: string }[] = []
  for (const entry of turn.entries) {
    const scope = entry.scope.trim()
    if (!scope) continue
    if (items.some((item) => item.station === entry.station && item.scope === scope)) continue
    items.push({ station: entry.station, scope })
  }
  return items
}

export function statusLabel(status: HandoverEntryStatus): string {
  return status
}
