import { execFile } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { promisify } from 'node:util'
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import type { ExperimentComparison } from '../src/api/client'

test.use({ trace: 'off' })

const project = 's2-comparison'
const runs = '/api/v1/projects/' + project + '/runs'
const experiment = project + '/experiments/00000000-0000-4000-8000-000000000004'
const workflow = '/portal/projects/' + experiment + '/quality'
const switcher = (page: Page) => page.getByRole('combobox', { name: '切换项目' })
const workspacePicker = (page: Page) => page.getByRole('button', { name: /切换项目/ })
const suiteTitle = '财报问答 · 退化问题复测'
const privateQuestion = '本期收入是多少？'
const comparisonTitle = '改动对比 | KEI Fabric'

async function login(request: APIRequestContext) {
  const email = process.env.KEI_HUB_OPERATOR
  const password = process.env.KEI_HUB_OPERATOR_PASSWORD
  if (!email || !password) throw new Error('需要隔离数据库及操作者账号')
  await expect(await request.post('/api/v1/auth/login', { data: { email, password } })).toBeOK()
}

async function chooseFromWorkspace(page: Page, name: string) {
  await workspacePicker(page).click()
  await page.getByRole('menuitem').filter({ has: page.getByText(name, { exact: true }) }).click()
}

async function exitWorkspace(page: Page) {
  await page.getByRole('button', { name: /账号菜单/ }).click()
  await page.getByRole('menuitem', { name: '退出登录' }).click()
}

function consoleErrors(page: Page) {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  return errors
}

async function watchText(page: Page, forbidden: string[]) {
  const probe = await page.evaluateHandle(phrases => {
    const hits = new Set<string>()
    const sample = () => {
      const content = document.documentElement.textContent ?? ''
      for (const phrase of phrases) if (content.includes(phrase)) hits.add(phrase)
    }
    const observer = new MutationObserver(sample)
    observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true })
    sample()
    return () => { sample(); observer.disconnect(); return [...hits] }
  }, forbidden)
  return async () => {
    const hits = await probe.evaluate(stop => stop())
    await probe.dispose()
    expect(hits).toEqual([])
  }
}

async function registerNewAccount(page: Page) {
  await page.getByRole('link', { name: '前往登录工作台' }).click()
  await page.getByRole('link', { name: '注册账号', exact: true }).click()
  await page.getByLabel('姓名', { exact: true }).fill('新项目账号')
  await page.getByLabel('工作邮箱', { exact: true }).fill(randomUUID() + '@example.org')
  await page.getByLabel('设置密码', { exact: true }).fill('Aa1!' + randomBytes(12).toString('hex'))
  await page.getByRole('button', { name: '创建账号', exact: true }).click()
}

async function openComparisonTabs(page: Page) {
  await login(page.request)
  const peer = await page.context().newPage()
  for (const tab of [page, peer]) {
    await tab.goto(workflow)
    await expect(tab.getByRole('heading', { name: suiteTitle })).toBeVisible()
    await expect(tab.getByRole('link', { name: privateQuestion })).toBeVisible()
    await expect(workspacePicker(tab)).toHaveAccessibleName('切换项目 · ' + project)
    await expect(tab).toHaveTitle(suiteTitle + ' · ' + comparisonTitle)
  }
  return peer
}

async function expectComparisonCleared(page: Page) {
  await expect(page.locator('body')).not.toContainText(suiteTitle)
  await expect(page.locator('body')).not.toContainText(privateQuestion)
  await expect(workspacePicker(page)).toHaveCount(0)
  await expect(page).toHaveTitle(comparisonTitle)
}

async function expectSessionRecheck(pages: Page[], authenticated: boolean, changeSession: () => Promise<void>) {
  let release!: () => void
  const gate = new Promise<void>(ready => { release = ready })
  const replies = new Map<Page, boolean>()
  for (const page of pages) {
    await page.route('**/api/v1/auth/me', async route => {
      const response = await route.fetch()
      replies.set(page, (await response.json()).authenticated)
      await gate
      await route.fulfill({ response })
    }, { times: 1 })
  }
  try {
    await changeSession()
    await expect.poll(() => pages.map(page => replies.get(page))).toEqual(pages.map(() => authenticated))
    for (const page of pages) await expectComparisonCleared(page)
  } finally { release() }
}

async function submitRun(request: APIRequestContext, input: string) {
  const response = await request.post(runs, { data: {
    agent_id: 'runner', version_id: 'v1', input_text: input, submission_key: randomUUID(),
  } })
  expect(response.status()).toBe(202)
  return String((await response.json()).id)
}

async function expectRowMotion(rows: Locator, reduced = false) {
  const styles = await rows.evaluateAll(items => items.map(item => {
    const style = getComputedStyle(item)
    return { index: item.getAttribute('data-stagger-index'), animation: style.animationName,
      delay: parseFloat(style.animationDelay) * 1000, duration: parseFloat(style.animationDuration) * 1000,
      opacity: style.opacity }
  }))
  expect(styles.length).toBeGreaterThan(0)
  for (const [index, row] of styles.entries()) {
    expect(row.index).toBe(index < 8 ? String(index) : null)
    if (reduced || index >= 8) {
      expect(row).toMatchObject({ animation: 'none', delay: 0, duration: 0, opacity: '1' })
    } else {
      expect(row.animation).toBe('stagger-row')
      expect(row.delay).toBeCloseTo(index * 26)
      expect(row.duration).toBeGreaterThan(0)
      expect(row.delay + row.duration).toBeLessThanOrEqual(280)
    }
  }
}

test('项目快切、真实哈希复制和两种视口', async ({ page, context }, info) => {
  const errors = consoleErrors(page)
  const reads: string[] = []
  page.on('request', request => {
    if (request.url().includes('/api/v1/projects')) reads.push(new URL(request.url()).pathname)
  })
  await page.goto('/portal/catalog')
  await expect(page.getByRole('link', { name: '前往登录工作台' })).toBeVisible()
  await expect(switcher(page)).toHaveCount(0)
  await expect(page.getByRole('region', { name: '公开只读示例' }).getByRole('link', { name: /财报问答/ })).toBeVisible()
  expect(reads).toEqual([])

  await login(context.request)
  await page.reload()
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => document.fonts.ready)
    await expect(switcher(page)).toBeInViewport()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await page.screenshot({ path: info.outputPath('catalog-' + width + '.png') })
  }
  const listReads = () => reads.filter(path => path === '/api/v1/projects').length
  const beforeFirstSwitch = listReads()
  await switcher(page).selectOption('trade-agent')
  const registry = page.getByRole('region', { name: '已登记项目' })
  await registry.getByRole('link', { name: /专业研究 Agent/ }).click()
  expect(listReads()).toBeGreaterThan(beforeFirstSwitch)
  await registry.getByText('技术记录', { exact: true }).click()
  expect(await switcher(page).locator('option:checked').innerText()).toBe('TradeAgent')
  await expect(switcher(page).locator('[value="hidden-project"]')).toHaveCount(0)
  await expectRowMotion(registry.locator('a.asset-result'))
  await expectRowMotion(registry.locator('.registry-detail li'))
  const version = (await (await context.request.get('/api/v1/projects/trade-agent')).json()).versions[0]
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const clipboard = await page.evaluateHandle(() => navigator.clipboard)
  const commit = registry.getByRole('button', { name: '复制代码提交' })
  const digest = registry.getByRole('button', { name: '复制构建校验值' })
  const feedback = digest.locator('..').locator('[aria-live="polite"]')
  await digest.click()
  await expect(feedback).toHaveText('已复制')
  expect(await clipboard.evaluate(api => api.readText())).toBe(version.build_sha256)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.screenshot({ path: info.outputPath('copy-feedback-390.png') })
  await expect(feedback).toBeEmpty({ timeout: 2200 })
  await commit.press('Enter')
  await expect(commit.locator('..')).toHaveAttribute('data-copied', 'true')
  expect(await clipboard.evaluate(api => api.readText())).toBe(version.source_commit)

  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }))
  await digest.press('Space')
  await expect(digest).toBeFocused()
  await expect(feedback).toHaveText('已复制')
  expect(await clipboard.evaluate(api => api.readText())).toBe(version.build_sha256)
  await page.evaluate(() => { document.execCommand = () => false })
  await commit.press('Space')
  await expect(commit.locator('..').locator('[aria-live]')).toHaveText('复制失败，请手动复制')
  await clipboard.dispose()
  await expect(commit.locator('..').locator('[aria-live]')).toBeEmpty({ timeout: 2200 })

  const beforeSecondSwitch = listReads()
  await switcher(page).selectOption('queue-check')
  await expect(registry.getByRole('heading', { name: 'queue-check · Agent 版本' })).toBeVisible()
  expect(listReads() - beforeSecondSwitch).toBeGreaterThanOrEqual(1)
  expect(listReads() - beforeSecondSwitch).toBeLessThanOrEqual(2)
  expect(errors).toEqual([])
})

test('目录回跳按当前账号的授权清理或保留项目选择', async ({ page }, info) => {
  const selectedPath = '/portal/catalog?project=trade-agent'
  const detailPath = '/api/v1/projects/trade-agent'
  const registry = page.getByRole('region', { name: '已登记项目' })
  const heading = registry.getByRole('heading', { name: 'TradeAgent · Agent 版本' })
  const signIn = registry.getByRole('link', { name: '前往登录工作台' })
  const signOut = page.getByRole('button', { name: '退出登录' })
  const loginHref = '/login?' + new URLSearchParams({ next: selectedPath })
  const errors = consoleErrors(page)

  await login(page.request)
  await page.goto('/portal/catalog')
  await switcher(page).selectOption('trade-agent')
  await expect(heading).toBeVisible()
  await expect(page).toHaveURL(selectedPath)
  const selectedUrl = page.url()
  await exitWorkspace(page)
  await expect(signIn).toHaveAttribute('href', loginHref)

  let detailReads = 0
  page.on('request', request => {
    if (request.method() === 'GET' && new URL(request.url()).pathname === detailPath) detailReads++
  })
  const [list] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/projects'),
    page.waitForEvent('framenavigated', frame => frame === page.mainFrame() && frame.url() === selectedUrl),
    registerNewAccount(page),
  ])
  expect(list.status()).toBe(200)
  expect(await list.json()).toEqual([])
  await expect(registry.getByText('当前身份没有可查看的项目。')).toBeVisible()
  expect(detailReads).toBe(0)
  await expect(registry.getByRole('status')).toHaveText(['当前身份没有可查看的项目。'])
  await expect(registry.getByRole('button', { name: '重试读取' })).toHaveCount(0)
  await expect(page).toHaveURL('/portal/catalog')
  await page.screenshot({ path: info.outputPath('catalog-empty-after-registration.png') })

  await page.goto(selectedPath + '&view=list#registered-projects-title')
  await expect(page).toHaveURL('/portal/catalog?view=list#registered-projects-title')
  await page.goBack()
  await expect(page).toHaveURL('/portal/catalog')
  await signOut.click()
  await expect(signIn).toBeVisible()
  expect(detailReads).toBe(0)
  expect(errors).toEqual([])

  await page.goto(selectedPath)
  await expect(signIn).toHaveAttribute('href', loginHref)
  await signIn.click()
  await page.getByLabel('工作邮箱或本地账号', { exact: true }).fill(process.env.KEI_HUB_OPERATOR!)
  await page.getByLabel('密码', { exact: true }).fill(process.env.KEI_HUB_OPERATOR_PASSWORD!)
  const [detail] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === detailPath),
    page.getByRole('button', { name: '登录', exact: true }).click(),
  ])
  expect(detail.status()).toBe(200)
  await expect(page).toHaveURL(selectedPath)
  await expect(switcher(page)).toHaveValue('trade-agent')
  await expect(heading).toBeVisible()
  expect(errors).toEqual([])
})

test('清单、证据、原文与版本复制数据库记录中的值，弹窗内可降级', async ({ page, context }) => {
  await login(context.request)
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const api = '/api/v1/projects/' + experiment
  const comparison: ExperimentComparison = await (await context.request.get(api + '/comparison')).json()
  const execution = await (await context.request.get(api + '/outputs/v2/income/1/evidence')).json()
  await page.goto(workflow)
  async function checkCopy(button: Locator, expected: string) {
    await button.press('Enter')
    await expect(button.locator('..').locator('[aria-live]')).toHaveText('已复制')
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(expected)
    await expect(button).toBeFocused()
  }
  await page.locator('.comparison-record summary').click()
  await checkCopy(page.getByRole('button', { name: '复制清单校验值' }), comparison.manifest_sha256)
  const evidence = page.getByRole('complementary', { name: '单题详情' })
  await evidence.getByText('改动后的运行过程 · 第 1 次', { exact: true }).click()
  await evidence.getByText('运行过程的技术记录', { exact: true }).click()
  await checkCopy(evidence.getByRole('button', { name: '复制记录校验值' }), execution.sha256)
  await evidence.getByRole('button', { name: /隔离财务摘要/ }).click()
  const source = page.getByRole('dialog', { name: '原文摘录' })
  await source.getByText('技术记录', { exact: true }).click()
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => { throw new DOMException('denied', 'NotAllowedError') }
  })
  await checkCopy(source.getByRole('button', { name: '复制摘录校验值' }), comparison.manifest.suite.sources[0].sha256)
  await page.keyboard.press('Escape')
  await page.getByRole('navigation', { name: '对比记录视图' }).getByRole('link', { name: '资料与记录' }).click()
  await page.getByRole('link', { name: /改动后使用的版本/ }).click()
  const version = page.locator('.node-detail')
  await version.getByText('技术记录', { exact: true }).click()
  await checkCopy(version.getByRole('button', { name: '复制代码提交' }), comparison.manifest.candidate.source_commit)
  await checkCopy(version.getByRole('button', { name: '复制构建校验值' }), comparison.manifest.candidate.build_sha256)
})

test('同一账号往返项目与证据时沿用缓存，过期后在原内容上刷新', async ({ page }) => {
  await login(page.request)
  await page.clock.install()
  const reads: string[] = []
  page.on('request', request => reads.push(new URL(request.url()).pathname))
  await page.goto(workflow)
  const execution = page.getByText('改动后的运行过程 · 第 1 次', { exact: true })
  await execution.click()
  const steps = page.getByRole('list', { name: '运行步骤' })
  await expect(steps).toBeVisible()
  const evidenceReads = () => reads.filter(path => path.endsWith('/evidence')).length
  expect(evidenceReads()).toBe(1)
  await expect(workspacePicker(page)).toHaveAccessibleName('切换项目 · ' + project)
  await expectRowMotion(page.locator('.case-table tbody tr'))
  await page.getByLabel('筛选答题变化').selectOption('关键题由对变错')
  await expectRowMotion(page.locator('.case-table tbody tr'))
  await chooseFromWorkspace(page, 'TradeAgent')
  await expect(page.getByRole('heading', { name: 'TradeAgent', exact: true })).toBeVisible()
  const noLoading = await watchText(page, ['正在读取这次对比', '正在读取运行过程'])
  await page.goBack()
  await execution.click()
  await expect(steps).toBeVisible()
  await noLoading()
  expect(evidenceReads()).toBe(1)

  await chooseFromWorkspace(page, 'TradeAgent')
  await expect(page.getByRole('heading', { name: 'TradeAgent', exact: true })).toBeVisible()
  const later = await page.evaluate(() => Date.now() + 11_000)
  await page.clock.setSystemTime(later)
  let release!: () => void
  const gate = new Promise<void>(resolveGate => { release = resolveGate })
  await page.route('**/comparison', async route => { await gate; await route.continue() })
  const refetch = page.waitForRequest(request => request.url().endsWith('/comparison'))
  const noSkeleton = await watchText(page, ['正在读取这次对比'])
  try {
    await page.goBack()
    await refetch
    await expect(page.getByRole('heading', { name: '财报问答 · 退化问题复测' })).toBeVisible()
    await expect(page.getByRole('button', { name: '正在刷新…' })).toBeVisible()
  } finally { release() }
  await expect(page.getByRole('button', { name: '刷新比较' })).toBeEnabled()
  await noSkeleton()
})

test('权限重查从原生顶层关闭项目弹窗，重试后恢复同项目未保存草稿', async ({ page, context }, info) => {
  await login(context.request)
  await page.goto(workflow)
  const quote = page.getByRole('complementary', { name: '单题详情' }).getByRole('button', { name: /隔离财务摘要/ })
  await quote.click()
  await expect(page.getByRole('dialog', { name: '原文摘录' })).toBeVisible()

  async function interruptedAccess(assertion: () => Promise<void>) {
    let respond!: () => void
    let dispatched!: () => void
    const gate = new Promise<void>(resolveGate => { respond = resolveGate })
    const sent = new Promise<void>(resolveSent => { dispatched = resolveSent })
    await page.route('**/api/v1/projects', async route => {
      dispatched()
      await gate
      await route.fulfill({ status: 503, json: {} })
    }, { times: 1 })
    try {
      await page.waitForTimeout(1050)
      await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      await sent
      await expect(page.locator('dialog:modal')).toHaveCount(0)
      await assertion()
    } finally { respond() }
    await expect(page.getByText('暂时无法读取项目记录。')).toBeVisible()
    await expect(page.locator('dialog:modal')).toHaveCount(0)
    await page.getByRole('button', { name: '重试读取' }).click()
  }

  await interruptedAccess(async () => {
    await expect(page.getByRole('dialog', { name: '原文摘录' })).toHaveCount(0)
    await expect(page.locator('#content')).toBeFocused()
  })
  await expect(quote).toBeVisible()
  await expect(page.locator('dialog:modal')).toHaveCount(0)
  await quote.click()
  await expect(page.getByRole('dialog', { name: '原文摘录' })).toBeVisible()
  await page.keyboard.press('Escape')

  await page.goto('/portal/catalog?project=' + project)
  await page.locator('.registry-detail li a').first().click()
  await page.getByRole('button', { name: '建立本地试跑草稿' }).click()
  const draft = page.getByRole('dialog', { name: '新建任务草稿' })
  await draft.getByLabel('任务名称').fill('隔离草稿标题')
  await draft.getByLabel('任务输入').fill('隔离草稿输入')
  const version = await draft.getByLabel('使用的版本').inputValue()
  await interruptedAccess(async () => {
    await expect(draft.getByRole('button', { name: '保存草稿' })).toHaveCount(0)
    await expect(page.getByText('正在核对项目权限，草稿输入已保留。')).toBeVisible()
    await page.screenshot({ path: info.outputPath('draft-suspended.png') })
  })
  await expect(draft.getByLabel('任务名称')).toHaveValue('隔离草稿标题')
  await expect(draft.getByLabel('使用的版本')).toHaveValue(version)
  await expect(draft.getByLabel('任务输入')).toHaveValue('隔离草稿输入')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '建立本地试跑草稿' }).click()
  await expect(draft.getByLabel('任务输入')).toHaveValue('')
})

test('十条真实运行记录仅前八行错峰，减少动效立即生效', async ({ page }, info) => {
  const errors = consoleErrors(page)
  await login(page.request)
  const input = '本地运行的输入校验'
  const id = await submitRun(page.request, input)
  const worker = await promisify(execFile)(process.env.KEI_WORKSPACE_BACKEND_PY ?? resolve('../backend/.venv/Scripts/python.exe'),
    ['-X', 'utf8', '-B', '-m', 'kei_hub.modules.run_worker'], { timeout: 15000, windowsHide: true })
  expect(worker.stdout.trim()).toBe(id)
  for (let index = 1; index < 10; index++) {
    const other = await submitRun(page.request, '错峰记录 ' + index)
    await expect(await page.request.post(runs + '/' + other + '/cancel')).toBeOK()
  }
  await page.goto('/portal/finance/drafts?runProject=' + project + '&run=' + id)
  const local = page.getByRole('region', { name: '本地运行' })
  await expect(local).toContainText(createHash('sha256').update(input).digest('hex'))
  await local.getByText('技术记录', { exact: true }).click()
  for (const label of ['输入校验值', '代码提交', '构建校验值']) {
    await expect(local.getByRole('button', { name: '复制' + label })).toBeVisible()
  }
  await local.getByRole('link', { name: '查看运行记录' }).click()
  const rows = page.getByRole('region', { name: '运行历史列表' }).locator('tbody tr')
  await expect(rows.nth(9)).toBeVisible()
  await expectRowMotion(rows)
  const detail = page.getByRole('complementary', { name: '运行详情' })
  await detail.getByText('技术记录', { exact: true }).click()
  for (const label of ['输入校验值', '代码提交', '构建校验值']) {
    await expect(detail.getByRole('button', { name: '复制' + label })).toBeVisible()
  }
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expectRowMotion(rows, true)
  const icon = detail.getByRole('button', { name: '复制输入校验值' }).locator('svg').first()
  expect(await icon.evaluate(node => getComputedStyle(node).transitionDuration)).toBe('0s')
  await page.screenshot({ path: info.outputPath('history-reduced-1440.png') })
  expect(errors).toEqual([])
})

test('跨标签退出立即移除私有数据，迟到响应与再次登录无法恢复旧缓存', async ({ page, context }, info) => {
  const errors = consoleErrors(page)
  await login(context.request)
  const privateInput = '账号专属运行 ' + randomUUID()
  const id = await submitRun(context.request, privateInput)
  await expect(await context.request.post(runs + '/' + id + '/cancel')).toBeOK()
  await page.goto('/portal/finance/runs/' + id + '?runProject=' + project)
  await expect(page.getByText(privateInput, { exact: true })).toBeVisible()
  const peer = await context.newPage()
  await peer.goto('/portal/catalog')
  await expect(switcher(peer)).toBeVisible()
  const registry = page.getByRole('region', { name: '已登记项目' })
  const signout = peer.getByRole('button', { name: '退出登录' })
  let release!: () => void
  let captured!: () => void
  const gate = new Promise<void>(resolveGate => { release = resolveGate })
  const received = new Promise<void>(ready => { captured = ready })
  await page.route('**/api/v1/projects/trade-agent', async route => {
    const old = await route.fetch()
    captured()
    await gate
    await route.fulfill({ response: old })
  }, { times: 1 })
  await page.getByRole('link', { name: '资产目录', exact: true }).click()
  await switcher(page).selectOption('trade-agent')
  await received
  await page.route('**/api/v1/auth/me', async route => { await gate; await route.continue() }, { times: 1 })
  let allowLogout!: () => void
  const pendingLogout = new Promise<void>(ready => { allowLogout = ready })
  await peer.route('**/api/v1/auth/logout', async route => { await pendingLogout; await route.continue() }, { times: 1 })
  try {
    try {
      await signout.click()
      await expect(peer.getByText('正在退出登录…')).toBeVisible()
      await expect(switcher(peer)).toHaveCount(0)
      await expect(peer.getByRole('link', { name: /TradeAgent/ })).toHaveCount(0)
    } finally { allowLogout() }
    await expect(page.getByText('正在确认登录状态…')).toBeVisible()
    await expect(switcher(page)).toHaveCount(0)
    await expect(registry.getByRole('link', { name: /TradeAgent/ })).toHaveCount(0)
  } finally { release() }
  await expect(registry.getByRole('link', { name: '前往登录工作台' })).toBeVisible()
  const noPrivate = await watchText(page, ['TradeAgent', '专业研究 Agent', privateInput])
  const guestReads: string[] = []
  const recordReads = (request: { url(): string }) => {
    if (request.url().includes('/api/v1/projects')) guestReads.push(request.url())
  }
  page.on('request', recordReads)
  await page.goBack()
  await expect(page.getByRole('link', { name: '前往登录工作台' })).toBeVisible()
  await page.getByRole('link', { name: '资产目录', exact: true }).click()
  await expect(registry.getByRole('link', { name: '前往登录工作台' })).toBeVisible()
  page.off('request', recordReads)
  expect(guestReads).toEqual([])

  await registerNewAccount(peer)
  await expect(registry.getByText('当前身份没有可查看的项目。')).toBeVisible()
  await expect(switcher(page)).toHaveCount(0)
  await noPrivate()
  await page.screenshot({ path: info.outputPath('new-account-1440.png') })

  await signout.click()
  await expect(registry.getByRole('link', { name: '前往登录工作台' })).toBeVisible()
  let allowList!: () => void
  const pending = new Promise<void>(ready => { allowList = ready })
  await page.route('**/api/v1/projects', async route => { await pending; await route.continue() }, { times: 1 })
  try {
    await peer.getByRole('link', { name: '前往登录工作台' }).click()
    await peer.getByLabel('工作邮箱或本地账号', { exact: true }).fill(process.env.KEI_HUB_OPERATOR!)
    await peer.getByLabel('密码', { exact: true }).fill(process.env.KEI_HUB_OPERATOR_PASSWORD!)
    await peer.getByRole('button', { name: '登录', exact: true }).click()
    await expect(registry.getByText('正在读取项目…')).toBeVisible()
    await expect(switcher(page)).toHaveCount(0)
    await expect(registry.getByRole('link', { name: /TradeAgent/ })).toHaveCount(0)
  } finally { allowList() }
  await expect(registry.getByRole('link', { name: /TradeAgent/ })).toBeVisible()
  expect(errors).toEqual([])
})

test('注销已生效但响应丢失时，两张对比标签在会话重查期间清除私有内容和标题', async ({ page, request }) => {
  const peer = await openComparisonTabs(page)
  const tabs = [page, peer]
  const originalCookie = (await page.context().cookies()).find(item => item.name === 'kei_session')?.value
  expect(originalCookie).toBeDefined()
  await page.route('**/api/v1/auth/logout', async route => {
    // A separate HTTP client receives the 204 and its Set-Cookie; the browser receives neither.
    const response = await request.post(route.request().url(), { headers: await route.request().allHeaders() })
    await route.abort('connectionreset')
    expect(response.status()).toBe(204)
  }, { times: 1 })
  await expectSessionRecheck(tabs, false, () => exitWorkspace(page))
  expect((await page.context().cookies()).some(item => item.name === 'kei_session' && item.value === originalCookie)).toBe(true)
  for (const tab of tabs) {
    await expect(tab.getByRole('link', { name: '前往登录工作台' })).toBeVisible()
    await expectComparisonCleared(tab)
    await expect(tab.getByRole('alert')).toHaveCount(0)
  }
})

test('注销请求未送达时，两张对比标签先重查会话，发起标签恢复账号并显示退出失败', async ({ page }) => {
  const peer = await openComparisonTabs(page)
  await page.route('**/api/v1/auth/logout', route => route.abort('connectionfailed'), { times: 1 })
  await expectSessionRecheck([page, peer], true, () => exitWorkspace(page))
  await expect(page.getByRole('alert')).toHaveText('退出失败，请检查连接后重试。')
  for (const tab of [page, peer]) {
    await expect(tab.getByRole('heading', { name: suiteTitle })).toBeVisible()
    await expect(workspacePicker(tab)).toHaveAccessibleName('切换项目 · ' + project)
    await expect(tab).toHaveTitle(suiteTitle + ' · ' + comparisonTitle)
  }
  await expect(peer.getByRole('alert')).toHaveCount(0)
  await exitWorkspace(page)
  await expect(page.getByRole('link', { name: '前往登录工作台' })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('同标签退出、跨标签退出和注册无项目账号时，对比标签立即恢复通用标题', async ({ page }) => {
  const peer = await openComparisonTabs(page)
  const tabs = [page, peer]
  let sendLogout!: () => void
  const gate = new Promise<void>(ready => { sendLogout = ready })
  await page.route('**/api/v1/auth/logout', async route => { await gate; await route.continue() }, { times: 1 })
  await expectSessionRecheck(tabs, false, async () => {
    try {
      await exitWorkspace(page)
      await expect(page.getByText('正在退出登录…')).toBeVisible()
      await expectComparisonCleared(page)
    } finally { sendLogout() }
  })
  for (const tab of tabs) {
    await expect(tab.getByRole('link', { name: '前往登录工作台' })).toBeVisible()
    await expectComparisonCleared(tab)
  }

  const noPrivate = await watchText(peer, [suiteTitle, privateQuestion, 'TradeAgent'])
  await page.getByRole('link', { name: '资产目录', exact: true }).click()
  await expectSessionRecheck([peer], true, () => registerNewAccount(page))
  await expect(page.getByText('当前身份没有可查看的项目。')).toBeVisible()
  await expect(peer.getByText('这条对比记录不存在或你没有访问权限。')).toBeVisible()
  await expectComparisonCleared(peer)
  await noPrivate()
})

test('草稿提交回执先于授权重查时，恢复后进入同一真实运行', async ({ page, context }, info) => {
  await login(context.request)
  await page.goto('/portal/catalog?project=' + project)
  await page.locator('.registry-detail li a').first().click()
  await page.getByRole('button', { name: '建立本地试跑草稿' }).click()
  const draft = page.getByRole('dialog', { name: '新建任务草稿' })
  await draft.getByLabel('任务名称').fill('同页回执用例')
  await draft.getByLabel('任务输入').fill('隔离运行回执测试')
  await draft.getByRole('button', { name: '保存草稿' }).click()
  const saved = page.getByRole('button', { name: /同页回执用例/ })
  await saved.click()
  let respond!: () => void
  let persisted!: () => void
  let runId = ''
  const responseGate = new Promise<void>(resolve => { respond = resolve })
  const durable = new Promise<void>(resolve => { persisted = resolve })
  await page.route('**' + runs, async route => {
    const response = await route.fetch()
    expect(response.status()).toBe(202)
    runId = (await response.json()).id
    persisted()
    await responseGate
    await route.fulfill({ response, status: 201 })
  }, { times: 1 })
  await page.getByRole('button', { name: '提交本地运行' }).click()
  await durable
  let finish!: () => void
  let requested!: () => void
  const rosterGate = new Promise<void>(resolve => { finish = resolve })
  const checking = new Promise<void>(resolve => { requested = resolve })
  await page.route('**/api/v1/projects', async route => {
    const response = await route.fetch()
    requested()
    await rosterGate
    await route.fulfill({ response }).catch(() => {})
  }, { times: 1 })
  try {
    await page.waitForTimeout(1050)
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await checking
    await expect(page.locator('dialog:modal')).toHaveCount(0)
    const accepted = page.waitForResponse(response => response.status() === 201 && response.url().endsWith('/runs'))
    respond()
    await accepted
    await expect(page).toHaveURL(/\/portal\/finance\/drafts$/)
  } finally { respond(); finish() }
  await expect(page).toHaveURL('/portal/finance/drafts?runProject=' + project + '&run=' + runId)
  await expect(page.getByRole('region', { name: '本地运行' })).toBeVisible()
  await expect(saved).toHaveCount(0)
  const history = await (await context.request.get(runs)).json()
  expect(history.filter((run: { id: string }) => run.id === runId)).toHaveLength(1)
  await page.screenshot({ path: info.outputPath('run-receipt-after-recheck.png') })
  await expect(await context.request.post(runs + '/' + runId + '/cancel')).toBeOK()
})

test('关窗动画被复查打断时保持关闭，主动重开可幂等重试', async ({ page, context }) => {
  await login(context.request)
  const previousHistory = await context.request.get(runs)
  await expect(previousHistory).toBeOK()
  const previousIds = new Set((await previousHistory.json()).map((run: { id: string }) => run.id))

  await page.goto('/portal/catalog?project=' + project)
  await page.locator('.registry-detail li a').first().click()
  await page.getByRole('button', { name: '建立本地试跑草稿' }).click()
  await page.getByLabel('任务名称').fill('关闭后主动重试')
  await page.getByLabel('任务输入').fill('隔离关窗与授权测试')
  await page.getByRole('button', { name: '保存草稿' }).click()
  const saved = page.getByRole('button', { name: /关闭后主动重试/ })
  await saved.click()
  let release!: () => void
  let copied!: () => void
  const gate = new Promise<void>(done => { release = done })
  const captured = new Promise<void>(done => { copied = done })
  const requests: unknown[] = []
  const browserStatuses: number[] = []
  let id = ''
  page.on('response', response => {
    if (response.url().endsWith(runs) && response.request().method() === 'POST') {
      browserStatuses.push(response.status())
    }
  })
  // Keep interception active while the one-shot roster route finishes.
  await page.route('**' + runs, async route => {
    if (route.request().method() !== 'POST') return route.continue()
    requests.push(route.request().postDataJSON())
    if (requests.length > 1) return route.continue()
    const response = await route.fetch()
    expect(response.status()).toBe(202)
    id = (await response.json()).id
    copied()
    await gate
    await route.fulfill({ status: 503, json: {} })
  })
  await page.getByRole('button', { name: '提交本地运行', exact: true }).click()
  await captured
  let allow!: () => void
  let started!: () => void
  const waiting = new Promise<void>(done => { allow = done })
  const pending = new Promise<void>(done => { started = done })
  await page.route('**/api/v1/projects', async route => {
    started()
    await waiting
    const response = await route.fetch()
    expect(response.status()).toBe(200)
    await route.fulfill({ response })
  }, { times: 1 })
  try {
    // Advance past the focus debounce without advancing the dialog animation.
    await page.clock.setFixedTime(new Date(Date.now() + 1001))
    const leaving = await page.evaluate(() => {
      const dialog = document.querySelector<HTMLDialogElement>('dialog:modal')!
      dialog.querySelector<HTMLButtonElement>('button[aria-label="关闭弹窗"]')!.click()
      window.dispatchEvent(new Event('focus'))
      return dialog.isConnected && dialog.dataset.leaving === 'true'
    })
    expect(leaving).toBe(true)
    await pending
    await expect(page.locator('dialog:modal')).toHaveCount(0)
    await expect(saved).toBeHidden()
    allow()
    await expect(saved).toBeVisible()
    await expect(page.locator('dialog:modal')).toHaveCount(0)
    expect(browserStatuses).toEqual([])

    const failedReceipt = page.waitForResponse(response =>
      response.url().endsWith(runs) && response.request().method() === 'POST')
    release()
    expect((await failedReceipt).status()).toBe(503)
    await expect(saved).toBeVisible()
    await expect(page.locator('dialog:modal')).toHaveCount(0)
  } finally { allow(); release() }

  await saved.click()
  const retry = page.getByRole('button', { name: '重试提交' })
  await expect(retry).toBeEnabled()
  await retry.click()
  await expect(page).toHaveURL('/portal/finance/drafts?runProject=' + project + '&run=' + id)
  expect(browserStatuses).toEqual([503, 202])
  expect(requests).toHaveLength(2)
  expect(requests[1]).toEqual(requests[0])
  const currentHistory = await context.request.get(runs)
  await expect(currentHistory).toBeOK()
  const newRuns = (await currentHistory.json()).filter((run: { id: string }) => !previousIds.has(run.id))
  expect(newRuns.map((run: { id: string }) => run.id)).toEqual([id])
  await expect(await context.request.post(runs + '/' + id + '/cancel')).toBeOK()
})
