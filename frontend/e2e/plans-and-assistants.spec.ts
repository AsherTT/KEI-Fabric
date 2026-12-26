import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { expect, test, type Page, type Request, type TestInfo } from '@playwright/test'
import type { ScenarioVersion, VersionConnection } from '../src/api/client'

const project = '/portal/projects/sets-alpha'
const api = '/api/v1/projects/sets-alpha'
const directory = project + '/scenarios'
const assistants = project + '/assistants'
const noAgent = '/portal/projects/plans-no-agent/scenarios'
const fixtureFile = process.env.KEI_TEST_SETS_FIXTURE
const operator = process.env.KEI_HUB_OPERATOR
const password = process.env.KEI_HUB_OPERATOR_PASSWORD
const secret = process.env.KEI_TEST_SETS_SECRET
const python = process.env.KEI_TEST_SETS_PYTHON
const seed = process.env.KEI_TEST_SETS_SEED
test.skip(!fixtureFile || !operator || !password || !secret || !python || !seed, 'Requires the isolated plans fixture')

type Fixture = {
  scenario: string; same: string; explicit: string; no_agent: string; smoke: string
  alternate: string
  library: { front: string[]; older: string; published: string; unpublished: string }
}
const fixture = async (): Promise<Fixture> => JSON.parse(await readFile(fixtureFile!, 'utf8'))

async function login(page: Page, email = operator!, loginPassword = password!) {
  expect((await page.request.post('/api/v1/auth/login', { data: { email, password: loginPassword } })).status()).toBe(200)
}

async function fixtureCommand(action: string) {
  const result = await promisify(execFile)(python!, ['-X', 'utf8', '-B', seed!, action], { windowsHide: true })
  return result.stdout
}

async function counts(): Promise<{ checks: number; runs: number; revision: number }> {
  return JSON.parse(await fixtureCommand('plans-counts'))
}

async function photo(page: Page, info: TestInfo, name: string) {
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: info.outputPath(name + '.png'), fullPage: true, animations: 'disabled' })
}

async function viewportPhoto(page: Page, info: TestInfo, name: string) {
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: info.outputPath(name + '.png'), animations: 'disabled' })
}

function requestJournal(page: Page) {
  const list: { method: string; path: string }[] = []
  page.on('request', request => {
    const { pathname } = new URL(request.url())
    if (pathname.startsWith('/api/v1/')) list.push({ method: request.method(), path: pathname })
  })
  return list
}

test('05-01 05-02 05-03 05-04 正式目录、只读快照和内存草稿', async ({ page }, info) => {
  const data = await fixture()
  await login(page)
  const requests = requestJournal(page)
  const v1 = directory + '/' + data.scenario + '/versions/1'
  const summaries = api + '/scenarios/' + data.scenario + '/versions'
  let rejectOnce = true
  await page.route('**' + summaries, async route => {
    if (!rejectOnce) return route.continue()
    rejectOnce = false
    return route.fulfill({ status: 503, json: { detail: 'Synthetic one-time version summary failure' } })
  })
  await page.goto(directory + '?lang=zh')
  const cards = page.getByRole('region', { name: '项目场景' })
  const search = cards.getByRole('searchbox')
  await search.fill('库存两题发布场景')
  const sameNames = cards.getByRole('link', { name: '库存两题发布场景', exact: true })
  await expect(sameNames).toHaveCount(2)
  expect(await sameNames.evaluateAll(links => links.map(link => new URL((link as HTMLAnchorElement).href).pathname).sort()))
    .toEqual([directory + '/' + data.same, directory + '/' + data.scenario].sort())
  await expect(cards.getByText('发布状态未核实')).toBeVisible()
  await cards.getByRole('button', { name: /^已发布/ }).click()
  await expect(cards.getByRole('button', { name: '重试版本列表' })).toBeVisible()
  await photo(page, info, 'p05-directory-unverified')
  await cards.getByRole('button', { name: '重试版本列表' }).click()
  await expect(sameNames).toHaveCount(1)
  await expect(cards.getByRole('link', { name: '查看发布版 v3' })).toBeVisible()
  expect(requests.filter(request => /\/scenarios\/[^/]+\/versions\/\d+$/.test(request.path))).toEqual([])
  await cards.getByRole('button', { name: /^草稿/ }).click()
  await expect(sameNames).toHaveCount(1)
  await expect(cards.getByText('服务端方案草稿', { exact: false })).toHaveCount(1)

  await page.goto(v1 + '?lang=zh')
  const published = (await (await page.request.get(api + '/scenarios/' + data.scenario + '/versions/1')).json()) as ScenarioVersion
  await expect(page.getByText('旧发布版本', { exact: false })).toBeVisible()
  for (const example of ['正例', '反例', '缺证', '范围外']) {
    await page.getByRole('button', { name: example, exact: true }).click()
    await expect(page.getByText('暂无关联样例', { exact: true })).toBeVisible()
  }
  await photo(page, info, 'p05-published-zh')
  await page.getByRole('link', { name: '基于此版编辑' }).click()
  await page.getByRole('button', { name: '保存本地草稿' }).click()
  const form = page.locator('.scenario-rule-form')
  await expect(form.getByRole('alert')).toHaveText('请补全判定标准')
  await expect(form.getByLabel('不通过条件')).toBeFocused()
  for (const label of ['通过条件', '不通过条件', '证据要求', '证据不足时', '仅诊断 · 执行效率']) {
    await form.getByRole('textbox', { name: label, exact: true }).fill('本地拟稿 · ' + label)
  }
  await form.getByRole('button', { name: '预览变更' }).click()
  await expect(page.getByRole('dialog')).toContainText('本地拟稿 · 通过条件')
  await page.keyboard.press('Escape')
  await form.getByRole('button', { name: '保存本地草稿' }).click()
  await expect(form.getByRole('status')).toHaveText('本地草稿已保存')
  await photo(page, info, 'p05-local-draft')
  await page.getByRole('link', { name: '返回场景详情' }).click()
  await page.getByRole('link', { name: '继续编辑草稿' }).click()
  await expect(form.getByRole('textbox', { name: '通过条件', exact: true })).toHaveValue('本地拟稿 · 通过条件')
  await page.reload()
  await expect(form.getByRole('textbox', { name: '通过条件', exact: true })).not.toHaveValue('本地拟稿 · 通过条件')
  expect((await (await page.request.get(api + '/scenarios/' + data.scenario + '/versions/1')).json()) as ScenarioVersion).toEqual(published)
  expect(requests.filter(item => item.method !== 'GET')).toEqual([])

  await page.goto(directory + '/' + data.explicit + '/versions/1/cases?case=mcheck&lang=zh')
  await expect(page.getByText('应答 12 件', { exact: true })).toBeVisible()
  await expect(page.getByText('应答 5 件', { exact: true })).toBeVisible()
  await expect(page.getByText('citation_page', { exact: true })).toHaveCount(2)
  await expect(page.getByText('合成原文第 3 页：可售库存为 12 件。')).toBeVisible()
  await expect(page.getByText('合成原文第 9 页：预留库存为 5 件。')).toBeVisible()
  await page.goto(v1 + '/cases?case=not-frozen&lang=zh')
  await expect(page.getByText('此发布版本没有链接所指的题目。')).toBeVisible()
  await page.getByRole('button', { name: 'Switch to English' }).click()
  await expect(page).toHaveURL(/case=not-frozen.*lang=en/)
  await expect(page.getByText('The linked case is missing from this publication.')).toBeVisible()
  await page.getByRole('combobox', { name: 'Case', exact: true }).selectOption('m02')
  await expect(page.getByText('Unknown requirement (legacy check)', { exact: false })).toBeVisible()
  await expect(page.getByText('Page 3', { exact: false }).first()).toBeVisible()
  await page.setViewportSize({ width: 360, height: 800 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  await photo(page, info, 'p05-english-360')
  await page.goto(directory + '?lang=zh')
  await page.getByRole('link', { name: '新增场景' }).click()
  await form.getByRole('textbox', { name: '场景名称' }).fill('新本地场景')
  for (const name of ['适用范围', '通过条件', '不通过条件', '证据要求', '证据不足时']) {
    await form.getByRole('textbox', { name, exact: true }).fill('仅保存在本次访问 · ' + name)
  }
  await form.getByRole('button', { name: '保存本地草稿' }).click()
  await page.getByRole('link', { name: '返回场景目录' }).click()
  await expect(cards.getByRole('heading', { name: '新本地场景' })).toBeVisible()
  await page.reload()
  await expect(cards.getByRole('heading', { name: '新本地场景' })).toHaveCount(0)
  await page.goto('/portal/projects/sets-empty/scenarios?lang=zh')
  await expect(page.getByText('这个项目暂无场景。')).toBeVisible()
  expect(requests.filter(item => item.method !== 'GET')).toEqual([])
})

test('05-02 零助手项目同一账号降权、复权与缺字段', async ({ page }, info) => {
  const data = await fixture()
  await login(page, 'plans-member@example.test', secret)
  const path = noAgent + '/' + data.no_agent
  const authPath = '/api/v1/projects/plans-no-agent'
  const requests = requestJournal(page)
  await page.goto(path + '?lang=zh')
  const edit = page.getByRole('button', { name: '编辑草稿', exact: true })
  await expect(edit).toBeVisible()
  await edit.click()
  await expect(page.getByRole('button', { name: '保存草稿', exact: true })).toBeVisible()
  const before = await counts()
  let release = () => {}
  let held = false
  let missingRole = false
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route('**' + authPath, async route => {
    const reply = await route.fetch()
    if (!held) {
      held = true
      await gate
    }
    if (missingRole) {
      const { member_role: _role, ...payload } = await reply.json()
      await route.fulfill({ response: reply, json: payload })
    } else {
      try { await route.fulfill({ response: reply }) } catch { /* Superseded read was cancelled. */ }
    }
  })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect.poll(() => held).toBe(true)
  await expect(page.getByRole('button', { name: '保存草稿', exact: true })).toHaveCount(0)
  await fixtureCommand('plans-readonly')
  await page.reload()
  await expect(page.getByText('当前项目为只读。')).toBeVisible()
  release()
  await expect(edit).toHaveCount(0)
  expect(await counts()).toEqual(before)
  await photo(page, info, 'p05-readonly')
  await fixtureCommand('plans-member')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(edit).toBeVisible()
  await fixtureCommand('plans-admin')
  missingRole = true
  await page.reload()
  await expect(page.getByText('编辑权限未核实')).toBeVisible()
  await expect(edit).toHaveCount(0)
  await expect(page.getByRole('link', { name: '选择发布版本 v1' })).toBeVisible()
  missingRole = false
  await page.getByRole('button', { name: '重试核权' }).click()
  await expect(edit).toBeVisible()
  await page.goto('/portal/projects/plans-no-agent/assistants?lang=zh')
  await expect(page.getByRole('heading', { name: '暂无已登记助手版本' })).toBeVisible()
  await photo(page, info, 'p06-no-registered-versions')
  expect(requests.filter(item => item.method !== 'GET')).toEqual([])
})

test('02-01 库存退款六题逐题带入 P02 并核对冻结出处', async ({ page }, info) => {
  const data = await fixture()
  await login(page)
  const requests = requestJournal(page)
  const initial = await (await page.request.get(api + '/scenarios')).json() as { suite_id: string }[]
  expect(initial.filter(item => item.suite_id === 'refund')).toHaveLength(0)
  const created = await page.request.post(api + '/scenarios', { data: {
    name: '隔离退款发布方案', goal: '核对支付流水、优惠和已退金额', suite_id: 'refund', suite_version_id: 'v1',
    case_ids: ['e01', 'e02', 'e03'],
  } })
  expect(created.status()).toBe(201)
  const refund = (await created.json()).id as string
  expect((await page.request.post(api + '/scenarios/' + refund + '/versions', { data: { expected_revision: 1 } })).status()).toBe(201)
  const expected = [
    [data.scenario, 1, 'm01', '20件', 'stock-ledger', 'v2', 2],
    [data.scenario, 1, 'm02', '15件', 'stock-ledger', 'v2', 3],
    [data.scenario, 2, 'm02', '15件', 'stock-ledger', 'v10', 9],
    [data.scenario, 2, 'm03', '0件', 'stock-ledger', 'v10', 10],
    [refund, 1, 'e01', '170元', 'payment-log', 'v1', 21],
    [refund, 1, 'e02', '99元', 'payment-log', 'v1', 22],
    [refund, 1, 'e03', '150元', 'payment-log', 'v1', 23],
  ] as const
  const observed = []
  for (const [id, version, caseId, answer, sourceId, edition, number] of expected) {
    const path = '/scenarios/' + id + '/versions/' + version
    const response = await page.request.get(api + path)
    expect(response.status()).toBe(200)
    const value: ScenarioVersion = await response.json()
    const current = value.snapshot.cases.find(item => item.id === caseId)!
    expect(current.expected).toBe(answer)
    expect(current.source).toEqual({ source_id: sourceId, version_id: edition, page: number })
    const source = value.snapshot.sources.find(item => item.source_id === sourceId && item.version_id === edition && item.page === number)!
    expect(source.sha256).toBe(createHash('sha256').update(source.text).digest('hex'))
    await page.goto(project + path + '/cases?case=' + caseId + '&lang=zh')
    await expect(page.getByText(source.text, { exact: true })).toBeVisible()
    await page.getByRole('link', { name: '用此题新建评测' }).click()
    await expect(page.getByRole('combobox', { name: '评测方案', exact: true })).toHaveValue(id)
    await expect(page.getByRole('combobox', { name: '已发布版本', exact: true })).toHaveValue(String(version))
    const preview = page.getByRole('complementary', { name: '本次评测预览', exact: true })
    await expect(preview).toContainText(answer)
    await expect(preview).toContainText(source.text)
    await expect(preview).toContainText('第 ' + number + ' 页')
    observed.push({ project: value.snapshot.project_id, scenario: id, version, caseId, answer, sourceId, edition,
      number, sha256: source.sha256, suite: value.snapshot.suite_id, suiteVersion: value.snapshot.suite_version_id,
      rule: current.criterion_id, snapshotSha256: value.snapshot_sha256 })
    if (caseId === 'm02' || caseId === 'e03') await photo(page, info, 'p02-' + caseId + '-v' + version)
  }
  expect(requests.filter(item => item.method !== 'GET')).toEqual([])
  await info.attach('industry-bindings', { contentType: 'application/json', body: JSON.stringify(observed, null, 2) })
})

test('06-01 06-02 06-03 06-04 助手证据、明确检查和相同检查 ID 重试', async ({ page }, info) => {
  const data = await fixture()
  await login(page)
  const base = assistants + '/runner/'
  const connection = api + '/agents/runner/versions/'
  const requests = requestJournal(page)
  const before = await counts()
  for (const version of ['plans-hist', 'plans-unknown', 'plans-credential', 'v1']) {
    const response: VersionConnection = await (await page.request.get(connection + version + '/connection')).json()
    expect(response.registration.version_id).toBe(version)
    expect(response.capabilities.items.find(item => item.key === 'cost')?.status).toBe('unknown')
    expect(response.access.can_run_local_smoke).toBe(version === 'v1')
    if (version === 'v1') expect(response.execution.receipt?.run_id).toBe(data.smoke)
    else expect(response.execution.receipt).toBeNull()
    await page.goto(base + version + '?lang=zh')
    await expect(page.getByRole('region', { name: '当前查看版本提示' })).toContainText(version)
    await page.getByRole('button', { name: '查看依据', exact: true }).click()
    await expect(page.getByRole('dialog')).toContainText(version)
    expect(await page.evaluate(() => document.querySelector('dialog')?.getAttribute('open'))).not.toBeNull()
    if (version === 'v1') await photo(page, info, 'p06-local-evidence')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button', { name: '查看依据', exact: true })).toBeFocused()
  }
  expect(await counts()).toEqual(before)
  const ids: string[] = []
  await page.route('**' + connection + 'v1/connection-checks', async route => {
    ids.push(route.request().postDataJSON().id)
    if (ids.length === 1) {
      const response = await route.fetch()
      expect(response.ok()).toBe(true)
      await route.abort('failed')
    } else await route.continue()
  })
  const check = page.getByRole('button', { name: '核对连接与回执' })
  await check.click()
  await expect(page.getByText('未能确认连接核对结果，请重试。')).toBeVisible()
  await check.click()
  await expect(page.getByText('已按当前登记与本机回执完成一次连接核对。')).toBeVisible()
  expect(ids).toHaveLength(2)
  expect(ids[0]).toBe(ids[1])
  expect(await counts()).toEqual({ ...before, checks: before.checks + 1 })

  await page.route('**' + connection + 'v1/connection', async route => {
    const response = await route.fetch()
    const payload: VersionConnection = await response.json()
    payload.registration.environment_id = 'wrong-isolated-environment'
    await route.fulfill({ response, json: payload })
  }, { times: 1 })
  await page.reload()
  await expect(page.getByText('回执与当前版本登记或成员角色不一致。')).toBeVisible()
  await expect(page.getByRole('button', { name: '查看依据', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: '重试核对' }).click()
  await expect(page.getByRole('button', { name: '查看依据', exact: true })).toBeVisible()
  await page.setViewportSize({ width: 360, height: 800 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.getByRole('button', { name: 'Switch to English' }).click()
  await expect(page.getByRole('heading', { name: 'Manage agents', exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  await photo(page, info, 'p06-english-360')
  expect(requests.filter(item => item.method !== 'GET')).toEqual([
    { method: 'POST', path: connection + 'v1/connection-checks' }, { method: 'POST', path: connection + 'v1/connection-checks' },
  ])
  await info.attach('check-correlation', { contentType: 'application/json', body: JSON.stringify({ ids, before, after: await counts() }) })
})

test('02-02 02-03 P06 精确带入与范围内往返，未完成的助手选择无回退', async ({ page }, info) => {
  await login(page)
  const data = await fixture()
  const requests = requestJournal(page)
  await page.goto(assistants + '/runner/plans-hist?lang=zh')
  await page.getByRole('link', { name: '用此助手版本新建评测' }).click()
  await expect(page).toHaveURL(/agent=runner&agentVersion=plans-hist/)
  const plan = page.getByRole('combobox', { name: '评测方案', exact: true })
  await plan.selectOption(data.scenario)
  await expect(page.getByLabel('本次评测预览', { exact: true })).toBeVisible()
  const agent = page.getByRole('combobox', { name: '被测助手版本' })
  const exact = await agent.inputValue()
  expect(exact).toContain('plans-hist')
  await page.getByRole('button', { name: 'Switch to English' }).click()
  await expect(page.getByRole('combobox', { name: 'Assistant version' })).toHaveValue(exact)
  await page.goBack()
  await expect(page.getByRole('region', { name: '当前查看版本提示' })).toContainText('plans-hist')
  await expect(page.getByRole('link', { name: '用此助手版本新建评测' })).toBeFocused()
  await page.goForward()
  await expect(page.getByRole('combobox', { name: 'Assistant version' })).toHaveValue(exact)
  await expect(page.getByRole('combobox', { name: 'Evaluation plan', exact: true })).toHaveValue(data.scenario)
  await page.getByRole('link', { name: 'Back to source assistant' }).click()
  await expect(page.getByRole('region', { name: 'Selected version summary' })).toContainText('plans-hist')
  await photo(page, info, 'p06-restored-source')

  await page.goto(project + '/evaluations/new?mode=trial&agent=runner&lang=zh')
  await expect(page.getByRole('alert').filter({ hasText: '深链缺少完整的助手和版本标识' })).toBeVisible()
  await expect(agent).toHaveValue('')
  expect(requests.filter(item => item.method !== 'GET')).toEqual([])
})

test('06-03 已获权检查的迟到回执不污染再次进入的同一版本', async ({ page }, info) => {
  await login(page)
  const path = assistants + '/runner/v1?lang=zh'
  const endpoint = api + '/agents/runner/versions/v1/connection-checks'
  const requests = requestJournal(page)
  const before = await counts()
  let release = () => {}
  let committed = false
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route('**' + endpoint, async route => {
    const response = await route.fetch()
    expect(response.ok()).toBe(true)
    committed = true
    await gate
    await route.fulfill({ response })
  }, { times: 1 })
  await page.goto(path)
  const check = page.getByRole('button', { name: '核对连接与回执' })
  await check.click()
  await expect.poll(() => committed).toBe(true)
  await page.getByRole('button', { name: /plans-hist/ }).click()
  await expect(page.getByRole('region', { name: '当前查看版本提示' })).toContainText('plans-hist')
  await page.getByRole('button', { name: /^v1 .*当前查看|^v1 .*查看版本/ }).click()
  await expect(page.getByRole('region', { name: '当前查看版本提示' })).toContainText('v1')
  await fixtureCommand('plans-alpha-readonly')
  try {
    const rechecked = page.waitForResponse(response => response.url().endsWith('/v1/connection'))
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await rechecked
    await expect(page.getByText('当前为项目只读成员', { exact: false })).toBeVisible()
    await expect(check).toBeDisabled()
    const accepted = page.waitForResponse(response => response.url().endsWith('/connection-checks'))
    release()
    await accepted
    await expect(page.locator('.p06-feedback')).toHaveCount(0)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(requests.filter(item => item.method === 'POST')).toEqual([{ method: 'POST', path: endpoint }])
    expect(await counts()).toEqual({ ...before, checks: before.checks + 1 })
    await photo(page, info, 'p06-readonly-after-late-check')
  } finally {
    release()
    await fixtureCommand('plans-alpha-member')
  }
})

for (const source of ['scenario', 'assistant']) {
test(`02-03 跨标签换号后浏览器返回来源保持遮蔽 ${source}`, async ({ page, context }, info) => {
  await login(page)
  const data = await fixture()
  const requests = requestJournal(page)
  const sourcePath = source === 'scenario'
    ? directory + '/' + data.scenario + '/versions/1/cases?case=m02&lang=zh'
    : assistants + '/runner/plans-hist?lang=zh'
  await page.goto(sourcePath)
  await page.getByRole('link', { name: source === 'scenario' ? '用此题新建评测' : '用此助手版本新建评测' }).click()
  await expect(page.getByLabel('本次评测预览')).toContainText(source === 'scenario' ? '15件' : '历史')
  const peer = await context.newPage()
  await login(peer, 'sets-peer@example.test', secret)
  const identity = await (await peer.request.get('/api/v1/auth/me')).json() as { user: { id: string } }
  const peerProjects = await (await peer.request.get('/api/v1/projects')).json() as
    { projects: { id: string }[] } | { id: string }[]
  expect((Array.isArray(peerProjects) ? peerProjects : peerProjects.projects).some(item => item.id === 'sets-alpha')).toBe(false)
  let release = () => {}
  let authStarted = false
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/v1/auth/me', async route => {
    authStarted = true
    await gate
    try { await route.continue() } catch { /* A newer identity read can cancel this one. */ }
  })
  await page.evaluate(() => {
    const states: { location: string; privateText: boolean; ghost: boolean; focus: string | null }[] = []
    Object.assign(window, { plansFrames: states })
    window.addEventListener('popstate', () => {
      const capture = () => states.push({
        location: window.location.pathname,
        privateText: [...document.querySelectorAll<HTMLElement>('.scenario-workspace, .p06-current-bar, .p2-page')]
          .some(element => element.getClientRects().length && getComputedStyle(element).visibility === 'visible'),
        ghost: document.querySelector('.turn-stage')?.hasAttribute('data-travel') ?? false,
        focus: document.activeElement?.id || document.activeElement?.tagName || null,
      })
      requestAnimationFrame(() => { capture(); requestAnimationFrame(capture) })
    })
  })
  try {
    await page.goBack()
    await expect.poll(() => authStarted).toBe(true)
    await expect(page.locator('.scenario-workspace, .p06-current-bar, .p2-page')).toHaveCount(0)
    await viewportPhoto(page, info, 'source-return-pending')
  } finally {
    const frames = await page.evaluate(() =>
      (window as Window & { plansFrames?: { privateText: boolean; ghost: boolean }[] }).plansFrames ?? [])
    await info.attach('cross-principal-frames', { contentType: 'application/json',
      body: JSON.stringify({ target: sourcePath, currentIdentity: identity.user.id, projectListed: false, frames }) })
    release()
    expect(frames).toHaveLength(2)
    expect(frames.every(frame => !frame.privateText && !frame.ghost)).toBe(true)
  }
  try {
    await expect(page.getByText('项目不存在或无权访问。')).toBeVisible()
    await expect(page.locator('.scenario-workspace, .p06-current-bar, .p2-page')).toHaveCount(0)
    await expect(page.getByRole('button', { name: '查看依据', exact: true })).toHaveCount(0)
  } finally {
    await viewportPhoto(page, info, 'resource-return-denied-or-timeout')
    await info.attach('source-return-requests', { contentType: 'application/json',
      body: JSON.stringify({ requests, url: page.url(), focus: await page.evaluate(() => document.activeElement?.id) }) })
  }
  expect(requests.filter(item => item.method !== 'GET')).toEqual([])
})
}

test('06-03 试跑草稿零写入，明确提交重新核对该构建和成员资格', async ({ page }, info) => {
  await login(page)
  const before = await counts()
  const requests = requestJournal(page)
  await page.goto(assistants + '/runner/v1?lang=zh')
  await page.getByRole('button', { name: '建立本机试跑草稿' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: '任务名称' }).fill('隔离试跑草稿')
  await dialog.getByRole('textbox', { name: '任务输入' }).fill('仅用于本机验证的合成输入。')
  await dialog.getByRole('button', { name: '保存草稿' }).click()
  await expect(page).toHaveURL(/drafts\?runProject=sets-alpha/)
  const draft = page.getByRole('button', { name: /隔离试跑草稿/ })
  await expect(draft).toBeVisible()
  expect(requests.filter(item => item.method !== 'GET')).toEqual([])
  expect(await counts()).toEqual(before)

  await draft.click()
  await fixtureCommand('plans-alpha-readonly')
  try {
    await dialog.getByRole('button', { name: '提交本地运行' }).click()
    await expect(dialog.getByRole('alert')).toContainText('当前项目为只读')
    await expect(dialog.getByRole('button', { name: '只读项目' })).toBeDisabled()
    expect(await counts()).toEqual(before)
    expect(requests.filter(item => item.method !== 'GET')).toEqual([])
    await photo(page, info, 'p06-smoke-draft-readonly')
  } finally {
    await fixtureCommand('plans-alpha-member')
  }
  await page.keyboard.press('Escape')
  await draft.click()
  await dialog.getByRole('button', { name: '提交本地运行' }).click()
  await expect(page.getByRole('region', { name: '本地运行' })).toContainText('已排队')
  expect(await counts()).toEqual({ ...before, runs: before.runs + 1 })
  expect(requests.filter(item => item.method !== 'GET')).toEqual([{ method: 'POST', path: api + '/runs' }])
})

test('二版目录状态分页从第一个匹配项开始，按真实修订划分草稿', async ({ page }, info) => {
  const { library } = await fixture()
  const base = '/portal/projects/plans-library/scenarios'
  const ls = '/api/v1/projects/plans-library/scenarios'
  await login(page)
  const requests = requestJournal(page)
  const publicationReads = new Set<Request>()
  let peak = 0
  page.on('request', request => {
    const path = new URL(request.url()).pathname
    if (path.startsWith(ls + '/') && path.endsWith('/versions')) {
      publicationReads.add(request)
      peak = Math.max(peak, publicationReads.size)
    }
  })
  page.on('requestfinished', request => publicationReads.delete(request))
  page.on('requestfailed', request => publicationReads.delete(request))
  await page.goto(base + '?lang=zh')
  const directory = page.getByRole('region', { name: '项目场景' })
  const state = directory.getByRole('group', { name: '场景状态' })
  await expect(directory.getByRole('article')).toHaveCount(6)
  await state.getByRole('button', { name: /^已发布/ }).click()
  const published = directory.locator('article')
  await expect(published).toHaveCount(2)
  await expect(published.filter({ has: page.locator(`a[href*="/${library.older}/versions/1"]`) })).toHaveCount(1)
  await expect(directory.getByText('B 更新草稿标题', { exact: true })).toHaveCount(0)
  await expect(directory.getByText('仅服务端草稿目标', { exact: true })).toHaveCount(0)
  await expect(state.getByRole('button', { name: /^已发布/ })).toContainText('2')
  await viewportPhoto(page, info, 'p05-directory-published-1440-zh')
  await state.getByRole('button', { name: /^草稿/ }).click()
  await expect(state.getByRole('button', { name: /^草稿/ })).toContainText('8')
  await directory.getByRole('button', { name: '下一页' }).click()
  await expect(published).toHaveCount(2)
  await expect(directory.getByRole('link', { name: 'B 更新草稿标题', exact: true })).toBeVisible()
  await directory.getByRole('searchbox').fill('C 同名')
  await expect(published).toHaveCount(1)
  await expect(directory.locator(`a[href*="/${library.unpublished}"]`).first()).toBeVisible()
  expect(requests.filter(entry => /\/versions\/\d+$/.test(entry.path))).toEqual([])
  expect(peak).toBeLessThanOrEqual(6)

  await page.goto(base + '?lang=zh')
  await page.getByRole('link', { name: '新增场景' }).click()
  const form = page.locator('.scenario-rule-form')
  await form.getByRole('textbox', { name: '场景名称' }).fill('独立本地稿')
  for (const name of ['适用范围', '通过条件', '不通过条件', '证据要求', '证据不足时']) {
    await form.getByRole('textbox', { name, exact: true }).fill('本地条件 · ' + name)
  }
  await form.getByRole('button', { name: '保存本地草稿' }).click()
  await page.getByRole('link', { name: '返回场景目录' }).click()
  const local = directory.getByRole('heading', { name: '独立本地稿' })
  await expect(local).toBeVisible()
  await directory.getByRole('button', { name: '下一页' }).click()
  await expect(local).toHaveCount(0)
  await directory.getByRole('button', { name: '上一页' }).click()
  await expect(local).toBeVisible()
  await page.evaluate(() => window.scrollTo(0, 0))
  await viewportPhoto(page, info, 'p05-directory-1440-zh')
  await page.getByRole('button', { name: 'Switch to English', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Scenarios and standards', exact: true })).toBeVisible()
  await viewportPhoto(page, info, 'p05-directory-1440-en')
  await page.setViewportSize({ width: 360, height: 780 })
  await expect(page.getByRole('region', { name: 'Project scenarios' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  await viewportPhoto(page, info, 'p05-directory-360-en')

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole('button', { name: '切换中文', exact: true }).click()
  await state.getByRole('button', { name: /^已发布/ }).click()
  const older = published.filter({ has: page.locator(`a[href*="/${library.older}/versions/1"]`) })
  await older.getByRole('link', { name: '基于此版编辑' }).click()
  await expect(page.getByRole('heading', { name: 'B 固定发布标题' })).toBeVisible()
  for (const name of ['通过条件', '不通过条件', '证据要求', '证据不足时', '仅诊断 · 执行效率']) {
    await form.getByRole('textbox', { name, exact: true }).fill('旧版规则稿 · ' + name)
  }
  await form.getByRole('button', { name: '保存本地草稿' }).click()
  await page.getByRole('link', { name: '查看全部场景' }).click()
  await state.getByRole('button', { name: /^草稿/ }).click()
  await expect(state.getByRole('button', { name: /^草稿/ })).toContainText('9')
  await directory.getByRole('searchbox').fill('B 更新草稿')
  await expect(published).toHaveCount(1)
  await directory.getByRole('link', { name: '本地规则稿 · v1' }).click()
  await expect(form.getByRole('textbox', { name: '通过条件', exact: true })).toHaveValue('旧版规则稿 · 通过条件')
  expect(requests.filter(entry => entry.method !== 'GET')).toEqual([])
})

test('二版编辑导航与吸顶使用正式场景和实际滚动', async ({ page }, info) => {
  const { library } = await fixture()
  await login(page)
  const link = '/portal/projects/plans-library/scenarios/' + library.older + '/versions/1'
  await page.goto(link + '?lang=zh')
  await expect(page.getByRole('heading', { name: 'B 固定发布标题' })).toBeVisible()
  await page.getByRole('button', { name: '版本记录' }).click()
  const history = page.getByRole('dialog', { name: '版本记录' })
  await expect(history.getByRole('link', { name: '查看发布版 v1' })).toHaveAttribute('aria-current', 'page')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: '版本记录' })).toBeFocused()
  await viewportPhoto(page, info, 'p05-detail-1440-zh')
  await page.getByRole('link', { name: '基于此版编辑' }).click()
  const list = page.getByRole('navigation', { name: '场景目录' })
  await expect(list.getByText('B 固定发布标题', { exact: true })).toBeVisible()
  await expect(list.getByText('库存冻结题本', { exact: false })).toBeVisible()
  await viewportPhoto(page, info, 'p05-editor-1440-zh')
  const sticky = page.locator('.workspace-top')
  await page.setViewportSize({ width: 360, height: 780 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.getByRole('button', { name: 'Switch to English', exact: true }).click()
  await expect(page.locator('.scenario-rule-form').getByRole('heading', { name: 'Edit decision rules' })).toBeVisible()
  await viewportPhoto(page, info, 'p05-editor-360-en')
  await page.getByRole('button', { name: '切换中文', exact: true }).click()
  await page.locator('.scenario-rule-form').getByRole('button', { name: '保存本地草稿' }).scrollIntoViewIfNeeded()
  await expect(sticky).toHaveAttribute('data-scrolled', 'true')
  expect((await sticky.boundingBox())?.y ?? -1).toBeGreaterThanOrEqual(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  await viewportPhoto(page, info, 'p05-editor-scroll-360-zh')
})

test('二版 P06 仅工作区切语，焦点和选中版本保留', async ({ page }, info) => {
  await login(page)
  await page.goto(assistants + '/runner/plans-hist?lang=zh')
  await expect(page.getByRole('region', { name: '当前查看版本提示' })).toContainText('plans-hist')
  await expect(page.getByRole('button', { name: '查看依据', exact: true })).toBeVisible()
  await viewportPhoto(page, info, 'p06-current-1440-zh')
  await expect(page.locator('.p06-hub').getByRole('link', { name: 'English', exact: true })).toHaveCount(0)
  const locale = page.getByRole('button', { name: 'Switch to English', exact: true })
  await locale.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: '切换中文' })).toBeFocused()
  await expect(page.getByRole('region', { name: 'Selected version summary' })).toContainText('plans-hist')
  await expect(page.getByRole('button', { name: 'Evidence', exact: true })).toBeVisible()
  await viewportPhoto(page, info, 'p06-current-1440-en')
  await page.setViewportSize({ width: 360, height: 780 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.getByRole('button', { name: 'Jump to scope' }).click()
  await expect(page.getByRole('heading', { name: 'Evaluation scope' })).toBeFocused()
  await expect(page.locator('.workspace-top')).toHaveAttribute('data-scrolled', 'true')
  await viewportPhoto(page, info, 'p06-scope-scroll-360-en')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Evidence', exact: true })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await viewportPhoto(page, info, 'p06-evidence-360-en')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Evidence', exact: true })).toBeFocused()
})

for (const { width, height } of [{ width: 1440, height: 900 }, { width: 360, height: 780 }]) {
  for (const lang of ['zh', 'en']) {
    test(`P05 弹窗布局与键盘 ${width} ${lang}`, async ({ page }, info) => {
      const { scenario } = await fixture()
      const zh = lang === 'zh'
      await page.setViewportSize({ width, height })
      await login(page)
      const detail = directory + '/' + scenario + '/versions/1'
      await page.goto(detail + '?lang=' + lang)

      async function inspectDialog(title: string, image: string) {
        const trigger = page.getByRole('button', { name: title, exact: true })
        await trigger.click()
        const dialog = page.getByRole('dialog', { name: title })
        await expect(dialog).toBeVisible()
        const bounds = () => dialog.evaluate(element => {
          const rect = element.getBoundingClientRect()
          const content = element.lastElementChild!.getBoundingClientRect()
          const style = getComputedStyle(element)
          return { x: rect.x, y: rect.y, width: rect.width, height: rect.height,
            availableWidth: document.documentElement.clientWidth,
            availableHeight: document.documentElement.clientHeight,
            leftMargin: parseFloat(style.marginLeft), rightMargin: parseFloat(style.marginRight),
            inset: parseFloat(getComputedStyle(element.lastElementChild!).paddingLeft),
            scrollWidth: element.scrollWidth, contentWidth: content.width,
            scrollHeight: element.scrollHeight, clientHeight: element.clientHeight }
        })
        await expect.poll(async () => {
          const box = await bounds()
          return Math.abs(box.y + (box.height - box.availableHeight) / 2)
        }).toBeLessThan(2)
        const geometry = await bounds()
        await info.attach(image + '-geometry', { contentType: 'application/json', body: JSON.stringify(geometry) })
        expect(geometry.leftMargin).toBeGreaterThanOrEqual(11)
        expect(Math.abs(geometry.leftMargin - geometry.rightMargin)).toBeLessThan(2)
        expect(Math.abs(geometry.x + (geometry.width - geometry.availableWidth) / 2)).toBeLessThan(8)
        expect(geometry.x).toBeGreaterThanOrEqual(11)
        expect(geometry.y).toBeGreaterThanOrEqual(13)
        expect(geometry.inset).toBeGreaterThanOrEqual(16)
        expect(geometry.scrollWidth).toBeLessThanOrEqual(Math.ceil(geometry.width))
        await viewportPhoto(page, info, image)
        if (image === 'preview-long') {
          expect(geometry.scrollHeight).toBeGreaterThan(geometry.clientHeight)
          expect(await dialog.evaluate(element => {
            element.scrollTop = element.scrollHeight
            return element.scrollTop
          })).toBeGreaterThan(0)
        }
        const close = dialog.getByRole('button', { name: '关闭弹窗', exact: true })
        await expect(close).toBeFocused()
        await page.keyboard.press('Tab')
        await expect(dialog.locator('.p05-dialog-body')).toBeFocused()
        await page.keyboard.press('Shift+Tab')
        await expect(close).toBeFocused()
        await page.keyboard.press('Escape')
        await expect(dialog).toHaveCount(0)
        await expect(trigger).toBeFocused()
      }

      const history = zh ? '版本记录' : 'Version history'
      await inspectDialog(history, 'history-detail')
      await page.getByRole('link', { name: zh ? '基于此版编辑' : 'Edit as draft' }).click()
      await inspectDialog(history, 'history-editor')
      const preview = zh ? '预览变更' : 'Preview edits'
      await inspectDialog(preview, 'preview-empty')
      const goal = page.locator('.scenario-rule-form textarea').first()
      await goal.fill('超长合成变更'.repeat(240))
      await inspectDialog(preview, 'preview-long')
    })
  }
}

test('P05 带入后换方案，明确重选版本和题目并保留助手', async ({ page }, info) => {
  const { scenario, alternate } = await fixture()
  await login(page)
  const requests = requestJournal(page)
  const draft = (await (await page.request.get(api + '/scenarios')).json() as { id: string }[])[0].id
  expect(draft).not.toBe(scenario)
  const fixturePlan = { name: '隔离多版本方案', goal: '核对库存', suite_id: 'stock', suite_version_id: 'v2', case_ids: ['m03'] }
  const created = await page.request.post(api + '/scenarios', { data: fixturePlan })
  expect(created.status()).toBe(201)
  const multi = (await created.json()).id as string
  const versionsPath = api + '/scenarios/' + multi + '/versions'
  expect((await page.request.post(versionsPath, { data: { expected_revision: 1 } })).status()).toBe(201)
  expect((await page.request.put(api + '/scenarios/' + multi, {
    data: { ...fixturePlan, expected_revision: 1, case_ids: ['m02'] },
  })).status()).toBe(200)
  expect((await page.request.post(versionsPath, { data: { expected_revision: 2 } })).status()).toBe(201)
  await page.goto(directory + '/' + scenario + '/versions/1/cases?case=m02&lang=zh')
  await page.getByRole('link', { name: '用此题新建评测' }).click()
  const plan = page.getByRole('combobox', { name: '评测方案', exact: true })
  const version = page.getByRole('combobox', { name: '已发布版本', exact: true })
  const trialCase = page.getByRole('combobox', { name: '选择试跑题目' })
  const agent = page.getByRole('combobox', { name: '被测助手版本' })
  const preview = page.getByRole('complementary', { name: '本次评测预览' })
  await expect(preview).toContainText('第 3 页')
  const historical = await agent.locator('option').evaluateAll(options =>
    options.map(option => (option as HTMLOptionElement).value).find(value => value.includes('plans-hist')))
  expect(historical).toBeTruthy()
  await agent.selectOption(historical!)
  await plan.selectOption(alternate)
  await expect(version).toHaveValue('')
  await expect(version.locator('option:not(:disabled)')).toHaveCount(1)
  await expect(trialCase).toHaveCount(0)
  await expect(agent).toHaveValue(historical!)
  await expect(preview).not.toContainText('第 3 页')
  await version.selectOption('1')
  await expect(trialCase).toHaveValue('')
  await expect(trialCase.locator('option:not(:disabled)')).toHaveCount(1)
  await trialCase.selectOption('m03')
  await expect(preview).toContainText('0件')
  await viewportPhoto(page, info, 'p02-alternate-selected')
  await page.route('**' + versionsPath, route => route.fulfill({ status: 503, json: { detail: 'fixture read failure' } }))
  await plan.selectOption(multi)
  await expect(page.getByRole('alert').filter({ hasText: '读取项目方案或助手信息失败' })).toBeVisible()
  await expect(version).toBeDisabled()
  await expect(trialCase).toHaveCount(0)
  await expect(page.getByText(/该方案尚无已发布版本/)).toHaveCount(0)
  await page.unroute('**' + versionsPath)
  await page.getByRole('button', { name: '重试读取', exact: true }).click()
  await expect(plan).toHaveValue(multi)
  await expect(version).toHaveValue('')
  await expect(version.locator('option:not(:disabled)')).toHaveCount(2)
  let finishRead = () => {}
  let readArrived = false
  const pendingRead = new Promise<void>(resolve => { finishRead = resolve })
  await page.route('**' + versionsPath + '/1', async route => {
    readArrived = true
    await pendingRead
    try { await route.continue() } catch { /* The superseded read may be canceled. */ }
  })
  await version.selectOption('1')
  await expect.poll(() => readArrived).toBe(true)
  try {
    await plan.selectOption(scenario)
    await expect(version).toHaveValue('')
  } finally {
    finishRead()
  }
  await expect(version.locator('option:not(:disabled)')).toHaveCount(3)
  await version.selectOption('2')
  await trialCase.selectOption('m02')
  await expect(preview).toContainText('第 9 页')
  await plan.selectOption(draft)
  await expect(version).toBeDisabled()
  await expect(page.getByText(/该方案尚无已发布版本/)).toBeVisible()
  await expect(trialCase).toHaveCount(0)
  await plan.selectOption(scenario)
  await version.selectOption('1')
  await trialCase.selectOption('m02')
  await expect(preview).toContainText('第 3 页')
  await page.getByRole('button', { name: 'Switch to English' }).click()
  await expect(page.getByRole('combobox', { name: 'Assistant version' })).toHaveValue(historical!)
  await page.getByRole('link', { name: 'Back to source scenario' }).click()
  await expect(page).toHaveURL(new RegExp('/versions/1/cases\\?case=m02'))
  await info.attach('fixture-writes', { contentType: 'application/json',
    body: JSON.stringify({ createdScenario: multi, writes: 4, isolated: true }) })
  expect(requests.filter(item => item.method !== 'GET')).toEqual([])
  await info.attach('p02-requests', { contentType: 'application/json', body: JSON.stringify(requests) })
})

test('P02 纠正有效方案的缺失或错误版本和题号时保持明确选择', async ({ page }, info) => {
  const { scenario } = await fixture()
  await login(page)
  const requests = requestJournal(page)
  const target = project + '/evaluations/new?mode=trial&lang=zh&scenario=' + scenario
  const version = page.getByRole('combobox', { name: '已发布版本', exact: true })
  const trialCase = page.getByRole('combobox', { name: '选择试跑题目' })
  const correct = page.getByRole('button', { name: '重新选择可用方案', exact: true })
  for (const suffix of ['', '&version=99']) {
    await page.goto(target + suffix)
    await expect(version.locator('option:not(:disabled)')).toHaveCount(3)
    await expect(version).toHaveValue('')
    await expect(trialCase).toHaveCount(0)
    await correct.click()
    await expect(version).toBeFocused()
    await expect(page.getByRole('combobox', { name: '评测方案', exact: true })).toHaveValue(scenario)
    await version.selectOption('2')
    await expect(trialCase).toHaveValue('')
    await trialCase.selectOption('m02')
    await expect(page.getByLabel('本次评测预览')).toContainText('第 9 页')
  }
  await page.goto(target + '&version=3&case=not-there')
  await expect(trialCase).toHaveValue('')
  await correct.click()
  await expect(trialCase).toBeFocused()
  await expect(version).toHaveValue('3')
  await trialCase.selectOption('m02')
  await expect(page.getByLabel('本次评测预览')).toContainText('第 3 页')
  await viewportPhoto(page, info, 'p02-corrected-v3-m02')
  expect(requests.filter(item => item.method !== 'GET')).toEqual([])
})

test('历史导入无内部步骤保持未知，P06 与 P02 同源区分入口', async ({ page }, info) => {
  await login(page)
  await page.goto(assistants + '/runner/plans-hist?lang=zh')
  const requests = requestJournal(page)
  await page.getByRole('button', { name: '查看依据', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('历史导入未采集内部执行步骤')
  await expect(dialog).not.toContainText('外部或黑盒入口未采集')
  await viewportPhoto(page, info, 'historical-evidence-zh')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Switch to English' }).click()
  await page.getByRole('button', { name: 'Evidence', exact: true }).click()
  await expect(dialog).toContainText('No internal execution steps were collected for this historical import.')
  await viewportPhoto(page, info, 'historical-evidence-en')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '切换中文' }).click()
  await page.getByRole('link', { name: '用此助手版本新建评测' }).click()
  await expect(page.getByText('历史导入入口', { exact: false }).first()).toBeVisible()
  const preview = page.getByRole('complementary', { name: '本次评测预览' })
  await expect(preview).toContainText('历史导入（仅只读核对')
  await expect(preview).not.toContainText('外部入口')
  await page.getByRole('button', { name: 'Switch to English' }).click()
  await expect(page.getByRole('complementary', { name: 'Evaluation preview' })).toContainText('Historical import')
  await viewportPhoto(page, info, 'historical-p02-en')
  expect(requests.filter(item => item.method !== 'GET')).toEqual([])
})

for (const source of ['scenario', 'assistant'] as const) {
  for (const first of ['top-language', 'keyboard-language', 'select'] as const) {
    test(`P2-TR1 刷新后接续 ${source} ${first}`, async ({ page }, info) => {
      const { scenario, alternate } = await fixture()
      await login(page)
      const requests = requestJournal(page)
      const sourceLink = source === 'scenario' ? '用此题新建评测' : '用此助手版本新建评测'
      await page.goto(source === 'scenario'
        ? directory + '/' + scenario + '/versions/1/cases?case=m02&lang=zh'
        : assistants + '/runner/plans-hist?lang=zh')
      await page.getByRole('link', { name: sourceLink, exact: true }).click()

      const preview = page.locator('.p2-preview')
      const plan = page.getByRole('combobox', { name: /^(评测方案|Evaluation plan)$/ })
      const version = page.getByRole('combobox', { name: /^(已发布版本|Published version)$/ })
      const trialCase = page.getByRole('combobox', { name: /^(选择试跑题目|Trial case)$/ })
      const agent = page.getByRole('combobox', { name: /^(被测助手版本|Assistant version)$/ })
      const back = page.getByRole('link', { name: /^(返回来源|Back to source)/ })
      const expected = source === 'scenario' ? '15件' : '历史导入'
      const readEntry = async () => page.evaluate(() => ({
        url: location.pathname + location.search,
        key: window.history.state?.key as string | undefined,
        stateKeys: Object.keys(window.history.state?.usr ?? {}).sort(),
        focus: document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName,
        visible: Boolean(document.querySelector('.p2-page')),
        expired: Boolean(document.querySelector('.registry-alert')?.textContent?.match(/来源选择已失效|source selection has expired/)),
      }))
      const states: Awaited<ReturnType<typeof readEntry>>[] = []
      await expect(preview).toContainText(expected)
      await expect(back).toBeVisible()
      const previous = await readEntry()
      expect(previous.stateKeys).toContain('resourceOrigin')
      states.push(previous)
      await page.getByRole('textbox', { name: '评测目标' }).fill('刷新前临时草稿')
      const authSince = requests.length
      const who = await (await page.request.get('/api/v1/auth/me')).json() as { user: { id: string } }
      await page.addInitScript(() => {
        const observations: { key: unknown; origin: boolean; focus: string | null; ghost: boolean }[] = []
        Object.assign(window, { refreshedEvaluationFrames: observations })
        let frame = 0
        function capture() {
          frame += 1
          if (document.querySelector('.p2-preview') && observations.length < 3) observations.push({
            key: history.state?.key,
            origin: Object.hasOwn(history.state?.usr ?? {}, 'resourceOrigin'),
            focus: document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName ?? null,
            ghost: document.querySelector('.turn-stage')?.hasAttribute('data-travel') ?? false,
          })
          if (observations.length < 3 && frame < 300) requestAnimationFrame(capture)
        }
        requestAnimationFrame(capture)
      })
      await page.reload()
      try {
        await expect(preview).toContainText(expected)
        await expect(back).toHaveCount(0)
        await expect(page.getByRole('textbox', { name: '评测目标' })).not.toHaveValue('刷新前临时草稿')
        expect(requests.slice(authSince).some(request => request.path === '/api/v1/auth/me')).toBe(true)
        const afterReload = await readEntry()
        states.push(afterReload)
        if (first === 'select') {
          if (source === 'scenario') await plan.selectOption(alternate)
          else {
            const runnable = await agent.locator('option').evaluateAll(options =>
              options.map(option => (option as HTMLOptionElement).value).find(value => value.endsWith('v1')))
            expect(runnable).toBeTruthy()
            await agent.selectOption(runnable!)
          }
        } else {
          const toggle = page.getByRole('banner').getByRole('button', { name: 'Switch to English', exact: true })
          if (first === 'keyboard-language') await toggle.press('Enter')
          else await toggle.click()
        }
        states.push(await readEntry())
        await expect(preview).toBeVisible()
        const afterAction = await readEntry()
        expect(afterAction.key).not.toBe(previous.key)
        expect(afterAction.stateKeys).not.toContain('resourceOrigin')
        expect(afterAction.expired).toBe(false)
        if (first !== 'select') {
          await expect(page.locator('html')).toHaveAttribute('lang', 'en')
          const toggle = page.getByRole('banner').getByRole('button', { name: '切换中文', exact: true })
          if (first === 'top-language') await toggle.press('Space')
          else await toggle.click()
          await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
          await expect(page.getByRole('banner').getByRole('button', { name: 'Switch to English', exact: true })).toBeFocused()
          await expect(preview).toContainText(expected)
        }
        if (source === 'scenario') {
          await plan.selectOption(alternate)
          await version.selectOption('1')
          await trialCase.selectOption('m03')
          await expect(preview).toContainText('第 4 页')
        }
        await plan.selectOption(scenario)
        await version.selectOption('2')
        await trialCase.selectOption('m02')
        await expect(preview).toContainText('第 9 页')
        if (first === 'select') {
          await page.locator('.workspace-locale').click()
          await expect(page.locator('html')).toHaveAttribute('lang', 'en')
          await page.getByRole('banner').getByRole('button', { name: '切换中文', exact: true }).click()
          await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
        }
        await expect(back).toHaveCount(0)
        expect(requests.filter(request => request.method !== 'GET')).toEqual([])
      } finally {
        states.push(await readEntry())
        const frames = await page.evaluate(() =>
          (window as Window & { refreshedEvaluationFrames?: { origin: boolean; ghost: boolean }[] }).refreshedEvaluationFrames ?? [])
        await info.attach('refresh-entry-and-requests', { contentType: 'application/json',
          body: JSON.stringify({ source, first, principal: who.user.id, states, frames, requests }) })
        await viewportPhoto(page, info, 'refresh-final-or-failure')
      }
    })
  }
}

for (const source of ['scenario', 'assistant'] as const) {
  test(`P2-TR1 刷新核权、旧来源往返及撤权重授 ${source}`, async ({ page }, info) => {
    const { scenario } = await fixture()
    await login(page, 'sets-return-reader@example.test', secret)
    const journal = requestJournal(page)
    const scenarioSource = directory + '/' + scenario + '/versions/1/cases?case=m02&lang=zh'
    const assistantSource = assistants + '/runner/plans-hist?lang=zh'
    const launch = source === 'scenario' ? '用此题新建评测' : '用此助手版本新建评测'
    await page.goto(source === 'scenario' ? scenarioSource : assistantSource)
    await page.getByRole('link', { name: launch, exact: true }).click()
    const preview = page.locator('.p2-preview')
    const back = page.getByRole('link', { name: /^(返回来源|Back to source)/ })
    const expected = source === 'scenario' ? '15件' : '历史导入'
    await expect(preview).toContainText(expected)
    await expect(back).toBeVisible()
    const explicitUrl = page.url()
    const keyBeforeReload = await page.evaluate(() => history.state.key as string)
    let continueAuth = () => {}
    let authStarted = false
    const gate = new Promise<void>(resolve => { continueAuth = resolve })
    await page.route('**/api/v1/auth/me', async route => {
      authStarted = true
      await gate
      try { await route.continue() } catch { /* A newer identity read may cancel this one. */ }
    }, { times: 1 })
    await page.reload({ waitUntil: 'domcontentloaded' })
    try {
      await expect.poll(() => authStarted).toBe(true)
      await expect(page.locator('.p2-page, .scenario-workspace, .p06-current-bar')).toHaveCount(0)
      await expect(page.getByRole('button', { name: /确认本次预览条件/ })).toHaveCount(0)
      await viewportPhoto(page, info, 'refresh-waiting-authorization')
    } finally {
      continueAuth()
    }
    await expect(preview).toContainText(expected)
    await expect(back).toHaveCount(0)
    await page.goBack()
    await expect(page.getByRole('link', { name: launch, exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: launch, exact: true })).not.toBeFocused()
    await page.goForward()
    await expect(page).toHaveURL(explicitUrl)
    await expect(preview).toContainText(expected)
    await expect(back).toHaveCount(0)

    await fixtureCommand('revoke-return-reader')
    const denied: unknown[] = []
    await page.addInitScript(() => {
      const observations: unknown[] = []
      Object.assign(window, { b07DeniedFrames: observations })
      function capture() {
        observations.push({
          evaluation: Boolean(document.querySelector('.p2-page')),
          resource: Boolean(document.querySelector('.scenario-workspace, .p06-current-bar')),
          ghost: document.querySelector('.turn-stage')?.hasAttribute('data-travel') ?? false,
          focus: document.activeElement?.tagName,
        })
        if (observations.length < 60) requestAnimationFrame(capture)
      }
      requestAnimationFrame(capture)
    })
    try {
      await page.reload()
      await expect(page.getByText('项目不存在或无权访问。', { exact: true })).toBeVisible()
      await expect(preview).toHaveCount(0)
      await expect(back).toHaveCount(0)
      const frames = await page.evaluate(() => (window as Window & {
        b07DeniedFrames?: { evaluation: boolean; resource: boolean; ghost: boolean }[],
      }).b07DeniedFrames ?? [])
      expect(frames.length).toBeGreaterThan(0)
      expect(frames.every(frame => !frame.evaluation && !frame.resource && !frame.ghost)).toBe(true)
      denied.push(...frames)
      await viewportPhoto(page, info, 'refresh-membership-denied')
    } finally {
      await fixtureCommand('restore-return-reader')
    }
    await page.reload()
    await expect(preview).toContainText(expected)
    await expect(back).toHaveCount(0)
    await expect(page.locator('.p2-confirmed')).toHaveCount(0)
    expect(journal.filter(request => request.method !== 'GET')).toEqual([])
    await info.attach('visit-authorization-and-frames', { contentType: 'application/json',
      body: JSON.stringify({ source, explicitUrl, keyBeforeReload, denied, requests: journal }) })
  })
}

for (const source of ['scenario', 'assistant'] as const) {
  for (const outcome of ['identity-allowed', 'identity-denied', 'project-allowed'] as const) {
    test(`P2-TR1 等待核权时切语 ${source} ${outcome}`, async ({ page, context }, info) => {
      const { scenario, alternate } = await fixture()
      const protectedProject = '/api/v1/projects'
      const identityPath = '/api/v1/auth/me'
      await login(page, 'sets-return-reader@example.test', secret)
      const launch = source === 'scenario' ? '用此题新建评测' : '用此助手版本新建评测'
      await page.goto(source === 'scenario'
        ? directory + '/' + scenario + '/versions/1/cases?case=m02&lang=zh'
        : assistants + '/runner/plans-hist?lang=zh')
      await page.getByRole('link', { name: launch, exact: true }).click()
      const preview = page.locator('.p2-preview')
      await expect(preview).toContainText(source === 'scenario' ? '15件' : '历史导入')
      await expect(page.getByRole('link', { name: /^返回来源/ })).toBeVisible()
      const denied = outcome === 'identity-denied'
      const revoke = denied && source === 'scenario'
      const heldPath = outcome === 'project-allowed' ? protectedProject : identityPath
      if (revoke) await fixtureCommand('revoke-return-reader')
      if (denied && source === 'assistant') {
        const peer = await context.newPage()
        await login(peer, 'sets-peer@example.test', secret)
      }
      const subject = (await (await page.request.get(identityPath)).json()).user.id as string
      const permitted = await (await page.request.get(protectedProject)).json() as { id: string }[]
      expect(permitted.some(item => item.id === 'sets-alpha')).toBe(!denied)
      const reads: { type: string; path: string; t: number; status?: number }[] = []
      page.on('request', request => {
        const path = new URL(request.url()).pathname
        if (path.startsWith('/api/v1/')) reads.push({ type: request.method(), path, t: Date.now() })
      })
      page.on('response', response => {
        const path = new URL(response.url()).pathname
        if (path === heldPath || path === identityPath || path === protectedProject) {
          reads.push({ type: 'response', path, status: response.status(), t: Date.now() })
        }
      })
      await page.addInitScript(() => {
        const frames: unknown[] = []
        Object.assign(window, { pendingLocaleFrames: frames })
        let previous = ''
        function sample() {
          const frame = {
            key: history.state?.key as string | undefined,
            origin: Object.hasOwn(history.state?.usr ?? {}, 'resourceOrigin'),
            url: location.pathname + location.search,
            lang: document.documentElement.lang,
            privateView: Boolean(document.querySelector('.p2-preview, .scenario-workspace, .p06-current-bar')),
            ghost: document.querySelector('.turn-stage')?.hasAttribute('data-travel') ?? false,
            focus: document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName,
            expired: /来源选择已失效|source selection has expired/.test(document.querySelector('.registry-alert')?.textContent ?? ''),
          }
          const value = JSON.stringify(frame)
          if (value !== previous) frames.push({ ...frame, t: Date.now() })
          previous = value
          requestAnimationFrame(sample)
        }
        requestAnimationFrame(sample)
      })
      let release = () => {}
      let started = 0
      const gate = new Promise<void>(resolve => { release = resolve })
      await page.route('**/api/v1/**', async route => {
        if (new URL(route.request().url()).pathname === heldPath) {
          started += 1
          await gate
        }
        try { await route.continue() } catch { /* The browser may cancel a superseded identity read. */ }
      })
      const record = () => page.evaluate(() => ({
        t: Date.now(), url: location.pathname + location.search, key: history.state?.key as string,
        stateKeys: Object.keys(history.state?.usr ?? {}).sort(),
        lang: document.documentElement.lang, focus: document.activeElement?.getAttribute('aria-label'),
      }))
      const states: { label: string; entry: Awaited<ReturnType<typeof record>> }[] = []
      const locale = page.locator('.workspace-locale')
      try {
        await page.reload({ waitUntil: 'domcontentloaded' })
        await expect.poll(() => started).toBe(1)
        await expect(locale).toBeEnabled()
        await expect(preview).toHaveCount(0)
        const before = await record()
        expect(before.stateKeys).toContain('resourceOrigin')
        states.push({ label: 'held', entry: before })
        if (heldPath === protectedProject) {
          expect(reads.some(request => request.type === 'response' && request.path === identityPath)).toBe(true)
          await locale.focus()
          await locale.press('Enter')
          await expect(locale).toHaveAccessibleName('切换中文')
          await locale.press('Space')
          await expect(locale).toHaveAccessibleName('Switch to English')
          await locale.press('Enter')
        } else {
          await locale.click()
        }
        await expect(locale).toHaveAccessibleName('切换中文')
        await expect(preview).toHaveCount(0)
        expect(reads.some(request => request.type === 'response' && request.path === heldPath)).toBe(false)
        if (heldPath === identityPath) {
          expect(reads.some(request => request.type === 'GET' && request.path === protectedProject)).toBe(false)
        }
        states.push({ label: 'switched while held', entry: await record() })
        await viewportPhoto(page, info, 'pending-language')
        states.push({ label: 'release', entry: await record() })
        release()
        if (denied) {
          await expect(page.getByText('Project not found or access denied.', { exact: true })).toBeVisible()
          await expect(preview).toHaveCount(0)
        } else {
          await expect(preview).toContainText(source === 'scenario' ? '15件' : 'Historical import')
          await expect(page).toHaveURL(/lang=en/)
        }
        const stable = await record()
        states.push({ label: 'stable', entry: stable })
        expect(stable.lang).toBe('en')
        await expect(page.getByRole('link', { name: /^Back to source/ })).toHaveCount(0)
        await viewportPhoto(page, info, 'settled-english')
        if (!denied) {
          expect(stable.stateKeys).not.toContain('resourceOrigin')
          await locale.click()
          await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
          const plan = page.getByRole('combobox', { name: '评测方案', exact: true })
          await plan.selectOption(alternate)
          if (source === 'scenario') {
            await page.getByRole('combobox', { name: '已发布版本', exact: true }).selectOption('1')
            await page.getByRole('combobox', { name: '选择试跑题目' }).selectOption('m03')
          }
          await expect(preview).toContainText('第 4 页')
        }
        expect(reads.some(request => /^(POST|PUT|PATCH|DELETE)$/.test(request.type))).toBe(false)
      } finally {
        release()
        if (revoke) await fixtureCommand('restore-return-reader')
        const frames = await page.evaluate(() => (window as Window & { pendingLocaleFrames?: unknown[] }).pendingLocaleFrames ?? [])
        states.push({ label: 'final', entry: await record() })
        await info.attach('held-locale-identity-project', { contentType: 'application/json',
          body: JSON.stringify({ source, outcome, subject, started, reads, states, frames }) })
        await viewportPhoto(page, info, 'last-frame')
      }
    })
  }
}

test('P2-TR1 离开待核刷新条目后丢弃切语意图并维持旧条目失效', async ({ page }, info) => {
  const { scenario } = await fixture()
  await login(page)
  const source = directory + '/' + scenario + '/versions/1/cases?case=m02&lang=zh'
  await page.goto(source)
  const launch = page.getByRole('link', { name: '用此题新建评测', exact: true })
  await launch.click()
  await expect(page.locator('.p2-preview')).toContainText('15件')
  const journal = requestJournal(page)
  let release = () => {}
  let held = false
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/v1/auth/me', async route => {
    held = true
    await gate
    try { await route.continue() } catch { /* Returning to the source can supersede the first identity read. */ }
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  const locale = page.locator('.workspace-locale')
  try {
    await expect.poll(() => held).toBe(true)
    await locale.click()
    await expect(locale).toHaveAccessibleName('切换中文')
    await expect(page.locator('.p2-preview')).toHaveCount(0)
    await page.goBack()
    await expect(page).toHaveURL(source)
  } finally {
    release()
  }
  await expect(launch).toBeVisible()
  await expect(launch).not.toBeFocused()
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
  await page.goForward()
  await expect(page.getByText('来源选择已失效，请在当前项目重新选择。', { exact: true })).toBeVisible()
  await expect(page.locator('.p2-preview')).toHaveCount(0)
  await expect(page.getByRole('link', { name: /返回来源/ })).toHaveCount(0)
  expect(journal.filter(request => request.method !== 'GET')).toEqual([])
  await info.attach('left-pending-entry-requests', { contentType: 'application/json', body: JSON.stringify(journal) })
  await viewportPhoto(page, info, 'stale-pop')
})
