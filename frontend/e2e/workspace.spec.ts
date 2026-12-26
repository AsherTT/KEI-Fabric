import { execFile } from 'node:child_process'
import { resolve } from 'node:path'
import { promisify } from 'node:util'
import { expect, test, type BrowserContext, type CDPSession, type Page, type TestInfo } from '@playwright/test'

const a = 'fin-a'
const shared = 'fin-shared'
const aCase = '甲项目营业收入'
const bCase = '共享项目年度开支'
const staleCase = '过期工作区响应'
const overview = (project: string) => '/portal/projects/' + project + '/overview'
const projects = '**/api/v1/projects'
const operator = process.env.KEI_HUB_OPERATOR
const password = process.env.KEI_HUB_OPERATOR_PASSWORD
const secret = process.env.KEI_WORKSPACE_SECRET
const searchBox = (page: Page) => page.getByRole('combobox', { name: /搜索工作空间|Search workspace/ })
const picker = (page: Page) => page.getByRole('button', { name: /切换项目|Switch project/ })
const pending = () => {
  let release!: () => void
  const promise = new Promise<void>(done => { release = done })
  return { promise, release }
}
type Frame = {
  path: string; title: string; a: boolean; b: boolean; stale: boolean; project: boolean; focus: string
  dialogs: number; ghost: number; persisted?: boolean
}

async function session(context: BrowserContext, email = operator, pass = password) {
  expect(email && pass).toBeTruthy()
  expect((await context.request.post('/api/v1/auth/login', { data: { email, password: pass } })).ok()).toBe(true)
  return (await (await context.request.get('/api/v1/auth/me')).json()).user.id as string
}

async function signIn(page: Page, email = operator, pass = password) {
  await page.getByLabel(/工作邮箱或本地账号|Work email or local username/).fill(email!)
  await page.getByLabel(/^(密码|Password)$/).fill(pass!)
  await page.getByRole('button', { name: /^(登录|Sign in)$/ }).click()
}

async function signOut(page: Page) {
  await page.getByRole('button', { name: /账号菜单|Account menu/ }).click()
  await page.getByRole('menuitem', { name: /退出登录|Sign out/ }).click()
}

async function switchTo(page: Page, id: string) {
  await picker(page).click()
  await page.getByRole('menuitem').filter({ has: page.getByText(id, { exact: true }) }).click()
  await expect(page).toHaveURL(new RegExp(overview(id) + '(?:\\?|$)'))
}

async function fixture(project: string, mode: string) {
  const python = process.env.KEI_WORKSPACE_BACKEND_PY
  const out = process.env.KEI_WORKSPACE_EVIDENCE
  if (!python || !out) throw new Error('Missing isolated workspace fixture')
  await promisify(execFile)(python, ['-X', 'utf8', '-B', resolve(out, '../seed-workspace.py'), project, mode], {
    windowsHide: true, timeout: 10_000,
  })
}

async function observe(page: Page) {
  const requests: { path: string; method: string; status?: number }[] = []
  page.on('request', request => requests.push({
    path: new URL(request.url()).pathname + new URL(request.url()).search, method: request.method(),
  }))
  page.on('response', response => requests.push({
    path: new URL(response.url()).pathname, method: response.request().method(), status: response.status(),
  }))
  await page.addInitScript(({ aCase, bCase, staleCase }) => {
    const frames: Frame[] = []
    const state = window as unknown as { workspaceFrames: Frame[] }
    state.workspaceFrames = frames
    const sample = (persisted?: boolean) => {
      const text = document.body?.innerText ?? ''
      const focus = document.activeElement instanceof HTMLElement ? document.activeElement.id ||
        document.activeElement.getAttribute('aria-label') || document.activeElement.tagName : ''
      const frame = {
        path: location.pathname + location.search + location.hash, title: document.title,
        a: text.includes(aCase), b: text.includes(bCase), stale: text.includes(staleCase),
        project: text.includes('同名项目'),
        focus, dialogs: document.querySelectorAll('dialog[open], [role="dialog"]').length,
        ghost: document.querySelectorAll('.turn-stage[data-travel]').length, persisted,
      }
      if (JSON.stringify(frame) !== JSON.stringify(frames.at(-1))) frames.push(frame)
      if (frames.length > 700) frames.shift()
    }
    window.addEventListener('pageshow', event => sample(event.persisted))
    const track = () => { sample(); requestAnimationFrame(track) }
    requestAnimationFrame(track)
  }, { aCase, bCase, staleCase })
  return requests
}

async function frames(page: Page) {
  return page.evaluate(() => (window as unknown as { workspaceFrames: Frame[] }).workspaceFrames)
}

async function evidence(info: TestInfo, page: Page, name: string, requests: Awaited<ReturnType<typeof observe>>) {
  await info.attach(name + '-requests-and-frames', {
    body: JSON.stringify({ requests, frames: await frames(page) }, null, 2), contentType: 'application/json',
  })
  await page.evaluate(() => document.fonts.ready)
  await info.attach(name, { body: await page.screenshot(), contentType: 'image/png' })
}

test.beforeEach(async ({ context, baseURL }) => {
  const isolatedOrigins = ['http://127.0.0.1:18263', 'http://127.0.0.1:56414', 'http://127.0.0.1:56424']
  if (!baseURL || !isolatedOrigins.includes(baseURL)) {
    throw new Error('Requires an isolated B07 workspace instance')
  }
  await context.route('**/*', route =>
    new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort())
})

test.afterEach(async () => {
  await fixture(a, 'reset')
})

test('E02 E04 default single project, delayed empty result and failed project read', async ({ page, context }, info) => {
  const requests = await observe(page)
  const user = await session(context, process.env.KEI_B01_SINGLE_ACCOUNT, process.env.KEI_B01_SINGLE_SECRET)
  await page.addInitScript(user => {
    if (!sessionStorage.getItem('primed')) {
      localStorage.setItem('kei:last-project:' + user, 'fin-a')
      sessionStorage.setItem('primed', '1')
    }
  }, user)
  await page.goto('/portal/overview?lang=en')
  await expect(page).toHaveURL(overview('b01-single') + '?lang=en')
  await expect(page.getByRole('heading', { name: '单项目隔离验证' })).toBeVisible()
  expect(requests.some(row => row.path.startsWith('/api/v1/projects/fin-a'))).toBe(false)
  await page.reload()
  await expect(page.locator('.workspace-overview h1')).toBeVisible()
  await page.goto('/login?next=%2Fportal')
  await expect(page).toHaveURL(overview('b01-single'))
  await signOut(page)
  await session(context, 'workspace-empty@example.test', secret)
  const delay = pending()
  await page.route(projects, async route => { await delay.promise; await route.continue() }, { times: 1 })
  await page.goto('/portal?lang=zh')
  try {
    await expect(page.getByText('正在读取项目…')).toBeVisible()
    await expect(page.getByRole('link', { name: /样例/ })).toHaveCount(0)
  } finally { delay.release() }
  await expect(page.getByRole('link', { name: '打开免配置只读样例' })).toBeVisible()
  await expect(page.getByText(/联系项目维护人/)).toBeVisible()
  await evidence(info, page, 'E04-empty', requests)
  await session(context, process.env.KEI_B01_SINGLE_ACCOUNT, process.env.KEI_B01_SINGLE_SECRET)
  await page.route(projects, route => route.fulfill({ status: 503, json: {} }), { times: 1 })
  await page.goto('/portal')
  await expect(page.getByRole('alert')).toHaveText('暂时无法确认可访问的项目。')
  await expect(page.getByRole('link', { name: /样例/ })).toHaveCount(0)
  await evidence(info, page, 'E04-failure', requests)
  await page.getByRole('button', { name: '重试读取' }).click()
  await expect(page).toHaveURL(overview('b01-single'))
  await evidence(info, page, 'E02-E04-recovered', requests)
})

test('E03 chooser waits for all pages and keeps accounts and same names distinct', async ({ page, context }, info) => {
  const requests = await observe(page)
  const user = await session(context)
  await page.addInitScript(user => {
    if (!sessionStorage.getItem('primed')) {
      localStorage.setItem('kei:last-project:someone-else', 'fin-a')
      localStorage.setItem('kei:last-project:' + user, 'withdrawn')
      sessionStorage.setItem('primed', '1')
    }
  }, user)
  const second = pending()
  const dispatched = pending()
  await page.route(projects, async route => {
    const original = await route.fetch()
    const rows = await original.json()
    await route.fulfill({ response: original, json: rows.slice(0, 1) })
  }, { times: 1 })
  await page.route('**/api/v1/projects?limit=100&offset=1', async route => {
    dispatched.release()
    await second.promise
    await route.continue()
  }, { times: 1 })
  await page.goto('/portal?lang=en')
  try {
    await dispatched.promise
    await expect(page.getByText('Loading projects…')).toBeVisible()
    await expect(page.getByRole('link', { name: /同名项目/ })).toHaveCount(0)
  } finally { second.release() }
  await expect(page.getByRole('heading', { name: 'Select a project' })).toBeVisible()
  const choices = page.getByRole('link', { name: /同名项目/ })
  await expect(choices).toHaveCount(2)
  await choices.filter({ hasText: shared }).click()
  await expect(page).toHaveURL(overview(shared) + '?lang=en')
  await expect(page.locator('.workspace-overview h1')).toHaveText('同名项目')
  await page.goBack({ waitUntil: 'commit' })
  await expect(page.getByRole('heading', { name: 'Select a project' })).toBeVisible()
  await page.goto('/portal')
  await expect(page).toHaveURL(overview(shared))
  await evidence(info, page, 'E03-remembered', requests)
})

test('E05 E06 explicit routes, rejected next and real unknown route', async ({ page, context }, info) => {
  test.setTimeout(60_000)
  const requests = await observe(page)
  const explicit = '/portal/projects/' + shared + '/evaluations/new?mode=trial&lang=en#content'
  await page.goto(explicit)
  await page.getByRole('link', { name: 'Sign in to workspace' }).click()
  expect(new URL(page.url()).searchParams.get('next')).toBe(explicit)
  await signIn(page)
  await expect(page).toHaveURL(explicit)
  await expect(page.getByRole('heading', { name: 'New evaluation' })).toBeVisible()
  await page.reload()
  await expect(page).toHaveURL(explicit)
  const old = '/portal/catalog?project=trade-agent&agent=researcher&version=v1'
  await page.goto(old)
  await expect(page.getByRole('heading', { name: 'TradeAgent · Agent 版本' })).toBeVisible()
  await expect(page).toHaveURL(old)
  await page.goto('/portal/finance/runs?runProject=' + shared)
  await expect(page.locator('#content')).toContainText(/运行历史|Run history/)
  await page.goBack({ waitUntil: 'commit' })
  await expect(page).toHaveURL(old)
  await page.goForward({ waitUntil: 'commit' })
  await expect(page).toHaveURL('/portal/finance/runs?runProject=' + shared)
  for (const path of ['/portal/support/quality', '/portal/release/quality']) {
    await page.goto(path)
    await expect(page.locator('.asset-type')).toContainText('本地示例')
  }
  await page.goto(overview(shared) + '?lang=en')
  await expect(page.locator('.workspace-overview h1')).toBeVisible()
  for (const target of ['https://example.invalid/', '/register', '/outside-workspace']) {
    await page.goto('/login?' + new URLSearchParams({ next: target }))
    await expect(page).toHaveURL(overview(shared) + '?lang=en')
  }
  await page.goto('/login?next=' + encodeURIComponent('/?lang=en#library'))
  await expect(page).toHaveURL('/?lang=en#library')
  await page.goto('/login?lang=en&next=' + encodeURIComponent('/portal/unknown-route'))
  await expect(page.getByRole('heading', { name: /页面不存在|Page not found/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /返回工作区|Back to workspace/ })).toBeVisible()
  await evidence(info, page, 'E06-unknown', requests)
  const native = await context.request.get('/registry-access', {
    headers: { accept: 'text/html', authorization: 'Basic ' + Buffer.from(operator + ':' + password).toString('base64') },
    maxRedirects: 0,
  })
  expect(native.status()).toBe(303)
  expect(native.headers().location).toBe('/portal/catalog')
})

test('E07 failed logout pauses both tabs, recovery, account change and delayed project response', async ({ page, context }, info) => {
  const first = await observe(page)
  await session(context)
  const peer = await context.newPage()
  const second = await observe(peer)
  await Promise.all([page.goto(overview(a)), peer.goto(overview(a))])
  await expect(peer.locator('.workspace-overview h1')).toBeVisible()
  await peer.keyboard.press('Control+k')
  await searchBox(peer).fill('FIN-04')
  await expect(peer.getByRole('option', { name: new RegExp(aCase) })).toBeVisible()
  const fail = pending()
  const sent = pending()
  await page.route('**/api/v1/auth/logout', async route => {
    sent.release()
    await fail.promise
    await route.fulfill({ status: 503, json: {} })
  }, { times: 1 })
  await signOut(page)
  try {
    await sent.promise
    await expect(page.getByText('正在退出登录…')).toBeVisible()
    await expect(peer.getByText('正在确认登录状态…')).toBeVisible()
    await expect(peer.getByRole('dialog')).toHaveCount(0)
  } finally { fail.release() }
  await expect(page.getByRole('alert')).toHaveText('退出失败，请检查连接后重试。')
  await evidence(info, page, 'E07-failed-exit', first)
  await expect(peer.locator('.workspace-overview h1')).toBeVisible()
  const held = pending()
  const captured = pending()
  await peer.route('**/api/v1/projects/fin-a/scenarios/*/versions/1', async route => {
    const response = await route.fetch()
    captured.release()
    await held.promise
    await route.fulfill({ response }).catch(() => {})
  }, { times: 1 })
  await peer.keyboard.press('Control+k')
  await searchBox(peer).fill('FIN-04')
  await captured.promise
  await signOut(page)
  await expect(peer.getByRole('link', { name: '前往登录工作台' })).toBeVisible()
  await page.goto('/login')
  await signIn(page, 'workspace-reader@example.test', secret)
  await expect(page).toHaveURL(overview(shared))
  await expect(peer.getByText('项目不存在或无权访问。')).toBeVisible()
  const count = (await frames(peer)).length
  held.release()
  await expect(peer.getByRole('dialog')).toHaveCount(0)
  expect((await frames(peer)).slice(count).some(frame => frame.a || frame.ghost)).toBe(false)
  await evidence(info, peer, 'E07-peer-new-account', second)
  await peer.close()
})

test('E08 membership loss closes search, old results cannot reopen it, child 404 keeps project', async ({ page, context }, info) => {
  const requests = await observe(page)
  const user = await session(context)
  await page.goto(overview(a))
  await expect(page.locator('.workspace-overview h1')).toBeVisible()
  await page.keyboard.press('Control+k')
  await searchBox(page).fill('FIN-04')
  await expect(page.getByRole('option', { name: new RegExp(aCase) })).toBeVisible()
  const source = await page.getByRole('option', { name: new RegExp(aCase) }).getAttribute('href')
  const old = pending()
  const arrived = pending()
  await page.route(projects, async route => {
    const response = await route.fetch()
    arrived.release()
    await old.promise
    await route.fulfill({ response }).catch(() => {})
  }, { times: 1 })
  await page.waitForTimeout(250)
  await page.evaluate(() => dispatchEvent(new Event('focus')))
  await arrived.promise
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.workspace-overview')).toHaveCount(0)
  await fixture(a, 'revoke')
  try {
    await page.waitForTimeout(250)
    await page.evaluate(() => dispatchEvent(new Event('focus')))
    await expect(page.getByText('项目不存在或无权访问。')).toBeVisible()
    old.release()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.locator('.workspace-overview')).toHaveCount(0)
    expect(await page.evaluate(user => localStorage.getItem('kei:last-project:' + user), user)).toBeNull()
    await evidence(info, page, 'E08-revoked', requests)
  } finally { old.release(); await fixture(a, 'restore') }
  await page.getByRole('button', { name: '重试读取' }).click()
  await expect(page.locator('.workspace-overview h1')).toBeVisible()
  await page.goto(source!.replace(/\/versions\/1/, '/versions/9999'))
  await expect(page.getByText('记录不存在或无权访问。')).toBeVisible()
  await expect(picker(page)).toBeVisible()
  await expect(page.getByRole('link', { name: '项目总览' })).toBeVisible()
  await evidence(info, page, 'E08-child-missing', requests)
})

test('E09 E11 latest scoped search wins, case link and IME, and real role change', async ({ page, context }, info) => {
  const requests = await observe(page)
  await session(context)
  await page.goto(overview(a) + '?lang=en')
  await expect(page.locator('.workspace-overview h1')).toBeVisible()
  const held = pending()
  const sent = pending()
  await page.route('**/api/v1/projects/fin-a/scenarios/*/versions/1', async route => {
    const response = await route.fetch()
    const outdated = await response.json()
    outdated.snapshot.cases.find((item: { id: string }) => item.id === 'fin-04').input_text = staleCase
    sent.release()
    await held.promise
    await route.fulfill({ response, json: outdated }).catch(() => {})
  }, { times: 1 })
  await page.keyboard.press('Control+k')
  await searchBox(page).fill('FIN-04')
  try {
    await sent.promise
    await page.keyboard.press('Escape')
    await switchTo(page, shared)
    await expect(page.locator('.workspace-overview h1')).toBeVisible()
    await page.keyboard.press('Control+k')
    await searchBox(page).fill('评测工作')
    await expect(page.getByRole('option', { name: /Runs/ })).toBeVisible()
    await expect(page.getByRole('option', { name: /Report/ })).toHaveCount(0)
    await searchBox(page).fill('FIN-04')
    await expect(page.getByRole('option', { name: new RegExp(bCase) })).toBeVisible()
    await expect(page.getByRole('option', { name: new RegExp(aCase) })).toHaveCount(0)
    await evidence(info, page, 'E11-shared-search', requests)
    await page.keyboard.press('Escape')
    await switchTo(page, a)
    await expect(page.locator('.workspace-overview h1')).toBeVisible()
    await page.keyboard.press('Control+k')
    await searchBox(page).fill('FIN-04')
    await expect(page.getByRole('option', { name: new RegExp(aCase) })).toBeVisible()
    held.release()
    await expect(page.getByRole('option', { name: new RegExp(bCase) })).toHaveCount(0)
    await expect(page.getByRole('option', { name: new RegExp(staleCase) })).toHaveCount(0)
    await searchBox(page).dispatchEvent('compositionstart', { data: '甲' })
    await searchBox(page).press('Enter')
    await expect(page.getByRole('dialog')).toBeVisible()
    await searchBox(page).dispatchEvent('compositionend', { data: '甲' })
    await searchBox(page).press('ArrowDown')
    await searchBox(page).press('Enter')
    await expect(page).toHaveURL(/\/cases\?case=fin-04&lang=en$/)
    await expect(page.getByRole('heading', { name: aCase, exact: true })).toBeFocused()
    expect((await frames(page)).some(frame => frame.stale)).toBe(false)
  } finally { held.release() }
  await page.getByRole('link', { name: 'New evaluation with this version' }).click()
  await expect(page.getByRole('heading', { name: 'New evaluation' })).toBeVisible()
  await fixture(a, 'readonly')
  try {
    const role = page.waitForResponse(response => response.url().includes('/fin-a/agents/runner/versions/v1/connection') &&
      response.status() === 200)
    await page.waitForTimeout(250)
    await page.evaluate(() => dispatchEvent(new Event('focus')))
    expect((await (await role).json()).access.can_write).toBe(false)
    await expect(page.locator('#content')).toContainText(/Read-only|read-only/)
    expect(requests.some(row => ['POST', 'PUT'].includes(row.method) &&
      row.path.startsWith('/api/v1/projects/fin-a/') && !row.path.endsWith('/preview'))).toBe(false)
    await evidence(info, page, 'E09-read-only', requests)
  } finally { await fixture(a, 'member') }
})

test('E10 back, forward and reload preserve an authorized case target and recheck a revoked one', async ({ page, context }, info) => {
  test.setTimeout(60_000)
  const requests = await observe(page)
  await session(context)
  await page.goto(overview(a))
  await expect(page.locator('.workspace-overview h1')).toBeVisible()
  await page.keyboard.press('Control+k')
  await searchBox(page).fill('FIN-04')
  await page.getByRole('option', { name: new RegExp(aCase) }).click()
  const caseLink = page.url()
  await expect(page.getByRole('heading', { name: aCase, exact: true })).toBeFocused()
  await switchTo(page, shared)
  await expect(page).toHaveURL(new RegExp(overview(shared) + '(?:[?]|$)'))
  await expect(page.locator('.workspace-overview h1')).toHaveText('同名项目')
  await page.goBack({ waitUntil: 'commit' })
  await expect(page).toHaveURL(caseLink)
  await expect(page.getByRole('heading', { name: aCase, exact: true })).toBeFocused()
  await page.reload()
  await expect(page).toHaveURL(caseLink)
  await expect(page.getByRole('heading', { name: aCase, exact: true })).toBeVisible()
  await page.goForward({ waitUntil: 'commit' })
  await expect(page).toHaveURL(new RegExp(overview(shared) + '(?:[?]|$)'))
  await expect(page.locator('.workspace-overview h1')).toHaveText('同名项目')
  await fixture(a, 'revoke')
  try {
    await page.goBack({ waitUntil: 'commit' })
    await expect(page.getByText('项目不存在或无权访问。')).toBeVisible()
    await expect(page.getByRole('heading', { name: aCase, exact: true })).toHaveCount(0)
    await evidence(info, page, 'E10-back-revoked', requests)
  } finally { await fixture(a, 'restore') }
  await page.getByRole('button', { name: '重试读取' }).click()
  await expect(page.getByRole('heading', { name: aCase, exact: true })).toBeVisible()
  await page.goto('/?lang=zh')
  await expect(page.locator('#hero-title')).toBeVisible()
  await fixture(a, 'revoke')
  try {
    await page.goBack({ waitUntil: 'commit' })
    await expect(page.getByText('项目不存在或无权访问。')).toBeVisible()
    const observed = await frames(page)
    const restored = observed.findIndex(frame => frame.persisted === true)
    expect(observed.slice(Math.max(0, restored)).some(frame => frame.a)).toBe(false)
    await evidence(info, page, 'E10-document-return', requests)
  } finally { await fixture(a, 'restore') }
})

test('E11 search reports incomplete reads separately from empty results', async ({ page, context }, info) => {
  const requests = await observe(page)
  await session(context)
  await page.goto(overview(a))
  await expect(page.locator('.workspace-overview h1')).toBeVisible()
  await page.route('**/api/v1/projects/fin-a/scenarios/*/versions/1',
    route => route.fulfill({ status: 503, json: {} }), { times: 1 })
  await page.keyboard.press('Control+k')
  await searchBox(page).fill('FIN-04')
  await expect(page.getByText(/本次搜索覆盖不完整/)).toBeVisible()
  await expect(page.getByText(/已读取范围内没有匹配题目/)).toHaveCount(0)
  await evidence(info, page, 'E11-partial', requests)
  await page.getByRole('dialog').getByRole('button', { name: '重试' }).click()
  await expect(page.getByRole('option', { name: new RegExp(aCase) })).toBeVisible()
  await searchBox(page).fill('无匹配题目-孤立夹具')
  await expect(page.getByText(/已读取范围内没有匹配题目/)).toBeVisible()
})

for (const [width, language] of [[1440, 'zh'], [1440, 'en'], [360, 'zh'], [360, 'en']] as const) {
  test(`E12 ${width} ${language} keyboard, menus, focus and reduced motion`, async ({ page, context }, info) => {
    const requests = await observe(page)
    await page.setViewportSize({ width, height: 900 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await session(context)
    const en = language === 'en'
    await page.goto(overview(a) + '?lang=' + language)
    await expect(page.locator('.workspace-overview')).toBeVisible()
    await evidence(info, page, 'E12-overview', requests)
    await page.keyboard.press('Tab')
    await expect(page.getByRole('link', { name: en ? 'Skip to workspace' : '跳到工作区' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.locator('#content')).toBeFocused()
    const menu = page.getByRole('button', { name: en ? 'Menu' : '菜单', exact: true })
    if (width === 360) {
      await menu.press('Enter')
      await expect(page.getByRole('dialog')).toBeVisible()
      await expect(page.getByRole('dialog').getByRole('navigation').getByRole('link').first())
        .toHaveAttribute('aria-current', 'page')
      await picker(page).press('ArrowDown')
      await expect(page.getByRole('menuitem').filter({ has: page.getByText(a, { exact: true }) })).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(picker(page)).toBeFocused()
      await evidence(info, page, 'E12-menu', requests)
      await page.keyboard.press('Escape')
      await expect(menu).toBeFocused()
    } else {
      const collapse = page.getByRole('button', { name: en ? 'Toggle sidebar' : '切换侧栏' })
      await collapse.press('Enter')
      await expect(collapse).toHaveAttribute('aria-pressed', 'true')
      await evidence(info, page, 'E12-collapsed', requests)
      await collapse.press('Enter')
    }
    const clipped = await page.locator('.workspace-sidebar .workspace-nav-item > span').evaluateAll(items =>
      items.some(item => item.clientWidth > 0 && item.scrollWidth > item.clientWidth))
    expect(clipped).toBe(false)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await page.getByRole('button', { name: en ? 'Search' : '搜索', exact: true }).press('Enter')
    await searchBox(page).fill('FIN-04')
    await expect(page.getByRole('option', { name: new RegExp(aCase) })).toBeVisible()
    await evidence(info, page, 'E12-search', requests)
    expect(await page.evaluate(() => document.getAnimations().some(animation =>
      animation.playState === 'running' && animation instanceof CSSAnimation))).toBe(false)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button', { name: en ? 'Search' : '搜索', exact: true })).toBeFocused()
    await page.getByRole('button', { name: en ? '切换中文' : 'Switch to English' }).press('Enter')
    await expect(page.locator('html')).toHaveAttribute('lang', en ? 'zh-CN' : 'en')
  })
}

// Values from the design typography table and the approved 1000px breakpoint.
const typeViewports = [
  { width: 1920, height: 1080, caption: 14, label: 15, body: 16, heading: 24, page: 40 },
  { width: 1440, height: 900, caption: 13, label: 14, body: 16, heading: 24, page: 32 },
  { width: 1366, height: 768, caption: 13, label: 14, body: 16, heading: 24, page: 32 },
  { width: 1000, height: 800, caption: 12, label: 14, body: 16, heading: 22, page: 28 },
  { width: 360, height: 780, caption: 12, label: 13, body: 14, heading: 18, page: 20 },
  { width: 360, height: 800, caption: 12, label: 13, body: 14, heading: 18, page: 20 },
] as const

async function checkPickerLabel(page: Page, info: TestInfo, label: string, size: number, ellipsis = false) {
  const trigger = picker(page)
  const text = trigger.locator('span')
  await expect(text).toBeVisible()
  await expect(text).toHaveText(label)
  const measured = await trigger.evaluate(async button => {
    await document.fonts.ready
    await Promise.allSettled(document.getAnimations().filter(animation =>
      animation.playState === 'running' && Number.isFinite(animation.effect?.getComputedTiming().endTime),
    ).map(animation => animation.finished))
    const label = button.querySelector('span')!
    const [before, after] = Array.from(button.querySelectorAll('svg'), icon => icon.getBoundingClientRect())
    const area = button.getBoundingClientRect()
    const text = label.getBoundingClientRect()
    const style = getComputedStyle(label)
    return {
      label: label.textContent, name: button.getAttribute('aria-label'),
      width: label.clientWidth, textWidth: label.scrollWidth, buttonWidth: area.width,
      fontSize: Number.parseFloat(style.fontSize), overflow: style.overflowX, textOverflow: style.textOverflow,
      firstIcon: before.width, lastIcon: after.width,
      fits: area.left <= before.left && before.right <= text.left &&
        text.right <= after.left && after.right <= area.right,
    }
  })
  const state = ellipsis ? 'picker-long-name' : 'picker-prompt'
  await info.attach(state + '-measurements', {
    body: JSON.stringify(measured, null, 2), contentType: 'application/json',
  })
  await info.attach(state, { body: await page.screenshot(), contentType: 'image/png' })
  expect.soft(measured.width, state + ' visible text width').toBeGreaterThan(0)
  expect.soft(measured.fontSize, state + ' body tier').toBe(size)
  expect.soft([measured.firstIcon, measured.lastIcon], state + ' two visible icons').toEqual([19, 19])
  expect.soft(measured.fits, state + ' label and icon bounds').toBe(true)
  expect.soft(measured.textWidth > measured.width, state + ' truncation').toBe(ellipsis)
  if (ellipsis) {
    expect.soft([measured.overflow, measured.textOverflow]).toEqual(['hidden', 'ellipsis'])
    expect.soft(measured.name).toContain(label)
  }
}

async function checkTypography(page: Page, cdp: CDPSession, info: TestInfo, state: string, probes: Record<string, number>) {
  const measured = await page.evaluate(async selectors => {
    await document.fonts.ready
    await Promise.allSettled(document.getAnimations().filter(animation =>
      animation.playState === 'running' && Number.isFinite(animation.effect?.getComputedTiming().endTime),
    ).map(animation => animation.finished))
    const sample = (node: HTMLElement) => {
      const style = getComputedStyle(node)
      const range = document.createRange()
      range.selectNodeContents(node)
      return {
        text: node.innerText, size: Number.parseFloat(style.fontSize), family: style.fontFamily,
        weight: style.fontWeight, lineHeight: style.lineHeight,
        lines: new Set(Array.from(range.getClientRects(), rect => Math.round(rect.top))).size,
        width: node.clientWidth, textWidth: node.scrollWidth,
        clipped: node.clientWidth > 0 && node.scrollWidth - node.clientWidth > (style.textOverflow === 'ellipsis' ? 0 : 1),
      }
    }
    const elements = Object.fromEntries(selectors.map(selector => [
      selector, Array.from(document.querySelectorAll<HTMLElement>(selector)).filter(node => node.getClientRects().length).map(sample),
    ]))
    const navigation = Array.from(document.querySelectorAll<HTMLElement>(
      '.workspace-sidebar .workspace-nav-item, .workspace-menu .workspace-nav-item',
    )).filter(node => node.getClientRects().length).map(node => {
      const label = node.querySelector<HTMLElement>('span')!
      const note = node.querySelector<HTMLElement>('small')
      const a = label.getBoundingClientRect()
      const b = note?.getBoundingClientRect()
      return {
        label: sample(label), note: note && sample(note),
        overlaps: Boolean(b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top),
      }
    })
    return {
      width: innerWidth, height: innerHeight, scrollWidth: document.documentElement.scrollWidth,
      focused: document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName,
      elements, navigation,
    }
  }, Object.keys(probes))

  const { root } = await cdp.send('DOM.getDocument')
  const fonts = Object.fromEntries(await Promise.all(Object.keys(probes).map(async selector => {
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector })
    return [selector, nodeId ? (await cdp.send('CSS.getPlatformFontsForNode', { nodeId })).fonts : []]
  })))
  await info.attach(state + '-measurements', {
    body: JSON.stringify({ expected: probes, ...measured, fonts }, null, 2), contentType: 'application/json',
  })
  await info.attach(state, { body: await page.screenshot(), contentType: 'image/png' })
  for (const [selector, size] of Object.entries(probes)) {
    const nodes = measured.elements[selector]
    expect.soft(nodes.length, state + ' ' + selector + ' visible').toBeGreaterThan(0)
    for (const node of nodes) expect.soft(node.size, state + ' ' + selector).toBe(size)
    expect.soft(nodes.some(node => node.clipped), state + ' ' + selector + ' clipped').toBe(false)
  }
  expect.soft(measured.navigation.some(row => row.overlaps || row.label.clipped || row.note?.clipped),
    state + ' navigation labels and notices').toBe(false)
  expect.soft(measured.scrollWidth, state + ' horizontal overflow').toBeLessThanOrEqual(measured.width)
}

for (const sizes of typeViewports) {
  for (const language of ['zh', 'en'] as const) {
    test(`E12 typography ${sizes.width}x${sizes.height} ${language} uses the design scale`, async ({ page, context }, info) => {
      await page.setViewportSize({ width: sizes.width, height: sizes.height })
      const cdp = await context.newCDPSession(page)
      await cdp.send('DOM.enable')
      await cdp.send('CSS.enable')
      const en = language === 'en'
      await session(context)
      await page.goto('/portal?lang=' + language)
      await expect(page.getByRole('heading', { name: en ? 'Select a project' : '选择项目' })).toBeVisible()
      await checkTypography(page, cdp, info, 'chooser', {
        '.workspace-entry h1': sizes.page, '.workspace-entry > p': sizes.body,
        '.workspace-entry .asset-result b': sizes.label, '.workspace-entry .asset-result small': sizes.caption,
        '.workspace-footer .api-connection': sizes.caption,
      })

      if (sizes.width <= 920) {
        const menu = page.getByRole('button', { name: en ? 'Menu' : '菜单', exact: true })
        await menu.press('Enter')
        const dialog = page.getByRole('dialog')
        await checkPickerLabel(page, info, en ? 'Select project' : '选择项目', sizes.body)
        const settings = dialog.getByRole('link', { name: en ? /Project settings/ : /项目设置/ })
        const before = await dialog.evaluate(node => node.scrollTop)
        await settings.scrollIntoViewIfNeeded()
        const settingsScroll = await settings.evaluate(node => {
          const popup = node.closest('[role="dialog"]')!
          const boundary = popup.getBoundingClientRect()
          const row = node.getBoundingClientRect()
          return { top: popup.scrollTop, fits: row.top >= boundary.top && row.bottom <= boundary.bottom }
        })
        expect(settingsScroll.top).toBeGreaterThan(before)
        expect(settingsScroll.fits).toBe(true)
        await info.attach('mobile-settings-measurements', {
          body: JSON.stringify({ before, ...settingsScroll }, null, 2), contentType: 'application/json',
        })
        await info.attach('mobile-settings', { body: await page.screenshot(), contentType: 'image/png' })
        await page.keyboard.press('Escape')
        await expect(menu).toBeFocused()
      } else {
        if (sizes.width <= 1150) {
          await page.getByRole('button', { name: en ? 'Toggle sidebar' : '切换侧栏' }).press('Enter')
        }
        await checkPickerLabel(page, info, en ? 'Select project' : '选择项目', sizes.body)
      }

      await page.goto(overview(a) + '?lang=' + language)
      await expect(page.locator('.workspace-overview h1')).toBeVisible()
      const navigation = sizes.width <= 920 ? '.workspace-menu' : '.workspace-sidebar'
      if (sizes.width <= 920) {
        await page.getByRole('button', { name: en ? 'Menu' : '菜单', exact: true }).press('Enter')
        await expect(page.getByRole('dialog')).toBeVisible()
        await checkTypography(page, cdp, info, 'menu', {
          '.workspace-popup h2': sizes.heading, [navigation + ' .workspace-nav-item small']: sizes.caption,
        })
      } else if (sizes.width <= 1150) {
        await page.getByRole('button', { name: en ? 'Toggle sidebar' : '切换侧栏' }).press('Enter')
      }
      await picker(page).press('ArrowDown')
      await expect(page.getByRole('menuitem').filter({ has: page.getByText(a, { exact: true }) })).toBeVisible()
      await checkTypography(page, cdp, info, 'project-menu', {
        '.workspace-option small': sizes.caption, '.workspace-option strong': sizes.body,
      })
      await page.keyboard.press('Escape')
      await expect(picker(page)).toBeFocused()
      if (sizes.width <= 920) await page.keyboard.press('Escape')
      const heroSize = sizes.width <= 600 ? 26 : sizes.width <= 1000 ? 32
        : sizes.height <= 850 ? sizes.page : Math.min(52, Math.max(36, sizes.width * 0.031))
      await checkTypography(page, cdp, info, 'overview', {
        '.workspace-overview h1': heroSize, '.p01-card h2': sizes.heading,
        '.workspace-crumbs b': sizes.caption, '.workspace-locale': sizes.caption,
        ...(sizes.width > 920 ? {
          '.workspace-brand': sizes.heading, '.workspace-sidebar .workspace-nav-item small': sizes.caption,
        } : {}),
      })

      const searchButton = page.getByRole('button', { name: en ? 'Search' : '搜索', exact: true })
      await searchButton.press('Enter')
      await searchBox(page).fill('FIN-04')
      await expect(page.getByRole('option', { name: new RegExp(aCase) })).toBeVisible()
      await checkTypography(page, cdp, info, 'search', {
        '.workspace-popup h2': sizes.heading, '.workspace-search-scope': sizes.caption,
        '.workspace-search-results small': sizes.caption,
      })
      await page.keyboard.press('Escape')
      await expect(searchButton).toBeFocused()

      await session(context, 'workspace-empty@example.test', secret)
      await page.goto('/portal?lang=' + language)
      await expect(page.getByRole('link', { name: en ? 'Open the no-setup read-only sample' : '打开免配置只读样例' })).toBeVisible()
      await checkTypography(page, cdp, info, 'empty', {
        '.workspace-entry h1': sizes.page, '.workspace-entry > p': sizes.body,
        '.workspace-entry > .btn': sizes.caption,
      })
      await cdp.detach()
    })
  }
}

for (const width of [1366, 360]) {
  test(`E12 picker long project name at ${width} retains its accessible name and switch action`, async ({ page, context }, info) => {
    await page.setViewportSize({ width, height: 780 })
    await session(context)
    const long = 'A deliberately long project name for the isolated workspace picker fixture'
    await page.route(projects, async route => {
      const response = await route.fetch()
      const entries = await response.json() as { id: string; name: string }[]
      await route.fulfill({ response, json: entries.map(item => item.id === a ? { ...item, name: long } : item) })
    })
    await page.goto(overview(a) + '?lang=en')
    await expect(page.locator('.workspace-overview h1')).toBeVisible()
    if (width === 360) await page.getByRole('button', { name: 'Menu', exact: true }).press('Enter')
    await checkPickerLabel(page, info, long, width === 360 ? 14 : 16, true)
    await expect(picker(page)).toHaveAccessibleName('Switch project · ' + long)
    await picker(page).press('ArrowDown')
    const option = page.getByRole('menuitem').filter({ has: page.getByText(shared, { exact: true }) })
    await expect(option).toBeVisible()
    await option.click()
    await expect(page).toHaveURL(overview(shared) + '?lang=en')
    await expect(page.locator('.workspace-overview h1')).toHaveText('同名项目')
    if (width === 1366) {
      const collapse = page.getByRole('button', { name: 'Toggle sidebar' })
      await collapse.press('Enter')
      await expect(picker(page)).toBeVisible()
      await expect(picker(page)).toHaveAccessibleName('Switch project · 同名项目')
      await expect(picker(page).locator('span')).toBeHidden()
      await expect(picker(page).locator('svg').first()).toBeVisible()
      await expect(picker(page).locator('svg').last()).toBeHidden()
    }
  })
}
