import { expect, test, type Page } from '@playwright/test'
import type { ProjectDetail, VersionConnection } from '../../src/api/client'

const PROJECT_ID = 'b04-finance'
const SECOND_PROJECT_ID = 'b04-empty'

const WRITER_USER = {
  authenticated: true,
  user: {
    id: '00000000-0000-4000-8000-000000000101',
    subject: 'b04-writer',
    email: 'b04-writer@example.test',
    display_name: '项目成员甲',
  },
}

const READONLY_USER = {
  authenticated: true,
  user: {
    id: '00000000-0000-4000-8000-000000000102',
    subject: 'b04-readonly',
    email: 'b04-readonly@example.test',
    display_name: '只读成员乙',
  },
}

const PROJECT_DETAIL: ProjectDetail = {
  id: PROJECT_ID,
  name: '财报问答项目',
  environments: [{ id: 'local-smoke', name: '本机验证环境' }],
  agents: [{ id: 'finance-bot', name: '财报问答助手', framework: 'Python' }],
  versions: [
    {
      id: 'v-smoke',
      name: 'v1.3 · 已核实本机冒烟',
      agent_id: 'finance-bot',
      environment_id: 'local-smoke',
      source_commit: 'a'.repeat(40),
      build_sha256: '1'.repeat(64),
      mode: 'registration_only',
      model_ref: 'local:smoke',
      prompt_ref: 'local:smoke',
      tool_ref: 'local:smoke',
      source_ref: 'local:smoke',
      local_run_available: true,
    },
    {
      id: 'v-hist',
      name: 'v1.2 · 历史导入带证据',
      agent_id: 'finance-bot',
      environment_id: 'local-smoke',
      source_commit: 'b'.repeat(40),
      build_sha256: '2'.repeat(64),
      mode: 'historical',
      model_ref: 'local:hist',
      prompt_ref: 'local:hist',
      tool_ref: 'local:hist',
      source_ref: 'local:hist',
    },
    {
      id: 'v-ext',
      name: 'v1.1 · 外部黑盒入口',
      agent_id: 'finance-bot',
      environment_id: 'local-smoke',
      source_commit: 'c'.repeat(40),
      build_sha256: '3'.repeat(64),
      mode: 'registration_only',
      model_ref: 'external:blackbox',
      prompt_ref: 'external:blackbox',
      tool_ref: 'external:blackbox',
      source_ref: 'external:blackbox',
    },
  ],
}

const EMPTY_PROJECT_DETAIL: ProjectDetail = {
  id: SECOND_PROJECT_ID,
  name: '空版本项目',
  environments: [],
  agents: [],
  versions: [],
}

function makeConnection(
  versionId: 'v-smoke' | 'v-hist' | 'v-ext',
  role: 'member' | 'readonly',
): VersionConnection {
  const canWrite = role === 'member'
  if (versionId === 'v-smoke') {
    return {
      registration: {
        environment_id: 'local-smoke',
        build_sha256: '1'.repeat(64),
        project_id: PROJECT_ID,
        agent_id: 'finance-bot',
        version_id: 'v-smoke',
        source_commit: 'a'.repeat(40),
        mode: 'registration_only',
        entry_kind: 'product_local_smoke',
        local_run_available: true,
        source_path: `/api/v1/projects/${PROJECT_ID}`,
      },
      execution: {
        status: 'local_execution_verified',
        receipt: {
          run_id: '00000000-0000-4000-8000-000000000901',
          attempt: {
            number: 1,
            status: 'succeeded',
            started_at: '2026-12-18T09:00:00Z',
            finished_at: '2026-12-18T09:00:01Z',
          },
          result: { character_count: 14, input_sha256: '9'.repeat(64) },
          source_path: `/api/v1/projects/${PROJECT_ID}/runs/00000000-0000-4000-8000-000000000901/record`,
        },
      },
      latest_check: null,
      access: {
        role,
        can_write: canWrite,
        can_check_connection: canWrite,
        can_run_local_smoke: canWrite,
        status: canWrite ? 'ready_to_run' : 'readonly_role',
        reason: canWrite
          ? '当前成员具备项目写入权限，且此版本符合内置本机试跑条件（仅执行本机冒烟，非外部模型调用）。'
          : '当前项目成员角色为只读，可查看版本清单、能力依据与历史记录，不能发起连接核对或本机试跑。',
        next_step: canWrite
          ? '可发起连接核对刷新回执，或建立本机试跑草稿验证本机 Worker 回执。'
          : '可先复查已有依据或使用免配置「检查已有回答」；如需发起检查或试跑，请联系项目管理员授予成员写入权限。',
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
          { key: 'timing', status: 'available', source: 'local_smoke_receipt', basis: '已记录本机冒烟 Worker 尝试起止时间（约 1000 ms；仅代表本机冒烟，非外部模型耗时）。', source_path: `/api/v1/projects/${PROJECT_ID}/runs/00000000-0000-4000-8000-000000000901/record` },
          { key: 'usage', status: 'unknown', source: 'none', basis: '当前已存契约与执行证据未包含模型 Token 用量记录，未知项不作补造。', source_path: null },
          { key: 'cost', status: 'unknown', source: 'none', basis: '未采集模型用量与计费单价，费用估算未知，不作推算。', source_path: null },
          { key: 'business_receipt', status: 'available', source: 'local_smoke_receipt', basis: '已核实本机冒烟 Worker 回执（输入长度 14 字符及 SHA-256 摘要；仅代表本机冒烟执行，非外部模型或业务系统回执）。', source_path: `/api/v1/projects/${PROJECT_ID}/runs/00000000-0000-4000-8000-000000000901/record` },
        ],
      },
    }
  }
  if (versionId === 'v-hist') {
    return {
      registration: {
        environment_id: 'local-smoke',
        build_sha256: '2'.repeat(64),
        project_id: PROJECT_ID,
        agent_id: 'finance-bot',
        version_id: 'v-hist',
        source_commit: 'b'.repeat(40),
        mode: 'historical',
        entry_kind: 'product_local_smoke',
        local_run_available: false,
        source_path: `/api/v1/projects/${PROJECT_ID}`,
      },
      execution: { status: 'insufficient_evidence', receipt: null },
      latest_check: null,
      access: {
        role,
        can_write: canWrite,
        can_check_connection: canWrite,
        can_run_local_smoke: false,
        status: canWrite ? 'historical_only' : 'readonly_role',
        reason: canWrite
          ? '此版本登记为历史/导入查看模式，仅用于复查已有输出与证据，不发起新的本机试跑。'
          : '当前项目成员角色为只读，可查看版本清单、能力依据与历史记录，不能发起连接核对或本机试跑。',
        next_step: '可查看已有实验对比与历史回答。',
      },
      capabilities: {
        readiness: 'import_only',
        is_historical: true,
        latest_check_at: null,
        latest_check_source: 'none',
        items: [
          { key: 'answer', status: 'available', source: 'experiment_output', basis: '已在同构建冻结实验中观测到 1 条回答输出记录。', source_path: `/api/v1/projects/${PROJECT_ID}/experiments/00000000-0000-4000-8000-000000000801` },
          { key: 'citation', status: 'available', source: 'experiment_output', basis: '在 1 条同构建实验回答中，有 1 条包含来源页码引用。', source_path: `/api/v1/projects/${PROJECT_ID}/experiments/00000000-0000-4000-8000-000000000801` },
          { key: 'execution_steps', status: 'available', source: 'attempt_evidence', basis: '已采集 1 条有效执行步骤证据（最近一次含 2 个步骤，采集来源 sdk-local）。', source_path: `/api/v1/projects/${PROJECT_ID}/experiments/00000000-0000-4000-8000-000000000801` },
          { key: 'timing', status: 'available', source: 'attempt_evidence', basis: '已从执行步骤证据观测耗时（最近一次累计 460 ms，共 2 步）。', source_path: `/api/v1/projects/${PROJECT_ID}/experiments/00000000-0000-4000-8000-000000000801` },
          { key: 'usage', status: 'unknown', source: 'none', basis: '当前已存契约与执行证据未包含模型 Token 用量记录，未知项不作补造。', source_path: null },
          { key: 'cost', status: 'unknown', source: 'none', basis: '未采集模型用量与计费单价，费用估算未知，不作推算。', source_path: null },
          { key: 'business_receipt', status: 'unavailable', source: 'registration', basis: '此版本仅用于复查导入或历史输出，不发起新调用，无本机或外部运行回执。', source_path: `/api/v1/projects/${PROJECT_ID}` },
        ],
      },
    }
  }
  return {
    registration: {
      environment_id: 'local-smoke',
      build_sha256: '3'.repeat(64),
      project_id: PROJECT_ID,
      agent_id: 'finance-bot',
      version_id: 'v-ext',
      source_commit: 'c'.repeat(40),
      mode: 'registration_only',
      entry_kind: 'unknown_or_external',
      local_run_available: false,
      source_path: `/api/v1/projects/${PROJECT_ID}`,
    },
    execution: { status: 'insufficient_evidence', receipt: null },
    latest_check: null,
    access: {
      role,
      can_write: canWrite,
      can_check_connection: canWrite,
      can_run_local_smoke: false,
      status: canWrite ? 'unsupported_version' : 'readonly_role',
      reason: '此版本登记为外部或未知入口，本阶段尚未接通外部真实调用，不能从工作台发起试跑。',
      next_step: '可记录连接检查结果，或先在「检查已有回答」中核对已有输出。',
    },
    capabilities: {
      readiness: 'unsupported_entry',
      is_historical: false,
      latest_check_at: null,
      latest_check_source: 'none',
      items: [
        { key: 'answer', status: 'unknown', source: 'none', basis: '尚未观测到此版本的真实回答输出记录。', source_path: null },
        { key: 'citation', status: 'unknown', source: 'none', basis: '尚未观测到此版本的引用依据记录，无法确认是否返回页码与原文。', source_path: null },
        { key: 'execution_steps', status: 'unknown', source: 'none', basis: '外部或黑盒入口未采集内部步骤事件，不能推断检索、重排或生成环节。', source_path: null },
        { key: 'timing', status: 'unknown', source: 'none', basis: '尚未观测到本机冒烟或步骤级耗时记录。', source_path: null },
        { key: 'usage', status: 'unknown', source: 'none', basis: '当前已存契约与执行证据未包含模型 Token 用量记录，未知项不作补造。', source_path: null },
        { key: 'cost', status: 'unknown', source: 'none', basis: '未采集模型用量与计费单价，费用估算未知，不作推算。', source_path: null },
        { key: 'business_receipt', status: 'unknown', source: 'registration', basis: '登记为外部或未知入口，尚未接入真实外部调用，暂无业务回执。', source_path: `/api/v1/projects/${PROJECT_ID}` },
      ],
    },
  }
}

async function mockAuthAndProjects(page: Page, opts: {
  role: 'member' | 'readonly' | 'anonymous'
  revoked?: () => boolean
  delaySmokeMs?: number
  failConnectionOnce?: boolean
}) {
  let failedOnce = false
  await page.route('**/api/v1/auth/me', async (route) => {
    const body = opts.role === 'anonymous'
      ? { authenticated: false, user: null }
      : opts.role === 'member' ? WRITER_USER : READONLY_USER
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
  })
  await page.route('**/api/v1/projects', async (route) => {
    if (opts.role === 'anonymous') {
      await route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ detail: '请登录' }) })
      return
    }
    const list = opts.revoked?.()
      ? [{ id: SECOND_PROJECT_ID, name: '空版本项目' }]
      : [
          { id: PROJECT_ID, name: '财报问答项目' },
          { id: SECOND_PROJECT_ID, name: '空版本项目' },
        ]
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(list) })
  })
  await page.route(`**/api/v1/projects/${PROJECT_ID}`, async (route) => {
    if (opts.revoked?.()) {
      await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ detail: '项目不存在或无权访问' }) })
      return
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(PROJECT_DETAIL) })
  })
  await page.route(`**/api/v1/projects/${SECOND_PROJECT_ID}`, async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(EMPTY_PROJECT_DETAIL) })
  })
  await page.route(`**/api/v1/projects/${PROJECT_ID}/agents/finance-bot/versions/*/connection`, async (route) => {
    if (opts.revoked?.()) {
      await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ detail: 'Agent 版本不存在或无权访问' }) })
      return
    }
    const url = route.request().url()
    const match = /\/versions\/([^/]+)\/connection/.exec(url)
    const version = (match?.[1] ?? 'v-smoke') as 'v-smoke' | 'v-hist' | 'v-ext'
    if (opts.failConnectionOnce && !failedOnce) {
      failedOnce = true
      await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: '服务暂不可用' }) })
      return
    }
    if (version === 'v-smoke' && opts.delaySmokeMs) {
      await new Promise((resolve) => setTimeout(resolve, opts.delaySmokeMs))
    }
    const role = opts.role === 'readonly' ? 'readonly' : 'member'
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(makeConnection(version, role)),
    })
  })
  await page.route(`**/api/v1/projects/${PROJECT_ID}/agents/finance-bot/versions/*/connection-checks`, async (route) => {
    if (opts.role === 'readonly') {
      await route.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({ code: 'FORBIDDEN_READONLY_ROLE', detail: '当前项目成员角色为只读，无权执行写入操作' }),
      })
      return
    }
    const body = route.request().postDataJSON()
    const base = makeConnection('v-smoke', 'member')
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id: body.id,
        checked_at: '2026-12-18T09:10:00Z',
        input: { environment_id: body.environment_id, build_sha256: body.build_sha256 },
        registration: base.registration,
        receipt: {
          result: 'local_execution_verified',
          detail: '已核对同版本的本机 Worker 冒烟执行回执。',
          execution: base.execution,
        },
      }),
    })
  })
}

test('entry from catalog to P06 checklist & 7-item evidence modal without prototype demo switches', async ({ page }) => {
  await mockAuthAndProjects(page, { role: 'member' })
  await page.goto(`/portal/catalog?project=${PROJECT_ID}`)
  const registryLink = page.getByLabel('财报问答项目 Agent 版本').getByRole('link', { name: '助手管理', exact: true })
  await expect(registryLink).toBeVisible()
  await registryLink.click()

  await expect(page).toHaveURL(new RegExp(`/portal/projects/${PROJECT_ID}/assistants$`))
  await expect(page.getByRole('heading', { name: '助手管理', level: 1 })).toBeVisible()
  await expect(page.getByRole('heading', { name: '可以评测什么', level: 2 })).toBeVisible()

  // Must NOT contain prototype demo toggles, fake roles, or FIN-04 demo receipts
  const text = await page.locator('.p06-hub').innerText()
  expect(text).not.toContain('预览视角')
  expect(text).not.toContain('模拟状态')
  expect(text).not.toContain('本地模拟')
  expect(text).not.toContain('FIN-04')

  // Open evidence modal with keyboard and verify all 7 dimensions honestly rendered
  const evidenceBtn = page.getByRole('button', { name: '查看依据' })
  await evidenceBtn.focus()
  await page.keyboard.press('Enter')
  const dialog = page.locator('dialog[open]')
  await expect(dialog).toBeVisible()
  const modalText = await dialog.innerText()
  for (const label of ['回答内容', '引用依据', '执行过程', '执行耗时', '模型用量', '费用估算', '业务与冒烟回执']) {
    expect(modalText).toContain(label)
  }
  expect(modalText).toContain('未知项不作补造')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()

  // Switch to historical version and verify answer/citation/steps available while usage/cost remain unknown
  await page.getByRole('button', { name: /v-hist/ }).click()
  await expect(page).toHaveURL(new RegExp(`/portal/projects/${PROJECT_ID}/assistants/finance-bot/v-hist$`))
  await expect(page.locator('.p06-scope')).toContainText('已有回答与引用')
  await expect(page.locator('.p06-scope')).toContainText('已采集步骤证据')
  await expect(page.locator('.p06-scope')).toContainText('未知（未采集）')
})

test('readonly member sees amber banner and cannot trigger checks or smoke runs even on local-run-available version', async ({ page }) => {
  await mockAuthAndProjects(page, { role: 'readonly' })
  await page.goto(`/portal/projects/${PROJECT_ID}/assistants/finance-bot/v-smoke`)
  await expect(page.locator('.p06-read-banner')).toBeVisible()
  await expect(page.locator('.p06-read-banner')).toContainText('只读成员')
  await expect(page.getByRole('button', { name: '核对连接与回执' })).toBeDisabled()
  await expect(page.getByRole('button', { name: '只读角色不可试跑' })).toBeDisabled()
})

test('stale late-arriving response for v-smoke does not overwrite newly selected v-ext', async ({ page }) => {
  await mockAuthAndProjects(page, { role: 'member', delaySmokeMs: 450 })
  await page.goto(`/portal/projects/${PROJECT_ID}/assistants/finance-bot/v-smoke`)
  // Immediately switch to v-ext while v-smoke /connection is still in flight
  await page.getByRole('button', { name: /v-ext/ }).click()
  await expect(page.locator('.p06-scope')).toContainText('外部/未知入口')
  // Wait beyond delayed v-smoke response and assert v-ext stays cleanly displayed
  await page.waitForTimeout(650)
  await expect(page).toHaveURL(new RegExp(`/assistants/finance-bot/v-ext$`))
  await expect(page.locator('.p06-scope')).toContainText('外部/未知入口')
  await expect(page.locator('.p06-scope')).not.toContainText('已核实本机冒烟')
})

test('empty versions, invalid version URL, and 503 failure with retry recovery', async ({ page }) => {
  await mockAuthAndProjects(page, { role: 'member', failConnectionOnce: true })

  // Empty project
  await page.goto(`/portal/projects/${SECOND_PROJECT_ID}/assistants`)
  await expect(page.getByRole('heading', { name: '暂无已登记助手版本' })).toBeVisible()

  // Invalid / cross-project version
  await page.goto(`/portal/projects/${PROJECT_ID}/assistants/finance-bot/v-does-not-exist`)
  await expect(page.getByRole('heading', { name: '此项目下没有该助手版本' })).toBeVisible()

  // 503 error on first load, then clean retry recovery
  await page.goto(`/portal/projects/${PROJECT_ID}/assistants/finance-bot/v-smoke`)
  await expect(page.getByRole('heading', { name: '能力与权限核对读取失败' })).toBeVisible()
  await page.getByRole('button', { name: '重试读取' }).click()
  await expect(page.getByRole('heading', { name: '可以评测什么', level: 2 })).toBeVisible()
})

test('mid-session revocation closes open evidence modal and hides project data', async ({ page }) => {
  let isRevoked = false
  await mockAuthAndProjects(page, { role: 'member', revoked: () => isRevoked })
  await page.goto(`/portal/projects/${PROJECT_ID}/assistants/finance-bot/v-smoke`)
  await page.getByRole('button', { name: '查看依据' }).click()
  await expect(page.locator('dialog[open]')).toBeVisible()

  isRevoked = true
  // Trigger visibility/focus recheck handled by useWorkspaceProjects
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.locator('dialog[open]')).toBeHidden()
  await expect(page.getByText('项目不存在或无权访问。')).toBeVisible()
})

test('bilingual ?lang=en scoping, 360x800 narrow layout, reduced motion, anonymous gate, and B02 intact', async ({ page }) => {
  await mockAuthAndProjects(page, { role: 'member' })
  await page.setViewportSize({ width: 360, height: 800 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`/portal/projects/${PROJECT_ID}/assistants/finance-bot/v-smoke?lang=en`)

  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  const toolbar = page.locator('.workspace-top')
  await expect(toolbar).toHaveAttribute('lang', 'en')
  await expect(toolbar.getByRole('button', { name: '切换中文' })).toBeVisible()
  await expect(page.getByRole('link', { name: '中文', exact: true })).toHaveCount(0)
  await expect(page.locator('.p06-hub')).toHaveAttribute('lang', 'en')
  await expect(page.getByRole('heading', { name: 'Manage agents', level: 1 })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Evaluation scope', level: 2 })).toBeVisible()

  // Zero horizontal overflow at 360px
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(1)

  // The workbench retains the selected locale across the registry link.
  await page.getByRole('link', { name: 'Back to catalog' }).click()
  await expect(page).toHaveURL(/\/portal\/catalog\?project=/)
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await page.locator('.workspace-top').getByRole('button', { name: '切换中文' }).click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')

  // Anonymous visitor cannot access project assistants, while B02 /portal/check remains usable
  await page.unrouteAll()
  await mockAuthAndProjects(page, { role: 'anonymous' })
  await page.goto(`/portal/projects/${PROJECT_ID}/assistants`)
  await expect(page.getByRole('link', { name: /登录/ }).first()).toBeVisible()
  await expect(page.locator('.p06-hub')).toHaveCount(0)

  await page.goto('/portal/check')
  await expect(page.getByRole('heading', { name: '检查已有回答', level: 1 })).toBeVisible()
})

test('authorized focus recheck hides data while in flight, resumes evidence modal with scroll/focus, traps Tab, and Escape returns to trigger', async ({ page }) => {
  let holdNextProjects = false
  const releaseRef: { fn?: () => void } = {}
  let currentRole: 'member' | 'readonly' = 'member'

  await page.route('**/api/v1/auth/me', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(WRITER_USER) })
  })
  await page.route('**/api/v1/projects', async (route) => {
    if (holdNextProjects) {
      holdNextProjects = false
      await new Promise<void>((resolve) => {
        releaseRef.fn = resolve
      })
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([{ id: PROJECT_ID, name: '财报问答项目' }]),
    })
  })
  await page.route(`**/api/v1/projects/${PROJECT_ID}`, async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(PROJECT_DETAIL) })
  })
  await page.route(`**/api/v1/projects/${PROJECT_ID}/agents/finance-bot/versions/*/connection`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(makeConnection('v-smoke', currentRole)),
    })
  })

  await page.goto(`/portal/projects/${PROJECT_ID}/assistants/finance-bot/v-smoke`)
  const trigger = page.getByRole('button', { name: '查看依据' })
  await trigger.focus()
  await page.keyboard.press('Enter')
  const dialog = page.locator('dialog[open]')
  await expect(dialog).toBeVisible()

  // Tab and Shift+Tab stay trapped strictly inside the open dialog
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab')
    const state = await page.evaluate(() => ({
      hasFocus: document.hasFocus(),
      inDialog: Boolean(document.querySelector('dialog[open]')?.contains(document.activeElement)),
    }))
    expect(state.hasFocus).toBe(true)
    expect(state.inDialog).toBe(true)
  }
  await page.keyboard.press('Shift+Tab')
  const backState = await page.evaluate(() => ({
    hasFocus: document.hasFocus(),
    inDialog: Boolean(document.querySelector('dialog[open]')?.contains(document.activeElement)),
  }))
  expect(backState.hasFocus).toBe(true)
  expect(backState.inDialog).toBe(true)

  // Scroll evidence region and focus it before triggering an authorized focus recheck
  const scrollRegion = page.locator('.p06-facts-modal')
  await scrollRegion.focus()
  const targetScroll = await scrollRegion.evaluate((el) => {
    const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight)
    const next = Math.min(180, maxScroll)
    el.scrollTop = next
    el.dispatchEvent(new Event('scroll'))
    return el.scrollTop
  })
  expect(targetScroll).toBeGreaterThan(0)

  // Hold the focus-triggered /api/v1/projects recheck: modal must hide while verifying
  holdNextProjects = true
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(dialog).toBeHidden()

  // Release 200 recheck for same user/project/version -> modal resumes with preserved scrollTop & focus!
  releaseRef.fn?.()
  await expect(dialog).toBeVisible()
  const resumed = await scrollRegion.evaluate((el) => ({
    scrollTop: el.scrollTop,
    isFocused: document.activeElement === el,
  }))
  expect(resumed.scrollTop).toBeGreaterThanOrEqual(targetScroll - 2)
  expect(resumed.isFocused).toBe(true)

  // Escape after resumed modal must still return focus directly to the 查看依据 trigger button
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(trigger).toBeFocused()

  // Role downgrade during recheck updates resumed modal to readonly permission immediately
  await trigger.click()
  await expect(dialog).toBeVisible()
  currentRole = 'readonly'
  await page.waitForTimeout(1050)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('只读成员 · 仅可查看依据')
  await expect(page.locator('.p06-read-banner')).toBeVisible()

  // User active close racing with focus recheck MUST NOT zombie-reopen
  holdNextProjects = true
  await page.waitForTimeout(1050)
  await page.getByRole('button', { name: '关闭弹窗' }).click()
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  releaseRef.fn?.()
  await page.waitForTimeout(250)
  await expect(dialog).toBeHidden()
})

test('UI refinements: neutral config card tags, no duplicate readonly text, single short digest with full toggle, expandable tech path, and 360 first-screen current version bar', async ({ page }) => {
  await mockAuthAndProjects(page, { role: 'readonly' })
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto(`/portal/projects/${PROJECT_ID}/assistants/finance-bot/v-smoke`)

  // Cards never show green 可本机冒烟; show configuration-only 已配置本机入口
  const deckText = await page.locator('.p06-deck').innerText()
  expect(deckText).toContain('已配置本机入口')
  expect(deckText).not.toContain('可本机冒烟')

  // Readonly checklist does not repeat 只读成员 · 只读成员
  await expect(page.locator('.p06-scope')).toContainText('只读成员 · 仅可查看依据')
  expect(await page.locator('.p06-scope').innerText()).not.toContain('只读成员 · 只读成员')

  // 360x800 first-screen current-version bar is visible in initial viewport without reordering deck
  const bar = page.locator('.p06-current-bar')
  await expect(bar).toBeVisible()
  await expect(bar).toContainText('v-smoke')
  const barBox = await bar.boundingBox()
  expect(barBox).not.toBeNull()
  expect(barBox!.y + barBox!.height).toBeLessThanOrEqual(800)

  // Version list order stays intact (v-smoke, v-hist, v-ext in PROJECT_DETAIL order)
  const cardIds = await page.locator('.p06-deck .p06-version b').allInnerTexts()
  expect(cardIds).toEqual(['v-smoke', 'v-hist', 'v-ext'])

  // Build digest shows short value + expandable full 64-char digest (no duplicate inline 64-char string)
  const digestRow = page.locator('.p06-digest-row')
  await expect(digestRow).toContainText('111111111111…1111')
  const fullDetails = digestRow.locator('details.p06-digest-full')
  await expect(fullDetails.locator('code')).toBeHidden()
  await fullDetails.locator('summary').click()
  await expect(fullDetails.locator('code')).toHaveText('1'.repeat(64))

  // Evidence modal tucks raw technical path inside expandable <details>
  await page.getByRole('button', { name: '查看依据' }).click()
  const dialog = page.locator('dialog[open]')
  await expect(dialog).toBeVisible()
  const firstTech = dialog.locator('details.p06-tech-source').first()
  await expect(firstTech.locator('code')).toBeHidden()
  await firstTech.locator('summary').click()
  await expect(firstTech.locator('code')).toBeVisible()
})

test('expanded technical record paths (single & multiple), summary focus, and scrollTop survive authorized focus recheck and safely drop disappeared items', async ({ page }) => {
  let holdNextProjects = false
  const releaseRef: { fn?: () => void } = {}
  let dropCitationPath = false

  await page.route('**/api/v1/auth/me', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(WRITER_USER) })
  })
  await page.route('**/api/v1/projects', async (route) => {
    if (holdNextProjects) {
      holdNextProjects = false
      await new Promise<void>((resolve) => {
        releaseRef.fn = resolve
      })
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([{ id: PROJECT_ID, name: '财报问答项目' }]),
    })
  })
  await page.route(`**/api/v1/projects/${PROJECT_ID}`, async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(PROJECT_DETAIL) })
  })
  await page.route(`**/api/v1/projects/${PROJECT_ID}/agents/finance-bot/versions/*/connection`, async (route) => {
    const conn = makeConnection('v-hist', 'member')
    if (dropCitationPath) {
      conn.capabilities.items = conn.capabilities.items.map((item) =>
        item.key === 'citation' ? { ...item, status: 'unknown', source: 'none', source_path: null } : item,
      )
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(conn) })
  })

  await page.goto(`/portal/projects/${PROJECT_ID}/assistants/finance-bot/v-hist`)
  const trigger = page.getByRole('button', { name: '查看依据' })
  await trigger.focus()
  await page.keyboard.press('Enter')
  const dialog = page.locator('dialog[open]')
  await expect(dialog).toBeVisible()

  // Expand two technical disclosures by real keyboard (answer & citation), leave focus on citation summary, keep others collapsed
  const answerDetails = dialog.locator('details.p06-tech-source[data-fact-id="answer"]')
  const citationDetails = dialog.locator('details.p06-tech-source[data-fact-id="citation"]')
  const stepsDetails = dialog.locator('details.p06-tech-source[data-fact-id="execution_steps"]')
  await answerDetails.locator('summary').focus()
  await page.keyboard.press('Enter')
  await expect(answerDetails).toHaveAttribute('open', '')

  await citationDetails.locator('summary').focus()
  await page.keyboard.press('Enter')
  await expect(citationDetails).toHaveAttribute('open', '')
  await expect(stepsDetails).not.toHaveAttribute('open', '')

  const scrollRegion = dialog.locator('.p06-facts-modal')
  const scrollBefore = await scrollRegion.evaluate((el) => {
    const next = Math.min(100, Math.max(0, el.scrollHeight - el.clientHeight))
    el.scrollTop = next
    el.dispatchEvent(new Event('scroll'))
    return el.scrollTop
  })
  await citationDetails.locator('summary').focus()

  // Trigger authorized focus recheck: hidden during inflight, restored with BOTH open disclosures, summary focus, and scrollTop!
  holdNextProjects = true
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(dialog).toBeHidden()

  releaseRef.fn?.()
  await expect(dialog).toBeVisible()
  await expect(answerDetails).toHaveAttribute('open', '')
  await expect(citationDetails).toHaveAttribute('open', '')
  await expect(stepsDetails).not.toHaveAttribute('open', '')
  const afterRecheck = await page.evaluate(() => {
    const active = document.activeElement
    const details = active?.closest('details.p06-tech-source')
    const scroller = document.querySelector('.p06-facts-modal')
    return {
      tag: active?.tagName,
      factId: details?.getAttribute('data-fact-id') ?? null,
      scrollTop: scroller?.scrollTop ?? -1,
    }
  })
  expect(afterRecheck.tag).toBe('SUMMARY')
  expect(afterRecheck.factId).toBe('citation')
  expect(afterRecheck.scrollTop).toBeGreaterThanOrEqual(scrollBefore - 2)

  // If the previously focused technical path disappears in the fresh server response, safely fall back to scroll container (no stale path or stranded focus)
  dropCitationPath = true
  await page.waitForTimeout(1050)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(dialog).toBeVisible()
  await expect(answerDetails).toHaveAttribute('open', '')
  await expect(citationDetails).toHaveCount(0)
  const fallback = await page.evaluate(() => ({
    inDialog: Boolean(document.querySelector('dialog[open]')?.contains(document.activeElement)),
    isScroller: document.activeElement === document.querySelector('.p06-facts-modal'),
  }))
  expect(fallback.inDialog).toBe(true)
  expect(fallback.isScroller).toBe(true)

  // Visible Escape closes modal and returns focus to 查看依据
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(trigger).toBeFocused()
})

test('jump to scope aligns scroll and focus on checklist heading so next Tab lands on Evidence across 360 and 1440 in ZH and EN', async ({ page }) => {
  await mockAuthAndProjects(page, { role: 'member' })

  for (const cfg of [
    { width: 360, height: 800, lang: '?lang=zh', jumpName: '定位到能力清单', headingName: '可以评测什么', evidenceName: '查看依据' },
    { width: 360, height: 800, lang: '?lang=en', jumpName: 'Jump to scope', headingName: 'Evaluation scope', evidenceName: 'Evidence' },
    { width: 1440, height: 900, lang: '?lang=zh', jumpName: '定位到能力清单', headingName: '可以评测什么', evidenceName: '查看依据' },
    { width: 1440, height: 900, lang: '?lang=en', jumpName: 'Jump to scope', headingName: 'Evaluation scope', evidenceName: 'Evidence' },
  ]) {
    await page.setViewportSize({ width: cfg.width, height: cfg.height })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(`/portal/projects/${PROJECT_ID}/assistants/finance-bot/v-smoke${cfg.lang}`)

    const jumpBtn = page.getByRole('button', { name: cfg.jumpName })
    await jumpBtn.focus()
    await page.keyboard.press('Enter')

    // Focus must land on the checklist heading (not version overview H2), visible below topbar
    const heading = page.locator('.p06-scope h2')
    await expect(heading).toBeFocused()
    await expect(heading).toHaveText(cfg.headingName)
    const geom = await page.evaluate(() => {
      const h = document.querySelector('.p06-scope h2')!.getBoundingClientRect()
      const topbar = document.querySelector('.workspace-top')!.getBoundingClientRect()
      return { headingTop: h.top, headingBottom: h.bottom, topbarBottom: topbar.bottom, vh: window.innerHeight }
    })
    expect(geom.topbarBottom).toBeGreaterThan(0)
    expect(geom.headingTop).toBeGreaterThanOrEqual(geom.topbarBottom)
    expect(geom.headingBottom).toBeLessThanOrEqual(geom.vh)

    // Next Tab goes directly to 查看依据 / Evidence (not 旧版登记详情), Enter opens modal, Escape returns to button
    await page.keyboard.press('Tab')
    const evidenceBtn = page.getByRole('button', { name: cfg.evidenceName })
    await expect(evidenceBtn).toBeFocused()
    await page.keyboard.press('Enter')
    const dialog = page.locator('dialog[open]')
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(evidenceBtn).toBeFocused()

    // Reverse keyboard path (Shift+Tab) leaves the button cleanly without trapping or positive tabindex
    await page.keyboard.press('Shift+Tab')
    const reverseTag = await page.evaluate(() => ({
      activeTag: document.activeElement?.tagName ?? '',
      notOverviewLink: document.activeElement?.textContent?.trim() !== '查看依据',
    }))
    expect(reverseTag.notOverviewLink).toBe(true)
  }
})
