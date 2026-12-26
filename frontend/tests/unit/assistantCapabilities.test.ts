import assert from 'node:assert/strict'
import test from 'node:test'
import type { VersionConnection } from '../../src/api/client.ts'
import {
  accessBadge,
  buildChecklistRows,
  buildEvidenceFacts,
  formatCapabilityDate,
  matchesVersionConnection,
  readinessBadge,
} from '../../src/features/portal/assistantCapabilities.ts'

function sampleConnection(overrides: Partial<VersionConnection> = {}): VersionConnection {
  return {
    registration: {
      environment_id: 'local-smoke',
      build_sha256: '1'.repeat(64),
      project_id: 'b04-finance',
      agent_id: 'finance-bot',
      version_id: 'v-smoke',
      source_commit: 'a'.repeat(40),
      mode: 'registration_only',
      entry_kind: 'product_local_smoke',
      local_run_available: true,
      source_path: '/api/v1/projects/b04-finance',
    },
    execution: {
      status: 'local_execution_verified',
      receipt: {
        run_id: '00000000-0000-4000-8000-000000000001',
        attempt: {
          number: 1,
          status: 'succeeded',
          started_at: '2026-12-18T09:00:00Z',
          finished_at: '2026-12-18T09:00:01Z',
        },
        result: {
          character_count: 14,
          input_sha256: '2'.repeat(64),
        },
        source_path: '/api/v1/projects/b04-finance/runs/00000000-0000-4000-8000-000000000001/record',
      },
    },
    latest_check: null,
    access: {
      role: 'member',
      can_write: true,
      can_check_connection: true,
      can_run_local_smoke: true,
      status: 'ready_to_run',
      reason: '当前成员具备项目写入权限，且此版本符合内置本机试跑条件（仅执行本机冒烟，非外部模型调用）。',
      next_step: '可发起连接核对刷新回执，或建立本机试跑草稿验证本机 Worker 回执。',
    },
    capabilities: {
      readiness: 'local_execution_verified',
      is_historical: false,
      latest_check_at: '2026-12-18T09:00:01Z',
      latest_check_source: 'local_smoke_receipt',
      items: [
        { key: 'answer', status: 'unknown', source: 'none', basis: '本机冒烟回执仅核对输入长度与摘要，尚未观测到此版本的实验回答正文。', source_path: null },
        { key: 'citation', status: 'unknown', source: 'none', basis: '尚未观测到此版本的引用依据记录，无法确认是否返回页码与原文。', source_path: null },
        { key: 'execution_steps', status: 'unknown', source: 'none', basis: '尚未采集到此版本的执行步骤事件，不能推断内部执行过程。', source_path: null },
        { key: 'timing', status: 'available', source: 'local_smoke_receipt', basis: '已记录本机冒烟 Worker 尝试起止时间（约 1000 ms；仅代表本机冒烟，非外部模型耗时）。', source_path: '/api/v1/projects/b04-finance/runs/00000000-0000-4000-8000-000000000001/record' },
        { key: 'usage', status: 'unknown', source: 'none', basis: '当前已存契约与执行证据未包含模型 Token 用量记录，未知项不作补造。', source_path: null },
        { key: 'cost', status: 'unknown', source: 'none', basis: '未采集模型用量与计费单价，费用估算未知，不作推算。', source_path: null },
        { key: 'business_receipt', status: 'available', source: 'local_smoke_receipt', basis: '已核实本机冒烟 Worker 回执（输入长度 14 字符及 SHA-256 摘要；仅代表本机冒烟执行，非外部模型或业务系统回执）。', source_path: '/api/v1/projects/b04-finance/runs/00000000-0000-4000-8000-000000000001/record' },
      ],
    },
    ...overrides,
  }
}

test('matchesVersionConnection guards against stale cross-project or cross-version payloads', () => {
  const conn = sampleConnection()
  assert.equal(matchesVersionConnection(conn, 'b04-finance', 'finance-bot', 'v-smoke'), true)
  assert.equal(matchesVersionConnection(conn, 'b04-other', 'finance-bot', 'v-smoke'), false)
  assert.equal(matchesVersionConnection(conn, 'b04-finance', 'other-bot', 'v-smoke'), false)
  assert.equal(matchesVersionConnection(conn, 'b04-finance', 'finance-bot', 'v-ready'), false)
  assert.equal(matchesVersionConnection(undefined, 'b04-finance', 'finance-bot', 'v-smoke'), false)
})

test('readonly member on local-run-available version stays explicitly restricted', () => {
  const conn = sampleConnection({
    access: {
      role: 'readonly',
      can_write: false,
      can_check_connection: false,
      can_run_local_smoke: false,
      status: 'readonly_role',
      reason: '只读成员不可写入',
      next_step: '联系管理员授权',
    },
  })
  assert.equal(readinessBadge(conn.capabilities.readiness, false).label, '已核实本机冒烟')
  assert.equal(accessBadge(conn.access, false).label, '仅可查看依据')
  assert.equal(accessBadge(conn.access, false).tone, 'warm')
  assert.equal(accessBadge(conn.access, true).label, 'View evidence only')

  const rows = buildChecklistRows(conn, false)
  const accessRow = rows.find((row) => row.id === 'access')
  assert.ok(accessRow)
  assert.equal(accessRow.weak, true)
  assert.equal(accessRow.value, '只读成员 · 仅可查看依据')
  assert.notEqual(accessRow.value, '只读成员 · 只读成员')

  const enRows = buildChecklistRows(conn, true)
  const enAccessRow = enRows.find((row) => row.id === 'access')
  assert.ok(enAccessRow)
  assert.equal(enAccessRow.value, 'Read-only member · View evidence only')
})

test('buildEvidenceFacts exposes all 7 honest capability dimensions without fabricating usage or cost', () => {
  const conn = sampleConnection()
  const zhFacts = buildEvidenceFacts(conn, false)
  const enFacts = buildEvidenceFacts(conn, true)

  const capabilityIds = ['answer', 'citation', 'execution_steps', 'timing', 'usage', 'cost', 'business_receipt']
  for (const id of capabilityIds) {
    assert.ok(zhFacts.some((item) => item.id === id), `missing zh fact ${id}`)
    assert.ok(enFacts.some((item) => item.id === id), `missing en fact ${id}`)
  }

  const usageZh = zhFacts.find((item) => item.id === 'usage')!
  const costZh = zhFacts.find((item) => item.id === 'cost')!
  assert.equal(usageZh.value, '未知')
  assert.equal(costZh.value, '未知')

  const usageEn = enFacts.find((item) => item.id === 'usage')!
  const costEn = enFacts.find((item) => item.id === 'cost')!
  assert.equal(usageEn.value, 'Unknown')
  assert.equal(costEn.value, 'Unknown')
})

test('formatCapabilityDate handles null and valid ISO strings cleanly', () => {
  assert.equal(formatCapabilityDate(null, false), '暂无检查记录')
  assert.equal(formatCapabilityDate(null, true), 'No checks yet')
  assert.match(formatCapabilityDate('2026-12-18T09:00:01Z', false), /^2026-12-18/)
})
