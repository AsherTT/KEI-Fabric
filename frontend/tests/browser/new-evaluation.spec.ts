import { expect, test, type Page, type Route } from '@playwright/test'

const project = 'b03-finance'
const otherProject = 'b03-other'
const scenarioId = '00000000-0000-4000-8000-0000000000b3'
const draftOnlyScenarioId = '00000000-0000-4000-8000-0000000000b4'
const missingScenarioId = '00000000-0000-4000-8000-0000000000ff'
const assessmentId = '00000000-0000-4000-8000-0000000000a3'
const secondAssessmentId = '00000000-0000-4000-8000-0000000000a4'
const api = '/api/v1/projects/' + project

const publishedV1 = {
  version: 1,
  published_by: 'owner',
  published_at: '2026-12-18T12:00:00Z',
  snapshot_sha256: 'a'.repeat(64),
  snapshot: {
    project_id: project,
    id: scenarioId,
    revision: 1,
    name: '财报金额与出处核对',
    goal: '核对合并报表收入与出处页码',
    suite_id: 'annual',
    suite_version_id: 'v3',
    suite_title: '年度财报问答',
    case_ids: ['revenue', 'unit'],
    cases: [
      {
        id: 'revenue',
        input_text: '本年度合并收入是多少？请注明出处。',
        expected: '120 万元',
        critical: true,
        result_checks: [
          { criterion_id: 'amount', required: true, expected: '120 万元' },
          { criterion_id: 'page', required: false, expected: '第 2 页' },
        ],
        source: { source_id: 'financial-summary', version_id: 'v3', page: 2 },
      },
      {
        id: 'unit',
        input_text: '合并财务摘要的收入单位是什么？',
        expected: '万元',
        critical: false,
        result_checks: [{ criterion_id: 'amount', required: true, expected: '万元' }],
        source: { source_id: 'financial-summary', version_id: 'v3', page: 3 },
      },
    ],
    rule: {
      id: 'finance-checks',
      version_id: 'v3',
      criteria: [
        { id: 'amount', condition: '金额与单位必须与合并报表一致' },
        { id: 'page', condition: '引用页码须指向收入所在页' },
      ],
    },
    sources: [
      {
        source_id: 'financial-summary',
        version_id: 'v3',
        page: 2,
        title: '合并财务摘要',
        text: '合并财务摘要记载，本年度收入为 120 万元。',
        sha256: 'b'.repeat(64),
      },
      {
        source_id: 'financial-summary',
        version_id: 'v3',
        page: 3,
        title: '合并财务摘要（附注）',
        text: '财务摘要统一使用万元作为列报单位。',
        sha256: '9'.repeat(64),
      },
    ],
  },
}

const projectDetail = {
  id: project,
  name: '财报问答验证项目',
  environments: [{ id: 'local-smoke', name: '本机验证环境' }],
  agents: [{ id: 'finance-bot', name: '财报问答助手', framework: 'custom' }],
  versions: [
    {
      id: 'v-smoke',
      agent_id: 'finance-bot',
      environment_id: 'local-smoke',
      name: 'v1.3 · 已核实本机冒烟',
      mode: 'registration_only',
      model_ref: 'local-blake2s-v1',
      prompt_ref: 'prompt-v1',
      tool_ref: 'read_finance_excerpt',
      source_ref: 'financial-summary/v3',
      build_sha256: '1'.repeat(64),
      source_commit: 'abc1234',
      local_run_available: true,
    },
    {
      id: 'v-ext',
      agent_id: 'finance-bot',
      environment_id: 'local-smoke',
      name: 'v1.0 · 外部黑盒入口',
      mode: 'registration_only',
      model_ref: 'external-endpoint',
      prompt_ref: 'prompt-v0',
      tool_ref: 'none',
      source_ref: 'financial-summary/v3',
      build_sha256: '2'.repeat(64),
      source_commit: 'def5678',
      local_run_available: false,
    },
  ],
}

function makeConnection(versionId: string, role: 'admin' | 'member' | 'readonly' = 'admin') {
  const isSmoke = versionId === 'v-smoke'
  const canRun = role !== 'readonly' && isSmoke
  return {
    registration: {
      project_id: project,
      agent_id: 'finance-bot',
      version_id: versionId,
      environment_id: 'local-smoke',
      source_commit: isSmoke ? 'abc1234' : 'def5678',
      build_sha256: isSmoke ? '1'.repeat(64) : '2'.repeat(64),
      mode: 'registration_only',
      entry_kind: isSmoke ? 'product_local_smoke' : 'unknown_or_external',
      local_run_available: isSmoke,
      source_path: 'agents/finance-bot',
    },
    execution: {
      status: isSmoke ? 'local_execution_verified' : 'insufficient_evidence',
      receipt: null,
    },
    latest_check: isSmoke
      ? {
          id: '00000000-0000-4000-8000-0000000000c1',
          project_id: project,
          agent_id: 'finance-bot',
          version_id: versionId,
          status: 'ok',
          checked_at: '2026-12-18T12:00:00Z',
          checked_by: 'owner',
          source: 'local_smoke_receipt',
          latency_ms: 42,
        }
      : null,
    access: {
      role,
      can_write: role !== 'readonly',
      can_check_connection: role !== 'readonly',
      can_run_local_smoke: canRun,
      status: role === 'readonly' ? 'readonly_role' : isSmoke ? 'ready_to_run' : 'unsupported_version',
      reason: role === 'readonly' ? '只读成员不可执行试跑' : isSmoke ? '已具备本机冒烟权限' : '外部版本暂不支持本机试跑',
    },
    capabilities: {
      readiness: isSmoke ? 'local_execution_verified' : 'unsupported_entry',
      is_historical: false,
      latest_check_at: isSmoke ? '2026-12-18T12:00:00Z' : null,
      latest_check_source: isSmoke ? 'local_smoke_receipt' : 'none',
      items: [
        { key: 'answer', status: 'available', source: 'local_smoke_receipt', basis: '已观测回答文本。' },
        { key: 'citation', status: isSmoke ? 'available' : 'unknown', source: isSmoke ? 'local_smoke_receipt' : 'none', basis: isSmoke ? '已观测页码引用。' : '未观测引用页码。' },
        { key: 'execution_steps', status: 'unknown', source: 'none', basis: '黑盒未采集内部步骤。' },
        { key: 'timing', status: isSmoke ? 'available' : 'unknown', source: isSmoke ? 'connection_check' : 'none', basis: isSmoke ? '本机冒烟耗时 42ms。' : '未知。' },
        { key: 'usage', status: 'unknown', source: 'none', basis: '未采集 Token 用量。' },
        { key: 'cost', status: 'unknown', source: 'none', basis: '未采集调用费用。' },
        { key: 'business_receipt', status: isSmoke ? 'available' : 'unknown', source: isSmoke ? 'local_smoke_receipt' : 'none', basis: isSmoke ? '本机冒烟回执。' : '未采集。' },
      ],
    },
  }
}

function makeFrozenAssessment(
  id: string,
  opts?: { manifestSha?: string; caseIds?: ('revenue' | 'unit')[]; goal?: string; maxCostCents?: number },
) {
  const cases = opts?.caseIds ?? ['revenue', 'unit']
  return {
    manifest: {
      id,
      project_id: project,
      goal: opts?.goal ?? '核对合并报表收入与出处页码',
      version: projectDetail.versions[0],
      environment: projectDetail.environments[0],
      suite_id: 'annual',
      suite_version_id: 'v3',
      suite_title: '年度财报问答',
      rule: publishedV1.snapshot.rule,
      scenarios: cases.map((cid) => ({
        case: publishedV1.snapshot.cases.find((c) => c.id === cid)!,
        checks: publishedV1.snapshot.cases.find(c => c.id === cid)!.result_checks.map(check => ({
          id: check.criterion_id,
          condition: publishedV1.snapshot.rule.criteria.find(criterion => criterion.id === check.criterion_id)!.condition,
          required_evidence: '合并报表',
        })),
      })),
      sources: publishedV1.snapshot.sources,
      access: {
        identity: 'local-smoke-readonly',
        allowed_data: 'financial-summary / v3 (p.2)',
        allowed_actions: 'read_finance_excerpt',
      },
      budget: {
        max_external_calls: 2,
        max_cost_cents: opts?.maxCostCents ?? 50,
        currency: 'CNY',
      },
    },
    manifest_sha256: opts?.manifestSha ?? 'c'.repeat(64),
  }
}

const frozenAssessment = makeFrozenAssessment(assessmentId)

function makeFrozenModelConnection(
  name = 'local-conn',
  version = 'v1',
  opts?: { buildSha?: string; envId?: string; sha256?: string },
) {
  const reg = {
    ...makeConnection('v-smoke').registration,
    ...(opts?.buildSha ? { build_sha256: opts.buildSha } : {}),
    ...(opts?.envId ? { environment_id: opts.envId } : {}),
  }
  return {
    snapshot: {
      name,
      version,
      registration: reg,
      model: 'local-blake2s-v1',
      participant_prompt: { version: 'v1', sha256: 'p'.repeat(64), text: 'prompt' },
      scoring_prompt: { version: 'v1', sha256: 'q'.repeat(64), text: 'score' },
      parameters: { version: 'v1', sha256: 'r'.repeat(64), values: {} },
      scoring_model: 'local-blake2s-v1',
      scoring_parameters: { version: 'v1', sha256: 's'.repeat(64), values: {} },
      price_list: null,
    },
    sha256: opts?.sha256 ?? 'e'.repeat(64),
  }
}

const frozenModelConnection = makeFrozenModelConnection()

function makeServerPreview(
  planSha: string,
  caseId: string,
  reqId = '00000000-0000-4000-8000-0000000000p1',
  overrides?: {
    projectId?: string
    assessmentId?: string
    manifestSha?: string
    caseId?: string
    connectionName?: string
    connectionSha?: string
    sourcePage?: number
    sourceSha?: string
    participantMicros?: number
    evaluatorReserveMicros?: number
  },
) {
  const page = overrides?.sourcePage ?? (caseId === 'unit' ? 3 : 2)
  const srcSha = overrides?.sourceSha ?? (caseId === 'unit' ? '9'.repeat(64) : 'b'.repeat(64))
  return {
    plan_sha256: planSha,
    plan: {
      request: { id: reqId, case_id: overrides?.caseId ?? caseId, mode: 'independent', planned: 1, max_retries: 0, controls: [] },
      binding: {
        assessment_id: overrides?.assessmentId ?? assessmentId,
        plan_sha256: overrides?.manifestSha ?? 'c'.repeat(64),
        project_id: overrides?.projectId ?? project,
        agent_id: 'finance-bot',
        version_id: 'v-smoke',
        environment_id: 'local-smoke',
        case_id: overrides?.caseId ?? caseId,
      },
      budget: { max_external_calls: 2, max_cost_cents: 50, currency: 'CNY' },
      runner: 'local-finance-v1',
      price_version: 'local-fixture-rates-v1',
      selection: {
        connection: { name: overrides?.connectionName ?? 'local-conn', version: 'v1' },
        lookup: { business_date: '2026-12-18', source: { source_id: 'financial-summary', version_id: 'v3', page } },
        apply_marker: false,
      },
      connection: {
        ...frozenModelConnection,
        sha256: overrides?.connectionSha ?? frozenModelConnection.sha256,
      },
      environment: projectDetail.environments[0],
      access: frozenAssessment.manifest.access,
      initial: { input_sha256: 'f'.repeat(64), as_of: '2026-12-18T12:00:00Z', conversation: 'empty', marker: 'absent' },
      tool: { name: 'finance-excerpt', version: 'v1', description: '只读财务摘要检索' },
      source: {
        source_id: 'financial-summary',
        version_id: 'v3',
        page,
        title: page === 3 ? '合并财务摘要（附注）' : '合并财务摘要',
        sha256: srcSha,
        synthetic_lookup: { business_date: '2026-12-18', available_at: '2026-12-18T11:00:00Z' },
      },
      actions: ['read_finance_excerpt'],
      pricing: {
        lookup: { charge: { kind: 'estimated', currency: 'CNY', amount_micros: 0, source: 'local-fixture-rates' }, reserve_micros: 0, reserve_basis: 'v1' },
        participant: { charge: { kind: 'estimated', currency: 'CNY', amount_micros: overrides?.participantMicros ?? 150000, source: 'local-fixture-rates', price_version: 'v1' }, reserve_micros: overrides?.participantMicros ?? 150000, reserve_basis: 'v1' },
        marker: null,
        foreign_marker: null,
        evaluator: { charge: { kind: 'unknown' as 'actual' | 'estimated' | 'unknown', currency: 'CNY', amount_micros: null as number | null, source: 'local_model_meter_without_price' }, reserve_micros: overrides?.evaluatorReserveMicros ?? 100000, reserve_basis: 'local-fixture-budget-hold-v1' },
      },
    },
  }
}

async function mockApi(
  page: Page,
  options?: {
    authenticated?: boolean
    role?: 'admin' | 'member' | 'readonly'
    withAssessment?: boolean
    extraMap?: Record<string, unknown>
    override?: (route: Route, pathname: string, method: string) => Promise<boolean>
  },
) {
  const auth = options?.authenticated ?? true
  const role = options?.role ?? 'admin'
  const withAssessment = options?.withAssessment ?? false
  const unexpectedWrites: string[] = []
  const map = new Map<string, unknown>([
    ['/api/v1/health', { service: 'kei-fabric', status: 'ok' }],
    [
      '/api/v1/auth/me',
      auth
        ? {
            authenticated: true,
            user: {
              id: 'b03-user-1',
              subject: 'owner',
              email: 'owner@example.test',
              display_name: '项目成员甲',
              default_role: 'member',
              auth_method: 'password',
            },
          }
        : { authenticated: false, user: null },
    ],
    ['/api/v1/projects', auth ? [{ id: project, name: '财报问答验证项目' }] : []],
    [api, projectDetail],
    [
      api + '/scenarios',
      [
        {
          project_id: project,
          id: scenarioId,
          revision: 2,
          name: '财报金额与出处核对',
          goal: '草稿目标',
          suite_id: 'annual',
          suite_version_id: 'v3',
          case_ids: ['revenue', 'unit'],
        },
        {
          project_id: project,
          id: draftOnlyScenarioId,
          revision: 1,
          name: '未发布草稿方案',
          goal: '草稿目标',
          suite_id: 'annual',
          suite_version_id: 'v3',
          case_ids: ['revenue'],
        },
      ],
    ],
    [
      api + '/scenarios/' + scenarioId + '/versions',
      [{ version: 1, published_by: 'owner', published_at: publishedV1.published_at, snapshot_sha256: publishedV1.snapshot_sha256 }],
    ],
    [api + '/scenarios/' + draftOnlyScenarioId + '/versions', []],
    [api + '/scenarios/' + scenarioId + '/versions/1', publishedV1],
    [api + '/agents/finance-bot/versions/v-smoke/connection', makeConnection('v-smoke', role)],
    [api + '/agents/finance-bot/versions/v-ext/connection', makeConnection('v-ext', role)],
    [
      api + '/assessments',
      withAssessment
        ? [
            {
              id: assessmentId,
              goal: frozenAssessment.manifest.goal,
              agent_id: 'finance-bot',
              version_id: 'v-smoke',
              suite_id: 'annual',
              suite_version_id: 'v3',
              manifest_sha256: frozenAssessment.manifest_sha256,
            },
          ]
        : [],
    ],
    [api + '/assessments/' + assessmentId, frozenAssessment],
    [
      api + '/assessments/' + assessmentId + '/scenarios/revenue/tools',
      [
        {
          contract: { name: 'finance-excerpt', version: 'v1', description: '只读检索' },
          as_of: '2026-12-18T12:00:00Z',
          expected_business_date: '2026-12-18',
          materials: [
            { source_id: 'financial-summary', version_id: 'v3', page: 3, title: '合并财务摘要（附注）', sha256: '9'.repeat(64), synthetic_lookup: { business_date: '2026-12-18', available_at: '2026-12-18T11:00:00Z' } },
            { source_id: 'financial-summary', version_id: 'v3', page: 2, title: '合并财务摘要', sha256: 'b'.repeat(64), synthetic_lookup: { business_date: '2026-12-18', available_at: '2026-12-18T11:00:00Z' } },
          ],
        },
      ],
    ],
    [
      api + '/assessments/' + assessmentId + '/scenarios/unit/tools',
      [
        {
          contract: { name: 'finance-excerpt', version: 'v1', description: '只读检索' },
          as_of: '2026-12-18T12:00:00Z',
          expected_business_date: '2026-12-18',
          materials: [
            { source_id: 'financial-summary', version_id: 'v3', page: 3, title: '合并财务摘要（附注）', sha256: '9'.repeat(64), synthetic_lookup: { business_date: '2026-12-18', available_at: '2026-12-18T11:00:00Z' } },
          ],
        },
      ],
    ],
    [api + '/model-connections', withAssessment ? [{ name: 'local-conn', version: 'v1' }] : []],
    [api + '/model-connections/local-conn/versions/v1', frozenModelConnection],
  ])

  for (const [k, v] of Object.entries(options?.extraMap ?? {})) {
    map.set(k, v)
  }

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request()
    const pathname = new URL(req.url()).pathname
    const method = req.method()
    if (options?.override && (await options.override(route, pathname, method))) return
    if (method === 'POST' && pathname.endsWith('/trial-batches/preview')) {
      const body = req.postDataJSON() as { id?: string; case_id?: string }
      const aid = pathname.split('/assessments/')[1]?.split('/')[0] ?? assessmentId
      const targetAssessment = (map.get(api + '/assessments/' + aid) as typeof frozenAssessment | undefined) ?? frozenAssessment
      await route.fulfill({
        json: makeServerPreview('d'.repeat(64), body.case_id ?? 'revenue', body.id ?? '00000000-0000-4000-8000-0000000000p1', {
          assessmentId: aid,
          manifestSha: targetAssessment.manifest_sha256,
        }),
      })
      return
    }
    if (method !== 'GET') {
      unexpectedWrites.push(method + ' ' + pathname)
      await route.fulfill({ status: 403, json: { detail: 'Unexpected write in B03' } })
      return
    }
    const val = map.get(pathname)
    await route.fulfill(val === undefined ? { status: 404, json: { detail: 'Not found' } } : { json: val })
  })

  return { unexpectedWrites }
}

test('阻断4：免登录本地检查与导入省略 excerpt 不补 true，对照真实 B02 结果并零写库', async ({ page }) => {
  const { unexpectedWrites } = await mockApi(page, { authenticated: false })
  await page.goto('/portal/new')
  await expect(page.getByRole('heading', { name: '新建评测', exact: true })).toBeVisible()
  await expect(page.getByRole('radiogroup', { name: '评测方式' })).toBeVisible()

  // Local mode zero-call & no internal package numbers
  await expect(page.getByText('本地零调用').first()).toBeVisible()
  await expect(page.locator('.p2-page')).not.toContainText('B02')
  await expect(page.locator('.p2-page')).not.toContainText('B06')
  await page.getByRole('button', { name: '查看来源' }).click()
  await expect(page.locator('.p2-rules .p2-criterion-body').first().getByText(/sample\/first/)).toBeVisible()

  // Import omitted excerpt -> MUST NOT pass excerpt check! Real B02 heading = 页码正确，正文待核对
  await page.getByRole('radio', { name: '导入评测记录' }).click()
  await page.getByLabel(/单题 JSON/).fill('{"case_id":"income","answer":"120 万元","page":2}')
  await expect(page.getByRole('button', { name: '导入并本地检查' })).toBeEnabled()
  await page.getByRole('button', { name: '导入并本地检查' }).click()
  await expect(page).toHaveURL(/\/portal\/check\/local-/)
  await expect(page.getByRole('heading', { name: '页码正确，正文待核对' })).toBeVisible()

  // Import explicit excerpt: false -> 页码正确，正文待核对
  await page.goto('/portal/new?mode=import')
  await page.getByLabel(/单题 JSON/).fill('{"case_id":"income","answer":"120 万元","page":2,"excerpt":false}')
  await page.getByRole('button', { name: '导入并本地检查' }).click()
  await expect(page.getByRole('heading', { name: '页码正确，正文待核对' })).toBeVisible()

  // Import explicit excerpt: true -> preview notes importer declaration, B02 = 金额和出处均正确
  await page.goto('/portal/new?mode=import')
  await page.getByRole('button', { name: '填入示例记录' }).click()
  await expect(page.locator('.p2-page')).toContainText('导入方声明')
  await page.getByRole('button', { name: '导入并本地检查' }).click()
  await expect(page.getByRole('heading', { name: '金额和出处均正确' })).toBeVisible()

  // Import missing page (null) -> 金额正确，缺少引用; wrong page (3) -> 金额正确，引用页有误
  await page.goto('/portal/new?mode=import')
  await page.getByLabel(/单题 JSON/).fill('{"case_id":"income","answer":"120 万元","page":null}')
  await page.getByRole('button', { name: '导入并本地检查' }).click()
  await expect(page.getByRole('heading', { name: '金额正确，缺少引用' })).toBeVisible()

  await page.goto('/portal/new?mode=import')
  await page.getByLabel(/单题 JSON/).fill('{"case_id":"income","answer":"120 万元","page":3,"excerpt":true}')
  await page.getByRole('button', { name: '导入并本地检查' }).click()
  await expect(page.getByRole('heading', { name: '金额正确，引用页有误' })).toBeVisible()
  expect(unexpectedWrites).toEqual([])
})

test('阻断1与3：确认一次性作废不可复活（改回目标/方式/题目/金额/币种/降权恢复）、重核价503清旧确认、混币阻断与同币边界', async ({ page }) => {
  let failPreview = false
  const { unexpectedWrites } = await mockApi(page, {
    withAssessment: true,
    override: async (route, pathname, method) => {
      if (failPreview && method === 'POST' && pathname.endsWith('/trial-batches/preview')) {
        await route.fulfill({ status: 503, json: { detail: 'quote service unavailable' } })
        return true
      }
      return false
    },
  })

  await page.goto('/portal/projects/' + project + '/scenarios/' + scenarioId + '/versions/1')
  await page.getByRole('link', { name: '用此发布版本新建评测' }).click()
  await expect(page).toHaveURL(new RegExp(`/portal/projects/${project}/evaluations/new`))

  // Current-case rules & reference evidence directly visible (V-02)
  const preview = page.getByRole('complementary', { name: '本次评测预览' })
  await expect(preview).toContainText('120 万元')
  await expect(preview).toContainText('合并财务摘要记载')
  await expect(page.locator('.p2-page')).not.toContainText('B04')
  await expect(page.locator('.p2-page')).not.toContainText('B05')
  await expect(page.locator('.p2-page')).not.toContainText('C 阶段')

  // Verify server preview (CNY total reserve = 0.15 + 0.10 = 0.25 CNY)
  await page.getByRole('button', { name: '核对服务端预览' }).click()
  await expect(preview).toContainText('¥0.25 CNY')

  // Blocker 3: Cross-currency USD 0.50 vs CNY quote MUST be blocked!
  await page.getByLabel('币种').selectOption('USD')
  await expect(page.getByRole('status').filter({ hasText: '币种' })).toBeVisible()
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeDisabled()

  // Same currency CNY: 0.24 (1 cent short) -> blocked; 0.25 (exact match) -> enabled!
  await page.getByLabel('币种').selectOption('CNY')
  await page.getByLabel('费用预算上限').fill('0.24')
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeDisabled()
  await page.getByLabel('费用预算上限').fill('0.25')
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeEnabled()

  // Enter does NOT confirm
  const goalInput = page.getByLabel('评测目标', { exact: true })
  await goalInput.press('Enter')
  await expect(page.getByRole('status').filter({ hasText: '已锁定本次预览确认' })).toHaveCount(0)

  // Explicit confirm -> single receipt, NO duplicate confirm primary button (V-03)
  await page.getByRole('button', { name: /确认本次预览/ }).click()
  await expect(page.getByRole('status').filter({ hasText: '已锁定本次预览确认' })).toBeVisible()
  await expect(page.getByRole('button', { name: '已确认当前预览条件' })).toHaveCount(0)

  // Blocker 1A: Edit goal AND change back -> MUST NOT resurrect confirmation!
  const originalGoal = await goalInput.inputValue()
  await goalInput.fill('临时修改目标')
  await expect(page.getByRole('status').filter({ hasText: '条件已变化，原确认已作废' })).toBeVisible()
  await goalInput.fill(originalGoal)
  await expect(page.getByRole('status').filter({ hasText: '已锁定本次预览确认' })).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: '条件已变化，原确认已作废' })).toBeVisible()

  // Re-confirm, then switch mode trial -> local -> trial -> MUST NOT resurrect!
  await page.getByRole('button', { name: /确认本次预览/ }).click()
  await expect(page.getByRole('status').filter({ hasText: '已锁定本次预览确认' })).toBeVisible()
  await page.getByRole('radio', { name: '检查已有回答' }).click()
  await page.getByRole('radio', { name: '调用助手' }).click()
  await expect(page.getByRole('status').filter({ hasText: '已锁定本次预览确认' })).toHaveCount(0)

  // Re-confirm, then change budget 0.25 -> 0.50 -> 0.25 -> MUST NOT resurrect!
  await page.getByRole('button', { name: /确认本次预览/ }).click()
  await page.getByLabel('费用预算上限').fill('0.50')
  await page.getByLabel('费用预算上限').fill('0.25')
  await expect(page.getByRole('status').filter({ hasText: '已锁定本次预览确认' })).toHaveCount(0)

  // Re-confirm, then re-price with 503 -> MUST immediately invalidate old confirmation and NOT restore it!
  await page.getByRole('button', { name: /确认本次预览/ }).click()
  await expect(page.getByRole('status').filter({ hasText: '已锁定本次预览确认' })).toBeVisible()
  failPreview = true
  await page.getByRole('button', { name: /核对服务端预览/ }).click()
  await expect(page.getByRole('alert').filter({ hasText: '服务端只读预览失败' })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: '已锁定本次预览确认' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeDisabled()
  expect(unexpectedWrites).toEqual([])
})

test('阻断1B：权限重查挂起不展示旧确认，降权再恢复不复活，无变化定时刷新保留确认与报价', async ({ page }) => {
  let currentRole: 'admin' | 'readonly' = 'admin'
  let holdRoleCheck = false
  let releaseRoleCheck: () => void = () => {}
  let roleCheckEntered: () => void = () => {}

  await mockApi(page, {
    withAssessment: true,
    override: async (route, pathname, method) => {
      if (method === 'GET' && pathname === api + '/agents/finance-bot/versions/v-smoke/connection') {
        if (holdRoleCheck) {
          roleCheckEntered?.()
          await new Promise<void>((resolve) => {
            releaseRoleCheck = resolve
          })
        }
        await route.fulfill({ json: makeConnection('v-smoke', currentRole) })
        return true
      }
      return false
    },
  })

  await page.goto('/portal/projects/' + project + '/evaluations/new?mode=trial&scenario=' + scenarioId + '&version=1')
  await page.getByRole('button', { name: '核对服务端预览' }).click()
  await expect(page.getByRole('complementary', { name: '本次评测预览' })).toContainText('¥0.25 CNY')
  await page.getByRole('button', { name: /确认本次预览/ }).click()
  await expect(page.getByRole('status').filter({ hasText: '已锁定本次预览确认' })).toBeVisible()

  // Simulate window focus recheck while holding version-connection response (pending role probe)
  holdRoleCheck = true
  const enteredPromise = new Promise<void>((resolve) => {
    roleCheckEntered = resolve
  })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  // Wait briefly for project list & role recheck to fire (respecting 1s throttle in workspaceProjects)
  await page.waitForTimeout(1100)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await enteredPromise

  // While role check is pending, confirmed receipt MUST NOT be visible!
  await expect(page.getByRole('status').filter({ hasText: '已锁定本次预览确认' })).toHaveCount(0)

  // Release with UNCHANGED admin role -> confirmed receipt & server quote resume cleanly!
  holdRoleCheck = false
  releaseRoleCheck?.()
  await expect(page.getByRole('status').filter({ hasText: '已锁定本次预览确认' })).toBeVisible()
  await expect(page.getByRole('complementary', { name: '本次评测预览' })).toContainText('¥0.25 CNY')

  // Now downgrade to readonly -> triggers invalidation -> restore to admin -> MUST NOT resurrect!
  currentRole = 'readonly'
  await page.waitForTimeout(1100)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByText('只读成员', { exact: false }).first()).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: '已锁定本次预览确认' })).toHaveCount(0)

  currentRole = 'admin'
  await page.waitForTimeout(1100)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByText('项目管理员', { exact: false }).first()).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: '已锁定本次预览确认' })).toHaveCount(0)
})

test('阻断2：深链失效不静默回退、乱序多计划与多连接唯一识别、歧义诚实阻断、响应绑定失配拒绝', async ({ page }) => {
  // 2A: Invalid deep-link (?scenario=missing&version=999) MUST NOT silently replace with first scenario/v1
  await mockApi(page, { withAssessment: true })
  await page.goto(`/portal/projects/${project}/evaluations/new?mode=trial&scenario=${missingScenarioId}&version=999`)
  await expect(page.getByRole('alert').filter({ hasText: missingScenarioId })).toBeVisible()
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeDisabled()
  await page.getByRole('button', { name: '重新选择可用方案' }).click()
  await expect(page.getByRole('complementary', { name: '本次评测预览' })).toContainText('财报金额与出处核对')

  // 2B: Reordered multiple assessments (first lacks 'revenue', second matches) & reordered connections (first wrong build, second matches)
  const unitOnlyA = makeFrozenAssessment(assessmentId, { manifestSha: '7'.repeat(64), caseIds: ['unit'] })
  const revenueMatchB = makeFrozenAssessment(secondAssessmentId, { manifestSha: '8'.repeat(64), caseIds: ['revenue', 'unit'] })
  const wrongBuildConn = makeFrozenModelConnection('aaa-wrong', 'v1', { buildSha: 'f'.repeat(64), sha256: '4'.repeat(64) })
  const rightBuildConn = makeFrozenModelConnection('zzz-right', 'v1', { buildSha: '1'.repeat(64), sha256: 'e'.repeat(64) })

  await page.unroute('**/api/v1/**')
  await mockApi(page, {
    withAssessment: true,
    extraMap: {
      [api + '/assessments']: [
        { id: assessmentId, goal: unitOnlyA.manifest.goal, agent_id: 'finance-bot', version_id: 'v-smoke', suite_id: 'annual', suite_version_id: 'v3', manifest_sha256: unitOnlyA.manifest_sha256 },
        { id: secondAssessmentId, goal: revenueMatchB.manifest.goal, agent_id: 'finance-bot', version_id: 'v-smoke', suite_id: 'annual', suite_version_id: 'v3', manifest_sha256: revenueMatchB.manifest_sha256 },
      ],
      [api + '/assessments/' + assessmentId]: unitOnlyA,
      [api + '/assessments/' + secondAssessmentId]: revenueMatchB,
      [api + '/assessments/' + secondAssessmentId + '/scenarios/revenue/tools']: [
        {
          contract: { name: 'finance-excerpt', version: 'v1', description: '只读检索' },
          as_of: '2026-12-18T12:00:00Z',
          expected_business_date: '2026-12-18',
          materials: [
            { source_id: 'financial-summary', version_id: 'v3', page: 3, title: '附注', sha256: '9'.repeat(64), synthetic_lookup: { business_date: '2026-12-18', available_at: '2026-12-18T11:00:00Z' } },
            { source_id: 'financial-summary', version_id: 'v3', page: 2, title: '合并财务摘要', sha256: 'b'.repeat(64), synthetic_lookup: { business_date: '2026-12-18', available_at: '2026-12-18T11:00:00Z' } },
          ],
        },
      ],
      [api + '/model-connections']: [
        { name: 'aaa-wrong', version: 'v1' },
        { name: 'zzz-right', version: 'v1' },
      ],
      [api + '/model-connections/aaa-wrong/versions/v1']: wrongBuildConn,
      [api + '/model-connections/zzz-right/versions/v1']: rightBuildConn,
    },
    override: async (route, pathname, method) => {
      if (method === 'POST' && pathname === api + '/assessments/' + secondAssessmentId + '/trial-batches/preview') {
        const body = route.request().postDataJSON() as { id: string; case_id: string }
        await route.fulfill({
          json: makeServerPreview('d'.repeat(64), body.case_id, body.id, {
            assessmentId: secondAssessmentId,
            manifestSha: revenueMatchB.manifest_sha256,
            connectionName: 'zzz-right',
            connectionSha: rightBuildConn.sha256,
          }),
        })
        return true
      }
      return false
    },
  })
  await page.goto(`/portal/projects/${project}/evaluations/new?mode=trial&scenario=${scenarioId}&version=1`)
  await expect(page.getByRole('button', { name: '核对服务端预览' })).toBeEnabled()
  await page.getByRole('button', { name: '核对服务端预览' }).click()
  await expect(page.getByRole('complementary', { name: '本次评测预览' })).toContainText('¥0.25 CNY')

  // 2C: Two ambiguous assessments matching the exact same case -> blocked with honest ambiguity message!
  const dupA = makeFrozenAssessment(assessmentId, { manifestSha: '7'.repeat(64), goal: '计划甲', maxCostCents: 30 })
  const dupB = makeFrozenAssessment(secondAssessmentId, { manifestSha: '8'.repeat(64), goal: '计划乙', maxCostCents: 90 })
  await page.unroute('**/api/v1/**')
  await mockApi(page, {
    withAssessment: true,
    extraMap: {
      [api + '/assessments']: [
        { id: assessmentId, goal: dupA.manifest.goal, agent_id: 'finance-bot', version_id: 'v-smoke', suite_id: 'annual', suite_version_id: 'v3', manifest_sha256: dupA.manifest_sha256 },
        { id: secondAssessmentId, goal: dupB.manifest.goal, agent_id: 'finance-bot', version_id: 'v-smoke', suite_id: 'annual', suite_version_id: 'v3', manifest_sha256: dupB.manifest_sha256 },
      ],
      [api + '/assessments/' + assessmentId]: dupA,
      [api + '/assessments/' + secondAssessmentId]: dupB,
    },
  })
  await page.goto(`/portal/projects/${project}/evaluations/new?mode=trial&scenario=${scenarioId}&version=1`)
  await expect(page.getByText(/存在多个候选|多个适用/).first()).toBeVisible()
  await expect(page.getByRole('button', { name: '核对服务端预览' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeDisabled()
  // User can still edit local summary goal cleanly
  await page.getByLabel('评测目标', { exact: true }).fill('歧义状态下仍可编辑本地目标')
  await expect(page.getByRole('complementary', { name: '本次评测预览' })).toContainText('歧义状态下仍可编辑本地目标')

  // 2D: Mismatched 200 preview response (wrong project / assessment / case / request id) MUST be rejected!
  await page.unroute('**/api/v1/**')
  await mockApi(page, {
    withAssessment: true,
    override: async (route, pathname, method) => {
      if (method === 'POST' && pathname.endsWith('/trial-batches/preview')) {
        await route.fulfill({
          json: makeServerPreview('bad'.padEnd(64, '0'), 'unit', '00000000-0000-4000-8000-999999999999', {
            projectId: otherProject,
            assessmentId: secondAssessmentId,
            caseId: 'unit',
          }),
        })
        return true
      }
      return false
    },
  })
  await page.goto(`/portal/projects/${project}/evaluations/new?mode=trial&scenario=${scenarioId}&version=1`)
  await page.getByRole('button', { name: '核对服务端预览' }).click()
  await expect(page.getByRole('alert').filter({ hasText: /响应绑定不符|失配/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeDisabled()
})

test('视觉V-01与交互：顶栏中英切换保留输入与焦点、360窄屏零溢出、键盘方向键快切与减少动态', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockApi(page, { withAssessment: false })
  await page.goto(`/portal/projects/${project}/evaluations/new?mode=local&lang=zh`)

  const goalInput = page.getByLabel('评测目标', { exact: true })
  await goalInput.fill('保留双语切换后的自定义目标')
  const answer = page.getByLabel('已有回答', { exact: true })
  await answer.fill('120.00 万元')
  const langToggle = page.getByRole('banner').getByRole('button', { name: 'Switch to English', exact: true })
  await expect(page.getByRole('button', { name: /Switch to English|切换为英文/ })).toHaveCount(1)
  await langToggle.focus()
  await langToggle.click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.getByRole('heading', { name: 'New evaluation', exact: true })).toBeVisible()
  await expect(page.getByLabel('Goal', { exact: true })).toHaveValue('保留双语切换后的自定义目标')
  await expect(page.getByRole('banner').getByRole('button', { name: '切换中文', exact: true })).toBeFocused()

  // Keyboard arrow navigation & rapid switch across all 3 methods
  const localRadio = page.getByRole('radio', { name: 'Check answer' })
  await localRadio.focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('radio', { name: 'Import record' })).toBeChecked()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('radio', { name: 'Try assistant' })).toBeChecked()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await expect(localRadio).toBeChecked()
  await expect(page.getByLabel('Existing answer', { exact: true })).toHaveValue('120.00 万元')
  await page.getByRole('banner').getByRole('button', { name: '切换中文', exact: true }).press('Enter')
  await expect(langToggle).toBeFocused()
  await expect(answer).toHaveValue('120.00 万元')

  // Zero horizontal overflow at 360px
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
  expect(overflow).toBe(false)
})

test('迟到服务端预览响应在切换题目后被丢弃，不污染新条件预览', async ({ page }) => {
  let releaseFirst!: () => void
  const firstArrived = new Promise<void>((resolve) => {
    releaseFirst = resolve
  })
  let resolveGate!: () => void
  const gate = new Promise<void>((resolve) => {
    resolveGate = resolve
  })
  let calls = 0

  await mockApi(page, {
    withAssessment: true,
    override: async (route, pathname, method) => {
      if (method === 'POST' && pathname.endsWith('/trial-batches/preview')) {
        calls += 1
        const body = route.request().postDataJSON() as { id: string; case_id: string }
        if (calls === 1) {
          releaseFirst()
          await gate
          await route.fulfill({ json: makeServerPreview('111111111111'.padEnd(64, '1'), body.case_id, body.id) })
          return true
        }
      }
      return false
    },
  })

  await page.goto('/portal/projects/' + project + '/evaluations/new?mode=trial&scenario=' + scenarioId + '&version=1')
  await expect(page.getByRole('button', { name: '核对服务端预览' })).toBeEnabled()
  await page.getByRole('button', { name: '核对服务端预览' }).click()
  await firstArrived

  // Switch case before stale response resolves
  await page.getByLabel('选择试跑题目').selectOption('unit')
  resolveGate()
  await page.waitForTimeout(150)
  await expect(page.getByText('111111111111')).toHaveCount(0)
})

test('同题同规则的临时检查集或不同摘录不能代替所选发布版核价', async ({ page }) => {
  let mismatch: 'checks' | 'source' = 'checks'
  let quotes = 0
  await mockApi(page, { withAssessment: true, override: async (route, pathname, method) => {
    if (method === 'POST' && pathname.endsWith('/trial-batches/preview')) {
      quotes++
      return false
    }
    if (method !== 'GET' || pathname !== `${api}/assessments/${assessmentId}`) return false
    const plan = structuredClone(frozenAssessment)
    if (mismatch === 'checks') {
      plan.manifest.scenarios[0].checks.push({ id: 'manual', condition: '临时额外条件', required_evidence: '临时材料' })
    } else {
      plan.manifest.sources[0].sha256 = 'd'.repeat(64)
    }
    await route.fulfill({ json: plan })
    return true
  } })
  const entry = `/portal/projects/${project}/evaluations/new?mode=trial&scenario=${scenarioId}&version=1&lang=zh`
  for (const kind of ['checks', 'source'] as const) {
    mismatch = kind
    await page.goto(entry)
    await expect(page.getByRole('status').filter({ hasText: '无法确认冻结计划与所选发布版本的题目、检查项或资料一致。' })).toBeVisible()
    await expect(page.getByRole('button', { name: '核对服务端预览', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeDisabled()
  }
  expect(quotes).toBe(0)
})

test('只读成员、未发布草稿、跨项目拒绝与接口 503 重试恢复', async ({ page }) => {
  await mockApi(page, { role: 'readonly', withAssessment: false })
  await page.goto('/portal/projects/' + project + '/evaluations/new?mode=trial')
  await expect(page.getByText('只读成员', { exact: false }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeDisabled()

  await page.getByRole('combobox', { name: '评测方案' }).selectOption(draftOnlyScenarioId)
  await expect(page.getByRole('status').filter({ hasText: '未发布草稿' }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeDisabled()

  await page.goto('/portal/projects/' + otherProject + '/evaluations/new?mode=trial')
  await expect(page.getByText('项目不存在或无权访问。')).toBeVisible()

  let failScenarios = true
  await page.unroute('**/api/v1/**')
  await mockApi(page, {
    withAssessment: false,
    override: async (route, pathname) => {
      if (failScenarios && pathname === api + '/scenarios') {
        await route.fulfill({ status: 503, json: { detail: 'temporary outage' } })
        return true
      }
      return false
    },
  })
  await page.goto('/portal/projects/' + project + '/evaluations/new?mode=trial')
  await expect(page.getByRole('alert').filter({ hasText: '读取项目方案或助手信息失败' })).toBeVisible()
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeDisabled()
  failScenarios = false
  await page.getByRole('button', { name: '重试读取' }).click()
  await expect(page.getByRole('complementary', { name: '本次评测预览' })).toContainText('财报金额与出处核对')
  await page.getByLabel('费用预算上限').fill('0')
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeDisabled()
  await page.getByLabel('费用预算上限').fill('1.25')
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeEnabled()
})

test('三版红绿1（N-01）：旧题仅绑单一 criterion_id，显式检查项按各自 required/expected/source 精确匹配且区分缺来源与缺摘录', async ({ page }) => {
  const mixedSnapshot = {
    version: 1,
    published_by: 'owner',
    published_at: '2026-12-18T12:00:00Z',
    snapshot_sha256: 'f'.repeat(64),
    snapshot: {
      project_id: project,
      id: scenarioId,
      revision: 1,
      name: '财报金额与出处核对',
      goal: '核对旧题单判据与显式多来源检查项',
      suite_id: 'annual',
      suite_version_id: 'v3',
      suite_title: '年度财报问答',
      case_ids: ['legacy-rev', 'explicit-multi'],
      cases: [
        {
          id: 'legacy-rev',
          input_text: '旧格式：本年度合并收入是多少？',
          expected: '120 万元',
          critical: false,
          criterion_id: 'amount',
          result_checks: null,
          source: { source_id: 'financial-summary', version_id: 'v3', page: 2 },
        },
        {
          id: 'explicit-multi',
          input_text: '显式多出处：请给出收入金额并核对附注页码。',
          expected: '120 万元',
          critical: true,
          criterion_id: 'amount',
          source: { source_id: 'financial-summary', version_id: 'v3', page: 2 },
          result_checks: [
            {
              criterion_id: 'amount',
              required: true,
              expected: '120 万元',
              source: { source_id: 'financial-summary', version_id: 'v3', page: 2 },
            },
            {
              criterion_id: 'page',
              required: true,
              expected: null,
              source: { source_id: 'financial-summary', version_id: 'v3', page: 3 },
            },
            {
              criterion_id: 'excerpt',
              required: false,
              expected: null,
              source: { source_id: 'financial-summary', version_id: 'v3', page: 9 },
            },
            {
              criterion_id: 'refusal',
              required: false,
              expected: null,
              source: null,
            },
          ],
        },
      ],
      rule: {
        id: 'finance-checks',
        version_id: 'v3',
        criteria: [
          { id: 'amount', condition: '金额与单位必须与合并报表一致', method: 'amount' },
          { id: 'page', condition: '引用页码须指向对应来源页', method: 'citation_page' },
          { id: 'excerpt', condition: '需核对引用页摘录支持', method: null },
          { id: 'refusal', condition: '无法确认时应明确拒答', method: 'refusal' },
        ],
      },
      sources: publishedV1.snapshot.sources,
    },
  }

  await mockApi(page, {
    withAssessment: false,
    extraMap: {
      [api + '/scenarios/' + scenarioId + '/versions/1']: mixedSnapshot,
    },
  })

  await page.goto(`/portal/projects/${project}/evaluations/new?mode=trial&scenario=${scenarioId}&version=1&case=legacy-rev`)
  const preview = page.getByRole('complementary', { name: '本次评测预览' })
  const criteria = preview.locator('.p2-criterion')

  // Legacy case: ONLY 1 criterion (amount), NEVER page/excerpt/refusal, and NOT fabricated as 必核
  await expect(criteria).toHaveCount(1)
  await expect(criteria.nth(0)).toContainText('金额与单位')
  await expect(criteria.nth(0)).not.toContainText('必核')
  await expect(preview.locator('.p2-rules')).not.toContainText('引用页码')

  // Switch to explicit multi-source case
  await page.getByLabel('选择试跑题目').selectOption('explicit-multi')
  await expect(criteria).toHaveCount(4)
  await page.getByRole('button', { name: '查看来源' }).click()

  // Check 1 (amount): required, expected 120 万元, page 2 excerpt
  await expect(criteria.nth(0)).toContainText('金额与单位（必核）')
  await expect(criteria.nth(0)).toContainText('120 万元')
  await expect(criteria.nth(0)).toContainText('第 2 页')
  await expect(criteria.nth(0)).toContainText('合并财务摘要记载，本年度收入为 120 万元')

  // Check 2 (citation_page): required, NO fabricated 120 万元, OWN page 3 & page 3 excerpt (NOT page 2!)
  await expect(criteria.nth(1)).toContainText('引用页码（必核）')
  await expect(criteria.nth(1)).not.toContainText('120 万元')
  await expect(criteria.nth(1)).toContainText('第 3 页')
  await expect(criteria.nth(1)).toContainText('财务摘要统一使用万元作为列报单位')

  // Check 3 (missing excerpt): page 9 attached, explicitly reports missing excerpt
  await expect(criteria.nth(2)).toContainText('原文支持（辅助核对）')
  await expect(criteria.nth(2)).toContainText('第 9 页')
  await expect(criteria.nth(2)).toContainText(/缺摘录|未附正文摘录/)

  // Check 4 (missing source): no source attached, explicitly distinct from missing excerpt
  await expect(criteria.nth(3)).toContainText('拒答判断（辅助核对）')
  await expect(criteria.nth(3)).toContainText(/未附来源|无来源/)
})

test('三版红绿2：权限重查挂起暂停旧报价，降权恢复永久退役旧报价（禁不重新核价直接确认），迟到报价响应不恢复', async ({ page }) => {
  let currentRole: 'admin' | 'readonly' = 'admin'
  let holdRoleCheck = false
  let releaseRoleCheck: () => void = () => {}
  let roleCheckEntered: () => void = () => {}
  let holdPreview = false
  let releasePreview: () => void = () => {}
  let previewEntered: () => void = () => {}
  let previewCount = 0

  await mockApi(page, {
    withAssessment: true,
    override: async (route, pathname, method) => {
      if (method === 'GET' && pathname === api + '/agents/finance-bot/versions/v-smoke/connection') {
        if (holdRoleCheck) {
          roleCheckEntered?.()
          await new Promise<void>((resolve) => {
            releaseRoleCheck = resolve
          })
        }
        await route.fulfill({ json: makeConnection('v-smoke', currentRole) })
        return true
      }
      if (method === 'POST' && pathname.endsWith('/trial-batches/preview')) {
        previewCount += 1
        const body = route.request().postDataJSON() as { id: string; case_id: string }
        if (holdPreview) {
          previewEntered?.()
          await new Promise<void>((resolve) => {
            releasePreview = resolve
          })
        }
        await route.fulfill({
          json: makeServerPreview(String(previewCount).repeat(64), body.case_id, body.id),
        })
        return true
      }
      return false
    },
  })

  const preview = page.getByRole('complementary', { name: '本次评测预览' })
  await page.goto(`/portal/projects/${project}/evaluations/new?mode=trial&scenario=${scenarioId}&version=1`)
  await page.getByRole('button', { name: '核对服务端预览' }).click()
  await expect(preview).toContainText('¥0.25 CNY')
  expect(previewCount).toBe(1)
  await page.getByRole('button', { name: /确认本次预览/ }).click()
  await expect(page.getByRole('status').filter({ hasText: '已锁定本次预览确认' })).toBeVisible()

  // 1) Pending role recheck MUST hide BOTH confirmation AND active quote!
  holdRoleCheck = true
  const enteredPromise = new Promise<void>((resolve) => {
    roleCheckEntered = resolve
  })
  await page.waitForTimeout(1100)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await enteredPromise
  await expect(page.getByRole('status').filter({ hasText: '已锁定本次预览确认' })).toHaveCount(0)
  await expect(preview).not.toContainText('已核价')
  await expect(preview).not.toContainText('¥0.25 CNY')
  await expect(page.getByRole('button', { name: /核对服务端预览/ })).toBeDisabled()

  // Release with UNCHANGED admin role -> BOTH confirmation AND quote resume without re-fetching!
  holdRoleCheck = false
  releaseRoleCheck()
  await expect(page.getByRole('status').filter({ hasText: '已锁定本次预览确认' })).toBeVisible()
  await expect(preview).toContainText('¥0.25 CNY')
  expect(previewCount).toBe(1)

  // 2) Downgrade admin -> readonly -> restore admin: old quote MUST be permanently retired!
  currentRole = 'readonly'
  await page.waitForTimeout(1100)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByText('只读成员', { exact: false }).first()).toBeVisible()
  await expect(preview).not.toContainText('¥0.25 CNY')

  currentRole = 'admin'
  await page.waitForTimeout(1100)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByText('项目管理员', { exact: false }).first()).toBeVisible()
  // Old quote MUST NOT resurrect; confirm MUST remain disabled until user explicitly re-quotes!
  await expect(preview).not.toContainText('¥0.25 CNY')
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeDisabled()
  expect(previewCount).toBe(1)

  // Explicit fresh quote succeeds and unlocks confirm!
  await page.getByRole('button', { name: /核对服务端预览/ }).click()
  await expect(preview).toContainText('¥0.25 CNY')
  expect(previewCount).toBe(2)
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeEnabled()

  // 3) Late preview response arriving AFTER role downgraded to readonly MUST be discarded!
  holdPreview = true
  const previewInFlight = new Promise<void>((resolve) => {
    previewEntered = resolve
  })
  await page.getByRole('button', { name: /核对服务端预览/ }).click()
  await previewInFlight
  currentRole = 'readonly'
  await page.waitForTimeout(1100)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByText('只读成员', { exact: false }).first()).toBeVisible()
  holdPreview = false
  releasePreview()
  await page.waitForTimeout(200)
  await expect(preview).not.toContainText('333333333333')
  await expect(preview).not.toContainText('已核价')
})

test('三版红绿3：selection.lookup 与执行参数篡改拦截；缺 pricing/畸形 200 不崩溃不漏内部错且可重试成功', async ({ page }) => {
  const pageErrors: string[] = []
  page.on('pageerror', (err) => pageErrors.push(err.message))

  let modeCase: 'bad_date' | 'bad_page' | 'bad_marker' | 'missing_pricing' | 'bad_micros' | 'ok' = 'bad_date'

  await mockApi(page, {
    withAssessment: true,
    override: async (route, pathname, method) => {
      if (method === 'POST' && pathname.endsWith('/trial-batches/preview')) {
        const body = route.request().postDataJSON() as { id: string; case_id: string }
        const base = makeServerPreview('d'.repeat(64), body.case_id, body.id)
        if (modeCase === 'bad_date') {
          base.plan.selection.lookup.business_date = '2025-01-01'
          await route.fulfill({ json: base })
          return true
        }
        if (modeCase === 'bad_page') {
          base.plan.selection.lookup.source.page = 3
          await route.fulfill({ json: base })
          return true
        }
        if (modeCase === 'bad_marker') {
          base.plan.selection.apply_marker = true
          await route.fulfill({ json: base })
          return true
        }
        if (modeCase === 'missing_pricing') {
          const malformed = { plan_sha256: 'd'.repeat(64), plan: { ...base.plan, pricing: undefined } }
          await route.fulfill({ json: malformed })
          return true
        }
        if (modeCase === 'bad_micros') {
          const bad = structuredClone(base)
          bad.plan.pricing.participant.reserve_micros = -5
          await route.fulfill({ json: bad })
          return true
        }
        await route.fulfill({ json: base })
        return true
      }
      return false
    },
  })

  await page.goto(`/portal/projects/${project}/evaluations/new?mode=trial&scenario=${scenarioId}&version=1`)
  const goalInput = page.getByLabel('评测目标', { exact: true })
  await goalInput.fill('保留用户输入目标用于重试核验')

  // 1) Tampered selection.lookup.business_date -> rejected
  await page.getByRole('button', { name: '核对服务端预览' }).click()
  await expect(page.getByRole('alert').filter({ hasText: /不符|失配|异常|校验未通过/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeDisabled()

  // 2) Tampered selection.lookup.source.page -> rejected
  modeCase = 'bad_page'
  await page.getByRole('button', { name: /核对服务端预览/ }).click()
  await expect(page.getByRole('alert').filter({ hasText: /不符|失配|异常|校验未通过/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeDisabled()

  // 3) Tampered selection.apply_marker -> rejected
  modeCase = 'bad_marker'
  await page.getByRole('button', { name: /核对服务端预览/ }).click()
  await expect(page.getByRole('alert').filter({ hasText: /不符|失配|异常|校验未通过/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeDisabled()

  // 4) Missing pricing in 200 -> MUST NOT crash (main stays mounted, zero pageerror, no JS TypeError leak, input preserved!)
  modeCase = 'missing_pricing'
  await page.getByRole('button', { name: /核对服务端预览/ }).click()
  await expect(page.locator('main')).toHaveCount(1)
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.locator('.p2-page')).not.toContainText(/TypeError|Cannot read|undefined/i)
  await expect(goalInput).toHaveValue('保留用户输入目标用于重试核验')
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeDisabled()

  // 5) Invalid negative micros -> rejected without crash
  modeCase = 'bad_micros'
  await page.getByRole('button', { name: /核对服务端预览/ }).click()
  await expect(page.locator('main')).toHaveCount(1)
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeDisabled()

  // 6) Retry when server recovers -> succeeds cleanly!
  modeCase = 'ok'
  await page.getByRole('button', { name: /核对服务端预览/ }).click()
  await expect(page.getByRole('complementary', { name: '本次评测预览' })).toContainText('¥0.25 CNY')
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeEnabled()
  expect(pageErrors).toEqual([])
})

test('三版红绿4（N-02/N-07）：1440×900 本地与导入中英默认态主操作完整在首屏，无效方案深链不误报仅草稿', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await mockApi(page, { withAssessment: false })

  const foldChecks: Array<{ url: string; btn: RegExp }> = [
    { url: '/portal/new?mode=local&lang=zh', btn: /^检查这一题$/ },
    { url: '/portal/new?mode=local&lang=en', btn: /^Check answer$/ },
    { url: '/portal/new?mode=import&lang=zh', btn: /^导入并本地检查$/ },
    { url: '/portal/new?mode=import&lang=en', btn: /^Import and check locally$/ },
  ]
  const states = []
  for (const item of foldChecks) {
    await page.goto(item.url)
    const btn = page.getByRole('complementary').getByRole('button', { name: item.btn })
    await expect(page.getByRole('button', { name: /账号菜单|Account menu/ })).toBeVisible()
    await expect(btn).toHaveCount(1)
    await expect(btn).toBeVisible()
    const box = await btn.boundingBox()
    expect(box).not.toBeNull()
    expect(box!.y + box!.height).toBeLessThanOrEqual(900)
    expect(box!.y).toBeGreaterThanOrEqual(0)
    const hit = await btn.evaluate(el => {
      const box = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
    })
    expect(hit).toBe(true)
    states.push({ url: item.url, box, hit, scrollY: await page.evaluate(() => window.scrollY) })
  }
  await info.attach('live-first-fold', { contentType: 'application/json', body: JSON.stringify(states) })

  // N-07: Invalid scenario deep-link version control MUST NOT display "未发布（仅草稿）"
  await page.goto(`/portal/projects/${project}/evaluations/new?mode=trial&scenario=${missingScenarioId}&version=999&lang=zh`)
  await expect(page.getByRole('alert').filter({ hasText: missingScenarioId })).toBeVisible()
  const versionSelect = page.getByLabel('已发布版本')
  await expect(versionSelect).not.toContainText('未发布（仅草稿）')
  await expect(versionSelect).toContainText(/重选有效方案|方案无效/)
})

test('四版红绿1（阻断1）：项目列表/项目详情/版本连接三类权限回读 503 不沿用旧报价或退回本地确认，迟到响应丢弃，同权限重试恢复但确认不复活、变权强制重核', async ({ page }) => {
  let currentRole: 'admin' | 'readonly' = 'admin'
  let failProjects = false
  let failDetail = false
  let failConn = false
  let holdPreview = false
  let releasePreview: () => void = () => {}
  let previewEntered: () => void = () => {}
  let previewCount = 0

  await mockApi(page, {
    withAssessment: true,
    override: async (route, pathname, method) => {
      if (method === 'GET' && pathname === '/api/v1/projects') {
        if (failProjects) {
          await route.fulfill({ status: 503, json: { detail: 'projects list 503' } })
          return true
        }
        return false
      }
      if (method === 'GET' && pathname === api) {
        if (failDetail) {
          await route.fulfill({ status: 503, json: { detail: 'project detail 503' } })
          return true
        }
        return false
      }
      if (method === 'GET' && pathname === api + '/agents/finance-bot/versions/v-smoke/connection') {
        if (failConn) {
          await route.fulfill({ status: 503, json: { detail: 'version connection 503' } })
          return true
        }
        await route.fulfill({ json: makeConnection('v-smoke', currentRole) })
        return true
      }
      if (method === 'POST' && pathname.endsWith('/trial-batches/preview')) {
        previewCount += 1
        const body = route.request().postDataJSON() as { id: string; case_id: string }
        if (holdPreview) {
          previewEntered?.()
          await new Promise<void>((resolve) => {
            releasePreview = resolve
          })
        }
        await route.fulfill({
          json: makeServerPreview(String(previewCount).repeat(64), body.case_id, body.id),
        })
        return true
      }
      return false
    },
  })

  const preview = page.getByRole('complementary', { name: '本次评测预览' })
  const goalInput = page.getByLabel('评测目标', { exact: true })
  await page.goto(`/portal/projects/${project}/evaluations/new?mode=trial&scenario=${scenarioId}&version=1`)
  await goalInput.fill('保留用户输入用于权限503重试验证')
  await page.getByRole('button', { name: '核对服务端预览' }).click()
  await expect(preview).toContainText('¥0.25 CNY')
  await expect(preview).toContainText('111111111111')
  expect(previewCount).toBe(1)
  await page.getByRole('button', { name: /确认本次预览/ }).click()
  await expect(page.getByRole('status').filter({ hasText: '已锁定本次预览确认' })).toBeVisible()

  // 1A: Version connection returns 503 while cache still has old data
  failConn = true
  await page.waitForTimeout(1100)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByRole('alert').first()).toBeVisible()
  // Old quote, digest, and confirmation MUST NOT remain valid, confirm & verify disabled, input preserved!
  await expect(preview).not.toContainText('已核价')
  await expect(preview).not.toContainText('¥0.25 CNY')
  await expect(preview).not.toContainText('111111111111')
  await expect(page.getByRole('status').filter({ hasText: '已锁定本次预览确认' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeDisabled()
  await expect(page.getByRole('button', { name: /核对服务端预览/ })).toBeDisabled()
  await expect(goalInput).toHaveValue('保留用户输入用于权限503重试验证')

  // Retry succeeds with SAME admin authority -> valid quote resumes (0 extra POST!), old confirmation stays invalidated!
  failConn = false
  await page.getByRole('button', { name: '重试读取' }).first().click()
  await expect(preview).toContainText('已核价')
  await expect(preview).toContainText('¥0.25 CNY')
  await expect(preview).toContainText('111111111111')
  expect(previewCount).toBe(1)
  await expect(page.getByRole('status').filter({ hasText: '已锁定本次预览确认' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeEnabled()

  // Re-confirm, then 1B: Project detail returns 503 -> retry succeeds with CHANGED role (readonly) -> old quote permanently retired!
  await page.getByRole('button', { name: /确认本次预览/ }).click()
  await expect(page.getByRole('status').filter({ hasText: '已锁定本次预览确认' })).toBeVisible()
  failDetail = true
  await page.waitForTimeout(1100)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(preview).not.toContainText('已核价')
  await expect(preview).not.toContainText('¥0.25 CNY')
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeDisabled()

  failDetail = false
  currentRole = 'readonly'
  await page.getByRole('button', { name: '重试读取' }).first().click()
  await expect(page.getByText('只读成员', { exact: false }).first()).toBeVisible()
  await expect(preview).not.toContainText('已核价')
  await expect(preview).not.toContainText('¥0.25 CNY')
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeDisabled()

  // Restore admin -> old quote STILL retired, confirm disabled until fresh POST!
  currentRole = 'admin'
  await page.waitForTimeout(1100)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByText('项目管理员', { exact: false }).first()).toBeVisible()
  await expect(preview).not.toContainText('¥0.25 CNY')
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeDisabled()
  expect(previewCount).toBe(1)

  // Fresh POST succeeds -> confirm enabled
  await page.getByRole('button', { name: /核对服务端预览/ }).click()
  await expect(preview).toContainText('222222222222')
  expect(previewCount).toBe(2)
  await page.getByRole('button', { name: /确认本次预览/ }).click()
  await expect(page.getByRole('status').filter({ hasText: '已锁定本次预览确认' })).toBeVisible()

  // 1C: Project list returns 503 -> retry succeeds with SAME admin authority -> old confirmation MUST NOT resurrect!
  failProjects = true
  await page.waitForTimeout(1100)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByRole('button', { name: /重试/ }).first()).toBeVisible()
  failProjects = false
  await page.getByRole('button', { name: /重试/ }).first().click()
  await expect(preview).toContainText('222222222222')
  expect(previewCount).toBe(2)
  await expect(page.getByRole('status').filter({ hasText: '已锁定本次预览确认' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeEnabled()

  // 1D: Late preview response arriving AFTER connection 503 failure is discarded and NEVER appears after retry!
  holdPreview = true
  const inFlight = new Promise<void>((resolve) => {
    previewEntered = resolve
  })
  await page.getByRole('button', { name: /核对服务端预览/ }).click()
  await inFlight
  failConn = true
  await page.waitForTimeout(1100)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByRole('alert').first()).toBeVisible()
  holdPreview = false
  releasePreview()
  await page.waitForTimeout(200)
  await expect(preview).not.toContainText('333333333333')
  failConn = false
  await page.getByRole('button', { name: '重试读取' }).first().click()
  await page.waitForTimeout(150)
  await expect(preview).not.toContainText('333333333333')
  await expect(preview).not.toContainText('已核价')
})

test('四版红绿2（阻断2）：已知费项逐项预留不足（150000/0+未知10000、差1微单位、他项掩盖不足）须拒单禁确认并支持重试恢复', async ({ page }) => {
  type EdgeMode = 'under_zero' | 'off_by_one' | 'masked_by_lookup' | 'lookup_under' | 'evaluator_actual_under' | 'coherent_ok'
  let edgeMode: EdgeMode = 'under_zero'

  await mockApi(page, {
    withAssessment: true,
    override: async (route, pathname, method) => {
      if (method === 'POST' && pathname.endsWith('/trial-batches/preview')) {
        const body = route.request().postDataJSON() as { id: string; case_id: string }
        const base = makeServerPreview('e'.repeat(64), body.case_id, body.id)
        if (edgeMode === 'under_zero') {
          base.plan.pricing.participant.charge.amount_micros = 150000
          base.plan.pricing.participant.reserve_micros = 0
          base.plan.pricing.evaluator.charge.kind = 'unknown'
          base.plan.pricing.evaluator.charge.amount_micros = null
          base.plan.pricing.evaluator.reserve_micros = 10000
        } else if (edgeMode === 'off_by_one') {
          base.plan.pricing.participant.charge.amount_micros = 150000
          base.plan.pricing.participant.reserve_micros = 149999
          base.plan.pricing.evaluator.reserve_micros = 10000
        } else if (edgeMode === 'masked_by_lookup') {
          base.plan.pricing.lookup.charge.amount_micros = 0
          base.plan.pricing.lookup.reserve_micros = 500000
          base.plan.pricing.participant.charge.amount_micros = 150000
          base.plan.pricing.participant.reserve_micros = 149999
        } else if (edgeMode === 'lookup_under') {
          base.plan.pricing.lookup.charge.amount_micros = 10000
          base.plan.pricing.lookup.reserve_micros = 9999
        } else if (edgeMode === 'evaluator_actual_under') {
          base.plan.pricing.evaluator.charge = {
            kind: 'actual',
            currency: 'CNY',
            amount_micros: 50000,
            source: 'local-fixture-rates',
          }
          base.plan.pricing.evaluator.reserve_micros = 49999
        } else {
          base.plan.pricing.participant.charge.amount_micros = 150000
          base.plan.pricing.participant.reserve_micros = 150000
          base.plan.pricing.evaluator.charge.kind = 'unknown'
          base.plan.pricing.evaluator.charge.amount_micros = null
          base.plan.pricing.evaluator.reserve_micros = 10000
        }
        await route.fulfill({ json: base })
        return true
      }
      return false
    },
  })

  const preview = page.getByRole('complementary', { name: '本次评测预览' })
  const goalInput = page.getByLabel('评测目标', { exact: true })
  await page.goto(`/portal/projects/${project}/evaluations/new?mode=trial&scenario=${scenarioId}&version=1`)
  await goalInput.fill('保留用户输入验证逐项预留守卫')
  await page.getByLabel('费用预算上限').fill('0.01')

  for (const mode of ['under_zero', 'off_by_one', 'masked_by_lookup', 'lookup_under', 'evaluator_actual_under'] as EdgeMode[]) {
    edgeMode = mode
    await page.getByRole('button', { name: /核对服务端预览/ }).click()
    await expect(page.getByRole('alert').first()).toBeVisible()
    await expect(preview).not.toContainText('已核价')
    await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeDisabled()
    await expect(goalInput).toHaveValue('保留用户输入验证逐项预留守卫')
  }

  // Coherent quote (0.15 known/0.15 reserve + 0.01 unknown reserve = 0.16 CNY)
  edgeMode = 'coherent_ok'
  await page.getByRole('button', { name: /核对服务端预览/ }).click()
  await expect(preview).toContainText('已核价')
  await expect(preview).toContainText('¥0.16 CNY')
  // Cap 0.01 and 0.15 still blocked; cap 0.16 exact match enabled; USD still blocked!
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeDisabled()
  await page.getByLabel('费用预算上限').fill('0.15')
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeDisabled()
  await page.getByLabel('费用预算上限').fill('0.16')
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeEnabled()
  await page.getByLabel('币种').selectOption('USD')
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeDisabled()
})

test('四版红绿3（排版归并）：1920/1440/1366/360 中英默认本地可见字号 <= 8 档，1440 本地及导入默认/填入后首屏可见', async ({ page }) => {
  await mockApi(page, { authenticated: false })

  for (const width of [1920, 1440, 1366, 360]) {
    for (const lang of ['zh', 'en'] as const) {
      await page.setViewportSize({ width, height: width === 360 ? 800 : 900 })
      await page.goto(`/portal/new?mode=local&lang=${lang}`)
      await expect(page.locator('.p2-preview-question h3')).toBeVisible()
      const census = await page.evaluate(() => {
        const section = document.querySelector('.p2-page')
        if (!section) return { tiers: [], overflow: true }
        const sizes = new Set<string>()
        const isVisible = (el: Element): boolean => {
          const st = getComputedStyle(el)
          if (st.visibility !== 'visible' || st.display === 'none') return false
          if (el.closest('script,style,svg,[hidden],[inert],.sr-only')) return false
          for (let cur: Element | null = el; cur && cur !== section.parentElement; cur = cur.parentElement) {
            if (getComputedStyle(cur).opacity === '0') return false
          }
          return true
        }
        const record = (el: Element, text: string, rects: DOMRectList) => {
          if (!text.trim() || !isVisible(el)) return
          if ([...rects].some((r) => r.width > 1 && r.height > 1)) {
            sizes.add(getComputedStyle(el).fontSize)
          }
        }
        const walker = document.createTreeWalker(section, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!node.textContent?.trim() || !node.parentElement) continue
          const range = document.createRange()
          range.selectNodeContents(node)
          record(node.parentElement, node.textContent, range.getClientRects())
        }
        for (const ctrl of section.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input,select,textarea')) {
          const text =
            ctrl instanceof HTMLSelectElement
              ? ctrl.selectedOptions[0]?.textContent || ctrl.value || ''
              : ctrl.value || ctrl.placeholder || ''
          record(ctrl, text, ctrl.getClientRects())
        }
        return {
          tiers: [...sizes].sort((a, b) => parseFloat(a) - parseFloat(b)),
          overflow: document.documentElement.scrollWidth > window.innerWidth,
        }
      })
      expect(census.overflow, `${width} ${lang} overflow`).toBe(false)
      expect(census.tiers.length, `${width} ${lang} tiers: ${census.tiers.join(',')}`).toBeLessThanOrEqual(8)
      expect(census.tiers).not.toContain('12.5px')
      expect(census.tiers).not.toContain('16.5px')
    }
  }

  // 1440x900 Import EN after clicking "Fill example record" MUST still show full CTA button above fold!
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/portal/new?mode=import&lang=en')
  await page.getByRole('button', { name: 'Fill example record' }).click()
  const btn = page.getByRole('button', { name: 'Import and check locally' })
  const box = await btn.boundingBox()
  expect(box).not.toBeNull()
  expect(box!.y + box!.height).toBeLessThanOrEqual(900)
})

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

test('五版红绿1（交错权限与资格变化）：详情503与只读双到达顺序、角色不变资格变化、快速重试均永久退役旧报价，须重核后确认', async ({ page }) => {
  type InterleaveMode =
    | 'normal'
    | 'detail503-then-readonly'
    | 'readonly-then-detail503'
    | 'detail503-then-nosmoke'
  let ilMode: InterleaveMode = 'normal'
  let previewCount = 0
  let firstDone = deferred()
  let releaseSecond = deferred()

  await mockApi(page, {
    withAssessment: true,
    override: async (route, pathname, method) => {
      if (method === 'GET' && pathname === api) {
        if (ilMode === 'detail503-then-readonly' || ilMode === 'detail503-then-nosmoke') {
          await route.fulfill({ status: 503, json: { detail: 'detail 503 first' } })
          firstDone.resolve()
          return true
        }
        if (ilMode === 'readonly-then-detail503') {
          await releaseSecond.promise
          await route.fulfill({ status: 503, json: { detail: 'detail 503 second' } })
          return true
        }
        return false
      }
      if (method === 'GET' && pathname === api + '/agents/finance-bot/versions/v-smoke/connection') {
        if (ilMode === 'detail503-then-readonly') {
          await releaseSecond.promise
          await route.fulfill({ json: makeConnection('v-smoke', 'readonly') })
          return true
        }
        if (ilMode === 'readonly-then-detail503') {
          await route.fulfill({ json: makeConnection('v-smoke', 'readonly') })
          firstDone.resolve()
          return true
        }
        if (ilMode === 'detail503-then-nosmoke') {
          await releaseSecond.promise
          const noSmoke = makeConnection('v-smoke', 'member')
          noSmoke.access.can_run_local_smoke = false
          noSmoke.access.status = 'unsupported_version'
          await route.fulfill({ json: noSmoke })
          return true
        }
        await route.fulfill({ json: makeConnection('v-smoke', 'member') })
        return true
      }
      if (method === 'POST' && pathname.endsWith('/trial-batches/preview')) {
        previewCount += 1
        const body = route.request().postDataJSON() as { id: string; case_id: string }
        await route.fulfill({
          json: makeServerPreview(String(previewCount).repeat(64), body.case_id, body.id),
        })
        return true
      }
      return false
    },
  })

  const preview = page.getByRole('complementary', { name: '本次评测预览' })
  await page.goto(`/portal/projects/${project}/evaluations/new?mode=trial&scenario=${scenarioId}&version=1`)

  const quoteAndConfirm = async (expectedCount: number) => {
    await page.getByRole('button', { name: /核对服务端预览/ }).click()
    await expect(preview).toContainText(String(expectedCount).repeat(12))
    expect(previewCount).toBe(expectedCount)
    await page.getByRole('button', { name: /确认本次预览/ }).click()
    await expect(page.getByRole('status').filter({ hasText: '已锁定本次预览确认' })).toBeVisible()
  }

  // Run all 3 interleaved failure+change scenarios!
  const cases: Array<{ mode: InterleaveMode; prevQuoteIdx: number }> = [
    { mode: 'detail503-then-readonly', prevQuoteIdx: 1 },
    { mode: 'readonly-then-detail503', prevQuoteIdx: 2 },
    { mode: 'detail503-then-nosmoke', prevQuoteIdx: 3 },
  ]

  for (const c of cases) {
    await quoteAndConfirm(c.prevQuoteIdx)
    firstDone = deferred()
    releaseSecond = deferred()
    ilMode = c.mode
    await page.waitForTimeout(1100)
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await firstDone.promise
    await page.waitForTimeout(100)
    releaseSecond.resolve()
    await expect(page.getByRole('alert').first()).toBeVisible()
    // F4-03 check during 503 failure: guidance MUST NOT tell user to click the disabled quote button
    await expect(page.locator('.p2-server-box')).not.toContainText('可点击下方按钮核对')
    await expect(page.locator('.p2-server-box')).toContainText('重试读取')
    await expect(preview).not.toContainText('已核价')
    await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeDisabled()

    // Retry restores normal member+smoke -> old quote MUST stay permanently retired (cannot confirm without fresh POST!)
    ilMode = 'normal'
    await page.getByRole('button', { name: '重试读取' }).first().click()
    await expect(page.getByText('权限变化 · 需重核价').first()).toBeVisible()
    await expect(preview).not.toContainText(String(c.prevQuoteIdx).repeat(12))
    await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeDisabled()
    expect(previewCount).toBe(c.prevQuoteIdx)
  }

  // Final fresh quote + confirm succeeds cleanly!
  await quoteAndConfirm(4)
})

test('五版红绿2（P02 列表重查等待提示）：中英与 360 滚动下显示单一 role=status 无数据泄漏，完成与失败后不残留', async ({ page }) => {
  let holdList = false
  let failList = false
  let listEntered = deferred()
  let listRelease = deferred()

  await mockApi(page, {
    withAssessment: true,
    override: async (route, pathname, method) => {
      if (method === 'GET' && pathname === '/api/v1/projects') {
        if (holdList) {
          listEntered.resolve()
          await listRelease.promise
        }
        if (failList) {
          await route.fulfill({ status: 503, json: { detail: 'list 503' } })
          return true
        }
        return false
      }
      return false
    },
  })

  // 1) Desktop ZH scrolled down (scrollY = 380) -> waiting notice visible in viewport, zero project data leaked!
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`/portal/projects/${project}/evaluations/new?mode=trial&scenario=${scenarioId}&version=1&lang=zh`)
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeEnabled()
  await page.evaluate(() => window.scrollTo(0, 380))

  holdList = true
  listEntered = deferred()
  listRelease = deferred()
  await page.waitForTimeout(1100)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await listEntered.promise

  const zhWait = page.getByRole('status').filter({ hasText: '正在核对项目访问权限，预览已暂停。' })
  await expect(zhWait).toHaveCount(1)
  await expect(zhWait).toBeVisible()
  // Protected content is hidden + inert, visible text leaks NO project name/id!
  const visibleDuringWait = await page.locator('main').innerText()
  expect(visibleDuringWait).toContain('正在核对项目访问权限，预览已暂停。')
  expect(visibleDuringWait).not.toContain('财报问答验证项目')
  expect(visibleDuringWait).not.toContain('已核价')
  const waitBox = await zhWait.boundingBox()
  expect(waitBox).not.toBeNull()
  expect(waitBox!.y).toBeGreaterThanOrEqual(0)
  expect(waitBox!.y + waitBox!.height).toBeLessThanOrEqual(900)

  // Release 200 -> waiting notice disappears, workspace restored!
  holdList = false
  listRelease.resolve()
  await expect(zhWait).toHaveCount(0)
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeEnabled()

  // 2) List 503 -> waiting notice does NOT linger, failure & retry visible!
  failList = true
  await page.waitForTimeout(1100)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(zhWait).toHaveCount(0)
  await expect(page.getByRole('button', { name: '重试读取' }).first()).toBeVisible()
  failList = false
  await page.getByRole('button', { name: '重试读取' }).first().click()
  await expect(page.getByRole('button', { name: /确认本次预览/ })).toBeEnabled()

  // 3) Mobile 360x800 EN -> single EN role=status waiting notice visible, zero horizontal overflow!
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto(`/portal/projects/${project}/evaluations/new?mode=trial&scenario=${scenarioId}&version=1&lang=en`)
  await expect(page.getByRole('button', { name: /Confirm preview only/ })).toBeEnabled()
  holdList = true
  listEntered = deferred()
  listRelease = deferred()
  await page.waitForTimeout(1100)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await listEntered.promise
  const enWait = page.getByRole('status').filter({ hasText: 'Checking project access. Preview paused.' })
  await expect(enWait).toHaveCount(1)
  await expect(enWait).toBeVisible()
  const overflow360 = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
  expect(overflow360).toBe(false)
  holdList = false
  listRelease.resolve()
  await expect(enWait).toHaveCount(0)
})
