import { expect, test, type Page, type Route } from '@playwright/test'

const project = 'finance-team'
const scenario = '00000000-0000-4000-8000-000000000051'
const directory = '/portal/projects/' + project + '/scenarios'
const api = '/api/v1/projects/' + project
const published = {
  version: 1,
  published_by: 'owner',
  published_at: '2026-12-17T11:00:00Z',
  snapshot_sha256: 'a'.repeat(64),
  snapshot: {
    project_id: project, id: scenario, revision: 1, name: '财报场景', goal: '核对年度合并收入',
    suite_id: 'annual', suite_version_id: 'v3', suite_title: '年度财报题本',
    case_ids: ['revenue', 'unit'],
    cases: [{ id: 'revenue', input_text: '本年度合并收入是多少？', expected: '120 万元', critical: true,
      criterion_id: 'amount', source: { source_id: 'report', version_id: '2025-final', page: 2 } },
    { id: 'unit', input_text: '合并报表的收入单位是什么？', expected: '万元', critical: false, criterion_id: 'amount' }],
    rule: { id: 'financial-checks', version_id: 'r2', criteria: [{ id: 'amount', condition: '金额与合并报表一致' }] },
    sources: [{ source_id: 'report', version_id: '2025-final', page: 2, title: '合并报表',
      text: '年度合并收入为 120 万元。', sha256: 'b'.repeat(64) }],
  },
}
const draft = {
  project_id: project, id: scenario, revision: 3, name: '财报场景', goal: '新版草稿目标',
  suite_id: 'annual', suite_version_id: 'v5', case_ids: ['margin'],
}
const draftSuite = {
  suite_id: 'annual', version_id: 'v5', title: '新版题本',
  rule: published.snapshot.rule, sources: published.snapshot.sources,
  cases: [{ ...published.snapshot.cases[0], id: 'margin', input_text: '本期毛利率是多少？' }],
}

async function mockProject(page: Page, override?: (route: Route, pathname: string) => Promise<boolean>) {
  const summary = ({ version, published_at, published_by, snapshot_sha256 }: typeof published) =>
    ({ version, published_at, published_by, snapshot_sha256 })
  const response = new Map<string, unknown>([
    ['/api/v1/auth/me', { authenticated: true, user: {
      id: 'fixture-reviewer', subject: 'owner', email: 'owner@example.test', display_name: '项目成员',
      default_role: 'admin', auth_method: 'password',
    } }],
    ['/api/v1/projects', [{ id: project, name: '财报项目' }]],
    [api, { id: project, name: '财报项目', member_role: 'member', environments: [], agents: [], versions: [] }],
    [api + '/scenarios', [draft]],
    [api + '/scenarios/' + scenario, draft],
    [api + '/scenarios/' + scenario + '/versions', [summary(published)]],
    [api + '/scenarios/' + scenario + '/versions/1', published],
    [api + '/suite-versions', [
      { suite_id: 'annual', version_id: 'v3', title: '年度财报题本' },
      { suite_id: 'annual', version_id: 'v5', title: '新版题本' },
    ]],
    [api + '/suites/annual/versions/v5', draftSuite],
  ])
  await page.route('**/api/v1/**', async route => {
    const pathname = new URL(route.request().url()).pathname
    if (await override?.(route, pathname)) return
    const value = response.get(pathname)
    await route.fulfill(value === undefined ? { status: 404, json: { detail: 'Not found' } } : { json: value })
  })
}

test('从已授权项目选择真实发布版并核对旧版题本、规则和原文', async ({ page }) => {
  await mockProject(page)
  await page.goto(directory)
  await expect(page.getByRole('heading', { name: '场景与标准', exact: true })).toBeVisible({ timeout: 4000 })
  await page.getByRole('link', { name: '财报场景', exact: true }).click()
  await page.getByRole('link', { name: '选择发布版本 v1', exact: true }).click()
  await expect(page).toHaveURL(directory + '/' + scenario + '/versions/1')
  await expect(page.getByText('核对年度合并收入', { exact: true })).toBeVisible()
  await expect(page.getByText('年度财报题本', { exact: true })).toBeVisible()
  await expect(page.getByText('金额与合并报表一致', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: '查看题本与原文', exact: true }).click()
  await expect(page.getByText('年度合并收入为 120 万元。', { exact: true })).toBeVisible()
  await expect(page.getByText('新版草稿目标', { exact: true })).toHaveCount(0)
})

test('草稿冲突后刷新修订仍保留输入，提交需要再次确认', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  const path = api + '/scenarios/' + scenario
  const sent: unknown[] = []
  let current = { ...draft }
  let conflictListReads = 0
  let releaseDraft!: () => void
  const newerDraft = new Promise<void>(resolve => { releaseDraft = resolve })
  await mockProject(page, async (request, pathname) => {
    if (pathname === api + '/suite-versions') {
      const summaries = [{ suite_id: 'annual', version_id: 'v5', title: '新版题本' }]
      if (current.revision >= 4 && ++conflictListReads > 1) {
        summaries.push({ suite_id: 'annual', version_id: 'v6', title: '新发布题本' })
      }
      await request.fulfill({ json: summaries })
      if (conflictListReads === 1) releaseDraft()
      return true
    }
    if (pathname === api + '/suites/annual/versions/v6') {
      await request.fulfill({ json: { ...draftSuite, version_id: 'v6' } })
      return true
    }
    if (pathname !== path) return false
    if (request.request().method() === 'PUT') {
      const body = request.request().postDataJSON()
      sent.push(body)
      if (sent.length === 1) {
        current = { ...draft, revision: 4, name: '同事更新的场景名称', suite_version_id: 'v6' }
        await request.fulfill({ status: 409, json: { code: 'SCENARIO_REVISION_CONFLICT' } })
      } else {
        current = { ...current, ...body, revision: 5 }
        await request.fulfill({ json: current })
      }
    } else {
      if (current.revision === 4) await newerDraft
      await request.fulfill({ json: current })
    }
    return true
  })
  await page.goto(directory + '/' + scenario + '?lang=en')
  await page.getByRole('button', { name: 'Edit draft', exact: true }).click({ timeout: 4000 })
  await expect.poll(() => page.getByRole('combobox', { name: 'Test set version' }).evaluate(select => {
    const fieldset = select.closest('fieldset')!
    const pane = select.closest('.scenario-pane')!
    return select.getBoundingClientRect().right <= Math.min(fieldset.getBoundingClientRect().right, pane.getBoundingClientRect().right - 8) &&
      document.documentElement.scrollWidth <= innerWidth
  })).toBe(true)
  await page.getByLabel('Scope and goal', { exact: true }).fill('我的目标改动')
  await page.getByRole('button', { name: 'Save draft', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('The draft revision has changed')
  await expect(page.getByLabel('Scope and goal', { exact: true })).toHaveValue('我的目标改动')
  await page.getByRole('button', { name: 'Keep my changes and use the latest revision', exact: true }).click()
  await expect(page.getByLabel('Scenario name', { exact: true })).toHaveValue('同事更新的场景名称')
  await expect(page.getByRole('combobox', { name: 'Test set version' })).toHaveValue('annual/v6', { timeout: 4000 })
  expect(conflictListReads).toBe(2)
  expect(sent).toHaveLength(1)
  await page.getByRole('button', { name: 'Save draft', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Draft saved.' })).toBeVisible()
  expect(sent[1]).toMatchObject({ expected_revision: 4, suite_version_id: 'v6', name: '同事更新的场景名称', goal: '我的目标改动' })
})

test('版本失效保留明确地址，题本版本不符时阻止保存并可重试', async ({ page }) => {
  let matching = false
  let writes = 0
  let versionReads = 0
  await mockProject(page, async (request, pathname) => {
    if (request.request().method() === 'PUT') writes++
    if (pathname.startsWith(api + '/scenarios/' + scenario + '/versions/')) versionReads++
    if (pathname !== api + '/suites/annual/versions/v5') return false
    await request.fulfill({ json: matching ? draftSuite : { ...draftSuite, version_id: 'v4' } })
    return true
  })
  const stale = directory + '/' + scenario + '/versions/8'
  await page.goto(stale)
  await expect(page.getByRole('alert')).toContainText('记录不存在或无权访问')
  await expect(page).toHaveURL(stale)
  expect(versionReads).toBe(1)
  await page.getByRole('link', { name: '返回版本列表' }).click()
  await page.getByRole('button', { name: '编辑草稿' }).click()
  await expect(page.getByRole('alert')).toContainText('无法核对所选题本版本')
  await page.getByLabel('适用目标', { exact: true }).fill('保留这次目标')
  await expect(page.getByRole('button', { name: '保存草稿' })).toBeDisabled()
  matching = true
  await page.getByRole('button', { name: '刷新依据' }).click()
  await expect(page.getByRole('button', { name: '保存草稿' })).toBeEnabled()
  await expect(page.getByLabel('适用目标', { exact: true })).toHaveValue('保留这次目标')
  expect(writes).toBe(0)
})

test('授权撤回时，正在读取的旧发布内容不会进入界面', async ({ page }) => {
  let permitted = true
  let release!: () => void
  let started!: () => void
  const inFlight = new Promise<void>(resolve => { started = resolve })
  const held = new Promise<void>(resolve => { release = resolve })
  await mockProject(page, async (request, pathname) => {
    if (pathname === '/api/v1/projects' && !permitted) {
      await request.fulfill({ json: [] })
      return true
    }
    if (pathname !== api + '/scenarios/' + scenario + '/versions/1') return false
    started()
    await held
    await request.fulfill({ json: published }).catch(() => {})
    return true
  })
  await page.goto(directory + '/' + scenario)
  await page.getByRole('link', { name: '选择发布版本 v1', exact: true }).click()
  await inFlight
  permitted = false
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  try {
    await expect(page.getByText('项目不存在或无权访问。', { exact: true })).toBeVisible()
  } finally {
    release()
  }
  await expect(page.getByText('核对年度合并收入', { exact: true })).toHaveCount(0)
  await expect(page.getByText(published.snapshot.rule.criteria[0].condition, { exact: true })).toHaveCount(0)
})

test('场景读取失败可由用户重试，加载中不展示未核对的方案', async ({ page }) => {
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  let attempts = 0
  await mockProject(page, async (route, pathname) => {
    if (pathname !== api + '/scenarios' || ++attempts > 1) return false
    await held
    await route.fulfill({ status: 503, json: { detail: 'Unavailable' } })
    return true
  })
  await page.goto(directory, { waitUntil: 'domcontentloaded' })
  try {
    await expect(page.getByRole('status').filter({ hasText: '正在读取场景' })).toBeVisible()
    await expect(page.getByRole('link', { name: '财报场景' })).toHaveCount(0)
  } finally {
    release()
  }
  await expect(page.getByRole('alert')).toContainText('暂时无法读取记录')
  await page.getByRole('button', { name: '重试读取', exact: true }).click()
  await expect(page.getByRole('link', { name: '财报场景', exact: true })).toBeVisible()
})

test('同主体权限重查保留非首题、搜索、表格和键盘焦点', async ({ page }) => {
  let hold = false
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  await mockProject(page, async (route, pathname) => {
    if (pathname !== '/api/v1/projects' || !hold) return false
    await pending
    await route.fulfill({ json: [{ id: project, name: '财报项目' }] })
    return true
  })
  await page.goto(directory + '/' + scenario + '/versions/1/cases')
  await page.getByRole('combobox', { name: '题目', exact: true }).selectOption('unit')
  const search = page.getByRole('searchbox', { name: '搜索题目' })
  await search.fill('单位')
  const table = page.getByRole('button', { name: '表格查看', exact: true })
  await table.click()
  await search.focus()
  await search.evaluate(el => (el as HTMLInputElement).setSelectionRange(1, 2))
  hold = true
  const asked = page.waitForRequest(request => new URL(request.url()).pathname === '/api/v1/projects')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await asked
  try {
    await expect(search).toBeHidden()
  } finally {
    hold = false
    release()
  }
  await expect(search).toHaveValue('单位')
  await expect(table).toHaveAttribute('aria-pressed', 'true')
  await expect(search).toBeFocused()
  expect(await search.evaluate(el => [(el as HTMLInputElement).selectionStart, (el as HTMLInputElement).selectionEnd]))
    .toEqual([1, 2])
  await search.fill('')
  await page.getByRole('button', { name: '逐题核对', exact: true }).click()
  await expect(page.getByRole('combobox', { name: '题目', exact: true })).toHaveValue('unit')
})

test('已发布快照可读时，版本列表失败就近重试且保持所选版本', async ({ page }) => {
  let reads = 0
  await mockProject(page, async (route, pathname) => {
    if (pathname !== api + '/scenarios/' + scenario + '/versions' || ++reads > 1) return false
    await route.fulfill({ status: 503, json: { detail: 'Unavailable' } })
    return true
  })
  const selected = directory + '/' + scenario + '/versions/1'
  await page.goto(selected)
  await expect(page.getByText('核对年度合并收入', { exact: true })).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('无法核对版本列表')
  await page.getByRole('button', { name: '重试版本列表' }).click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page).toHaveURL(selected)
})

test('同项目目录往返有翻页，两个页内视图组共用可见指示块', async ({ page }) => {
  await mockProject(page)
  await page.goto('/portal/catalog?project=' + project)
  const choose = page.getByRole('link', { name: '选择已发布方案' })
  await expect(choose).toBeVisible()
  const turns = async () => page.evaluate(() => window.sessionStorage.getItem('b05-observed-turn'))
  await page.evaluate(() => {
    const stage = document.querySelector('.turn-stage')!
    new MutationObserver(() => {
      const value = stage.getAttribute('data-travel')
      if (value) sessionStorage.setItem('b05-observed-turn', value)
    }).observe(stage, { attributes: true, attributeFilter: ['data-travel'] })
  })
  await choose.click()
  await expect.poll(turns).toBe('forward')
  await page.getByRole('link', { name: '返回项目目录' }).click()
  await expect.poll(turns).toBe('back')
  const result = directory + '/' + scenario + '/versions/1'
  await page.goto(result)
  const plan = page.getByRole('navigation', { name: '已发布方案视图' })
  await expect(plan.getByRole('link', { name: '判定标准' })).toHaveAttribute('aria-current', 'page')
  expect(await plan.evaluate(el => getComputedStyle(el, '::before').content)).not.toBe('none')
  const enter = plan.getByRole('link', { name: '查看题本与原文' })
  await enter.focus()
  await page.keyboard.press('Enter')
  await expect(enter).toBeFocused()
  const cases = page.getByRole('group', { name: '题目视图' })
  expect(await cases.evaluate(el => getComputedStyle(el, '::before').content)).not.toBe('none')
  await page.goBack()
  await expect(plan.getByRole('link', { name: '判定标准' })).toHaveAttribute('aria-current', 'page')
})

test('409 后清单慢于草稿且首次失败时可重试，新题本要求显式重选旧题', async ({ page }) => {
  const path = api + '/scenarios/' + scenario
  let conflict = false
  let listAvailable = false
  let writes = 0
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  await mockProject(page, async (route, pathname) => {
    if (pathname === path && route.request().method() === 'PUT') {
      conflict = true
      writes++
      await route.fulfill({ status: 409, json: { code: 'SCENARIO_REVISION_CONFLICT' } })
    } else if (pathname === path && conflict) {
      await route.fulfill({ json: { ...draft, revision: 4, suite_version_id: 'v6', case_ids: ['revenue'] } })
    } else if (pathname === api + '/suite-versions' && conflict) {
      await held
      if (!listAvailable) await route.fulfill({ status: 503, json: { detail: 'Unavailable' } })
      else await route.fulfill({ json: [
        { suite_id: 'annual', version_id: 'v5', title: '新版题本' },
        { suite_id: 'annual', version_id: 'v6', title: '新发布题本' },
      ] })
    } else if (pathname === api + '/suites/annual/versions/v6') {
      await route.fulfill({ json: { ...draftSuite, version_id: 'v6', cases: published.snapshot.cases } })
    } else if (pathname === api + '/suites/annual/versions/v5') {
      await route.fulfill({ json: { ...draftSuite, cases: [...draftSuite.cases, published.snapshot.cases[0]] } })
    } else return false
    return true
  })
  await page.goto(directory + '/' + scenario)
  await page.getByRole('button', { name: '编辑草稿' }).click()
  const goal = page.getByRole('textbox', { name: '适用目标' })
  await goal.fill('我的适用目标')
  await page.getByRole('checkbox', { name: /revenue/ }).check()
  await page.getByRole('button', { name: '保存草稿' }).click()
  try {
    await expect(page.getByText('正在刷新草稿和题本版本…')).toBeVisible()
    await expect(page.getByRole('button', { name: '保留改动并采用最新修订' })).toHaveCount(0)
  } finally {
    release()
  }
  await expect(page.getByText('无法刷新完整依据，原输入已保留。')).toBeVisible()
  await expect(goal).toHaveValue('我的适用目标')
  listAvailable = true
  await page.getByRole('button', { name: '重试冲突依据' }).click()
  await page.getByRole('button', { name: '保留改动并采用最新修订' }).click()
  await expect(page.getByRole('combobox', { name: '评测集版本' })).toHaveValue('annual/v6')
  await expect(page.getByText(/原选题.*annual\/v5.*margin.*revenue/)).toBeVisible()
  await expect(page.getByRole('button', { name: '保存草稿' })).toBeDisabled()
  await page.getByRole('checkbox', { name: /revenue/ }).check()
  await expect(page.getByRole('button', { name: '保存草稿' })).toBeEnabled()
  expect(writes).toBe(1)
})

test('检查期间迟到的成功保存无法在随后撤权时复活草稿', async ({ page }) => {
  const path = api + '/scenarios/' + scenario
  let checking = false
  let releaseProjects!: () => void
  let releaseSave!: () => void
  const projects = new Promise<void>(resolve => { releaseProjects = resolve })
  const save = new Promise<void>(resolve => { releaseSave = resolve })
  await mockProject(page, async (route, pathname) => {
    if (pathname === path && route.request().method() === 'PUT') {
      await save
      await route.fulfill({ json: { ...draft, revision: 4, goal: '本次实际输入' } })
    } else if (checking && pathname === '/api/v1/projects') {
      await projects
      await route.fulfill({ json: [] })
    } else return false
    return true
  })
  await page.goto(directory + '/' + scenario)
  await page.getByRole('button', { name: '编辑草稿' }).click()
  await page.getByRole('textbox', { name: '适用目标' }).fill('本次实际输入')
  const startSave = page.waitForRequest(request => new URL(request.url()).pathname === path && request.method() === 'PUT')
  await page.getByRole('button', { name: '保存草稿' }).click()
  await startSave
  checking = true
  const rechecked = page.waitForRequest(request => new URL(request.url()).pathname === '/api/v1/projects')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await rechecked
  try {
    const response = page.waitForResponse(result => new URL(result.url()).pathname === path && result.request().method() === 'PUT')
    releaseSave()
    expect((await response).status()).toBe(200)
    await expect(page.getByText('草稿已保存。', { exact: true })).toBeHidden()
    await expect(page.getByRole('textbox', { name: '适用目标' })).toBeHidden()
  } finally {
    releaseProjects()
  }
  await expect(page.getByText('项目不存在或无权访问。', { exact: true })).toBeVisible()
  await expect(page.locator('.scenario-workspace')).toHaveCount(0)
})
