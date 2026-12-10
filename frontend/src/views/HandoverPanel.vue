<script setup lang="ts">
import { computed, ref } from 'vue'

import { listRows } from '@/data/local-store'
import { currentStation, renameCurrentStation } from '@/data/station'
import {
  acceptTakeover,
  activeTurn,
  canIssue,
  closeTurn,
  confirmArrival,
  issueAccess,
  issueHolderLabel,
  listTurns,
  openTurn,
  readAtlasVisits,
  resolvedSecondary,
  scopesOf,
  secondaryArrived,
  turnBySerial,
} from '@/domain/handover'

const ONLINE_TICK_MS = 2000

const station = ref(currentStation())
const stationDraft = ref('')
const tick = ref(0)
const message = ref('')
const messageOk = ref(true)
const serialLookup = ref('')
const selectedTurnId = ref<number | null>(null)

const openForm = ref({
  serial: '',
  owner: '',
  primary: '',
  secondary: '',
  primaryScope: '',
})

const issueForm = ref({
  registrationId: '',
  path: '',
  scope: '',
  note: '',
})

const takeoverEntryId = ref('')
const confirmEntryId = ref('')

setInterval(() => {
  tick.value += 1
}, ONLINE_TICK_MS)

if (typeof window !== 'undefined') {
  window.addEventListener('storage', () => {
    tick.value += 1
  })
}

const online = computed(() => {
  void tick.value
  return typeof navigator === 'undefined' ? true : navigator.onLine
})

const turns = computed(() => {
  void tick.value
  return listTurns()
})

const turn = computed(() => {
  void tick.value
  if (selectedTurnId.value !== null) {
    return turns.value.find((item) => item.id === selectedTurnId.value) ?? null
  }
  return activeTurn()
})

const arrived = computed(() => secondaryArrived(turn.value))

const holderLabel = computed(() => issueHolderLabel(turn.value))

const secondaryName = computed(() => resolvedSecondary(turn.value))

const canIssueNow = computed(() => canIssue(turn.value, station.value))

const scopes = computed(() => scopesOf(turn.value))

const atlasVisits = computed(() => readAtlasVisits().slice(-6).reverse())

const entryRows = computed(() => {
  void tick.value
  return listRows('entry')
})

const waitingOnly = computed(() => {
  void tick.value
  return turn.value
    ? turn.value.entries.filter((entry) => entry.status === '已受理待冷开' || entry.status === '待接手')
    : []
})

const takeoverCandidates = computed(() =>
  turn.value ? turn.value.entries.filter((entry) => entry.status === '待接手') : [],
)

function notify(result: { ok: boolean; message: string }) {
  messageOk.value = result.ok
  message.value = result.message
  // 动作直接读写 localStorage，用 tick 让计算属性重新取值
  tick.value += 1
}

function connectStation() {
  station.value = renameCurrentStation(stationDraft.value)
  stationDraft.value = ''
  messageOk.value = true
  message.value = `本标签页登记为工作位 ${station.value}`
}

function startTurn() {
  const result = openTurn(openForm.value)
  notify(result)
  if (result.ok) selectedTurnId.value = null
}

function lookupSerial() {
  const found = turnBySerial(serialLookup.value)
  if (!found) {
    messageOk.value = false
    message.value = `没有找到交班号 ${serialLookup.value.trim()}`
    return
  }
  selectedTurnId.value = found.id
}

function issue() {
  if (!turn.value) {
    notify({ ok: false, message: '当前没有可办理的交班' })
    return
  }
  // 按钮禁用只拦正常点击；强行提交时仍走同一条业务规则并给出回执
  notify(issueAccess(turn.value.id, station.value, issueForm.value))
}

function takeover() {
  if (!turn.value) {
    notify({ ok: false, message: '当前没有可办理的交班' })
    return
  }
  const entryId = Number(takeoverEntryId.value)
  if (!takeoverEntryId.value.trim() || Number.isNaN(entryId)) {
    notify({ ok: false, message: '请填写要接手确认的访问结果编号' })
    return
  }
  const result = acceptTakeover(turn.value.id, station.value, entryId)
  notify(result)
  if (result.ok) takeoverEntryId.value = ''
}

function confirmOnSecondary() {
  if (!turn.value) {
    notify({ ok: false, message: '当前没有可办理的交班' })
    return
  }
  const entryId = Number(confirmEntryId.value)
  if (!confirmEntryId.value.trim() || Number.isNaN(entryId)) {
    notify({ ok: false, message: '请填写要沿交班号继续确认的访问结果编号' })
    return
  }
  const result = confirmArrival(turn.value.id, station.value, entryId, online.value)
  notify(result)
  if (result.ok) confirmEntryId.value = ''
}

function finishTurn() {
  if (!turn.value) {
    notify({ ok: false, message: '当前没有可办理的交班' })
    return
  }
  notify(closeTurn(turn.value.id, station.value, online.value))
}

function pickEntry(id: number) {
  takeoverEntryId.value = String(id)
  confirmEntryId.value = String(id)
}

function fillFromEntryRow(row: Record<string, string | number | boolean>) {
  issueForm.value.registrationId = String(row['登记编号'] ?? '')
  issueForm.value.path = String(row['入口路径'] ?? '')
  issueForm.value.scope = String(row['附注'] ?? '')
  issueForm.value.note = `入口清单 ${String(row['登记编号'] ?? '')}`
}
</script>

<template>
  <details class="handover-panel" open>
    <summary>离线工作位交接</summary>
    <p class="handover-hint">
      一次巡查只允许一个工作位继续签发新的访问结果。原工作位和接班工作位都由同一位值班负责人管理，
      两处实际可访问的范围分别留在办件里。
    </p>

    <div class="handover-bar">
      <label class="handover-field">
        <span>本标签页工作位</span>
        <strong data-testid="handover-station">{{ station }}</strong>
      </label>
      <label class="handover-field">
        <span>登记为</span>
        <input v-model="stationDraft" data-testid="handover-station-input" placeholder="例如 北岭-02" />
      </label>
      <button class="btn" type="button" data-testid="handover-station-connect" @click="connectStation">
        登记工作位
      </button>
      <label class="handover-field">
        <span>交班号</span>
        <input v-model="serialLookup" data-testid="handover-serial-lookup" placeholder="按同号继续确认" />
      </label>
      <button class="btn" type="button" data-testid="handover-serial-lookup-btn" @click="lookupSerial">
        按同号办理
      </button>
      <span class="handover-net" data-testid="handover-net">{{ online ? '网络在线' : '断网中' }}</span>
    </div>

    <div
      v-if="message"
      class="handover-message"
      :class="messageOk ? 'ok' : 'bad'"
      data-testid="handover-message"
    >
      {{ message }}
    </div>

    <h4>一、开启交班</h4>
    <form class="handover-form" @submit.prevent="startTurn">
      <label class="handover-field">
        <span>交班号</span>
        <input v-model="openForm.serial" data-testid="handover-open-serial" />
      </label>
      <label class="handover-field">
        <span>值班负责人</span>
        <input v-model="openForm.owner" data-testid="handover-open-owner" />
      </label>
      <label class="handover-field">
        <span>原工作位</span>
        <input v-model="openForm.primary" data-testid="handover-open-primary" />
      </label>
      <label class="handover-field">
        <span>接班工作位（可留空）</span>
        <input v-model="openForm.secondary" data-testid="handover-open-secondary" />
      </label>
      <label class="handover-field">
        <span>原工作位实际可访问范围</span>
        <input v-model="openForm.primaryScope" data-testid="handover-open-primary-scope" />
      </label>
      <button class="btn primary" type="submit" data-testid="handover-open-submit">开启交班</button>
    </form>

    <div v-if="turn" class="handover-turn" data-testid="handover-turn" :data-turn-status="turn.status">
      <p class="handover-turn-head">
        <strong data-testid="handover-turn-serial">{{ turn.serial }}</strong>
        <span>负责人 {{ turn.owner }}</span>
        <span>原工作位 {{ turn.primary }}</span>
        <span>接班工作位 {{ secondaryName || '（待冷开确定）' }}</span>
        <span>状态 {{ turn.status }}</span>
      </p>
      <p class="handover-holder" data-testid="handover-holder">{{ holderLabel }}</p>
      <p class="handover-arrival" data-testid="handover-arrival">
        接班工作位{{ secondaryName ? ` ${secondaryName} ` : '' }}{{ arrived ? '已经' : '尚未' }}实际冷开图册
      </p>

      <h4>二、原工作位：接手原邀请（之后只能读历史）</h4>
      <div class="handover-actions">
        <label class="handover-field">
          <span>访问结果编号</span>
          <input v-model="takeoverEntryId" data-testid="handover-takeover-entry" />
        </label>
        <button class="btn" type="button" data-testid="handover-takeover" @click="takeover">
          接手确认
        </button>
        <span v-if="takeoverCandidates.length" class="handover-hint">
          待接手的编号：{{ takeoverCandidates.map((entry) => entry.id).join('、') }}
        </span>
      </div>

      <h4>三、签发新的访问结果（一次只允许一个工作位签发）</h4>
      <form class="handover-form" @submit.prevent="issue" novalidate>
        <label class="handover-field">
          <span>登记编号</span>
          <input v-model="issueForm.registrationId" data-testid="handover-issue-registration" />
        </label>
        <label class="handover-field">
          <span>入口路径</span>
          <input v-model="issueForm.path" data-testid="handover-issue-path" />
        </label>
        <label class="handover-field">
          <span>接入范围</span>
          <input v-model="issueForm.scope" data-testid="handover-issue-scope" />
        </label>
        <label class="handover-field">
          <span>附注</span>
          <input v-model="issueForm.note" data-testid="handover-issue-note" />
        </label>
        <button class="btn primary" type="submit" data-testid="handover-issue-submit" :disabled="!canIssueNow">
          签发访问结果
        </button>
      </form>
      <p v-if="!canIssueNow" class="handover-hint" data-testid="handover-issue-blocked">{{ holderLabel }}</p>
      <div class="handover-candidates">
        <strong>从入口清单带出</strong>
        <button
          v-for="row in entryRows"
          :key="String(row.id)"
          class="link"
          type="button"
          :data-testid="`handover-fill-${row.id}`"
          @click="fillFromEntryRow(row)"
        >
          {{ row['登记编号'] }} {{ row['入口路径'] }}
        </button>
      </div>

      <h4>四、接班工作位：恢复网络后沿同一交班号继续确认</h4>
      <div class="handover-actions">
        <label class="handover-field">
          <span>访问结果编号</span>
          <input v-model="confirmEntryId" data-testid="handover-confirm-entry" />
        </label>
        <button class="btn" type="button" data-testid="handover-confirm" @click="confirmOnSecondary">
          继续确认
        </button>
        <button class="btn ghost" type="button" data-testid="handover-close" @click="finishTurn">
          闭环交班
        </button>
      </div>

      <table v-if="turn.entries.length" class="data-table handover-table" data-testid="handover-entries">
        <thead>
          <tr>
            <th>编号</th>
            <th>登记编号</th>
            <th>入口路径</th>
            <th>接入范围</th>
            <th>签发工作位</th>
            <th>状态</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="entry in turn.entries" :key="entry.id" :data-testid="`handover-entry-${entry.id}`">
            <td>{{ entry.id }}</td>
            <td>{{ entry.registrationId }}</td>
            <td>{{ entry.path }}</td>
            <td>{{ entry.scope }}</td>
            <td>{{ entry.station }}</td>
            <td>{{ entry.status }}</td>
            <td><button class="link" type="button" @click="pickEntry(entry.id)">带出编号</button></td>
          </tr>
        </tbody>
      </table>

      <div class="handover-scopes" data-testid="handover-scopes">
        <strong>办件里保留的两处可访问范围</strong>
        <ul>
          <li data-testid="handover-scope-primary">原工作位 {{ turn.primary }}：{{ turn.primaryScope || '—' }}</li>
          <li data-testid="handover-scope-secondary">接班工作位 {{ secondaryName || '（待冷开确定）' }}：{{ turn.secondaryScope || '—' }}</li>
        </ul>
        <ul>
          <li v-for="(item, index) in scopes" :key="index" data-testid="handover-scope-item">
            {{ item.station }} 实际签发：{{ item.scope }}
          </li>
        </ul>
      </div>

      <div class="handover-events" data-testid="handover-events">
        <strong>交接记录</strong>
        <ul>
          <li v-for="(event, index) in turn.events" :key="index">
            <span>{{ event.at }}</span> · {{ event.station }} · {{ event.action }}：{{ event.detail }}
          </li>
        </ul>
      </div>
    </div>

    <div class="handover-turns">
      <strong>历史交班</strong>
      <ul>
        <li v-for="item in turns" :key="item.id">
          <button class="link" type="button" @click="selectedTurnId = item.id">
            {{ item.serial }} · {{ item.status }} · {{ item.primary }} → {{ item.secondary || '待接手' }}
          </button>
        </li>
        <li v-if="!turns.length">暂无交班记录</li>
      </ul>
    </div>

    <div class="handover-visits">
      <strong>图册实际访问记录</strong>
      <ul>
        <li v-for="(visit, index) in atlasVisits" :key="index">
          {{ visit.at }} · {{ visit.station }} · {{ visit.online ? '在线' : '断网' }}
        </li>
        <li v-if="!atlasVisits.length">本浏览器还没有记录到图册访问</li>
      </ul>
    </div>

    <p
      v-if="waitingOnly.length && !arrived"
      class="handover-hint"
      data-testid="handover-waiting"
    >
      本次受理后只能等待对方实际冷开图册；{{ turn?.primary }} 仍可读历史，但不能再签新的结果。
    </p>
  </details>
</template>
