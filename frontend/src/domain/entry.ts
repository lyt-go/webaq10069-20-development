import type { EntryRow } from '@/data/types'

export const MODULE = 'entry'
export const ENTITY = '入口清单'
export const NAME = '入口清单'
export const OPERATION_TERM = "确认入口"
export const FIELDS = ["入口路径", "挂载路由", "首次加载", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["入口路径", "挂载路由", "首次加载"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"确认入口": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

const ENTRY_PATH_RE = /^\/([a-zA-Z0-9\-_/.]+)?[a-zA-Z0-9\-_/]*$/
const VALID_LOAD = ['首次加载', '预加载', '懒加载', '按需加载']

export function validate(values: Record<string, string>): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!values[field]?.trim()) {
      errors.push(field)
    }
  }
  if (values['入口路径']?.trim() && !ENTRY_PATH_RE.test(values['入口路径'].trim())) {
    errors.push('入口路径格式不合法，需以 / 开头')
  }
  if (values['首次加载']?.trim() && !VALID_LOAD.includes(values['首次加载'].trim())) {
    errors.push(`首次加载类型必须为：${VALID_LOAD.join('、')}`)
  }
  if (values['登记编号']?.trim() && !/^ENTR-\d{4}$/.test(values['登记编号'].trim())) {
    errors.push('登记编号格式需为 ENTR-XXXX')
  }
  return errors
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function domainSnapshot(rows: EntryRow[]) {
  const byStatus = Object.fromEntries(
    STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
  )
  const loadTypes = new Set(rows.map(r => String(r['首次加载'] ?? '')))
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus,
    uniqueRoutes: new Set(rows.map(r => String(r['挂载路由'] ?? ''))).size,
    loadTypes: [...loadTypes],
  }
}

// 按加载类型分组统计
export function entriesByLoadType(rows: EntryRow[]): Record<string, number> {
  const dist: Record<string, number> = {}
  for (const row of rows) {
    const load = String(row['首次加载'] ?? '未指定')
    dist[load] = (dist[load] || 0) + 1
  }
  return dist
}

// 提取所有唯一路由
export function uniqueRoutes(rows: EntryRow[]): string[] {
  return [...new Set(rows.map(r => String(r['挂载路由'] ?? '')))]
}

// 检查入口路径是否存在重复
export function findDuplicateEntries(rows: EntryRow[]): string[] {
  const seen = new Map<string, number>()
  const dupes: string[] = []
  for (const row of rows) {
    const path = String(row['入口路径'] ?? '')
    const cnt = (seen.get(path) || 0) + 1
    seen.set(path, cnt)
    if (cnt === 2) dupes.push(path)
  }
  return dupes
}

// 按路由前缀分组
export function entriesByRoutePrefix(rows: EntryRow[]): Record<string, number> {
  const dist: Record<string, number> = {}
  for (const row of rows) {
    const route = String(row['挂载路由'] ?? '')
    const prefix = route.split('/').slice(0, 2).join('/') || '/'
    dist[prefix] = (dist[prefix] || 0) + 1
  }
  return dist
}

// 统计各版本入口数
export function entriesByVersion(rows: EntryRow[]): Record<string, number> {
  const dist: Record<string, number> = {}
  for (const row of rows) {
    const version = String(row['生效版本'] ?? '未知')
    dist[version] = (dist[version] || 0) + 1
  }
  return dist
}

// 跨模块：检查入口路径是否在 module 中被引用
export function checkEntryModuleRelation(entryPath: string, moduleRows: EntryRow[]): boolean {
  return moduleRows.some(r => {
    const modulePath = String(r['模块路径'] ?? '')
    return modulePath.includes(entryPath.replace(/^\//, ''))
  })
}
