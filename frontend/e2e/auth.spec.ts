import { randomBytes, randomUUID } from 'node:crypto'
import { expect, test, type Locator, type Page } from '@playwright/test'

test.use({ trace: 'off' })

function withAccounts() {
  test.skip(process.env.KEI_HUB_TEST_REGISTRY !== '1', '需要隔离的账号与项目数据库')
}

async function expectShake(page: Page, button: Locator) {
  const motion = page.waitForFunction(() => document.getAnimations().some(animation =>
    animation.id === 'code-shake' && animation.playState === 'running'))
  await button.click()
  await motion
}

async function signIn(page: Page, user: string, secret: string) {
  await page.getByLabel('工作邮箱或本地账号', { exact: true }).fill(user)
  await page.getByLabel('密码', { exact: true }).fill(secret)
  await page.getByRole('button', { name: '登录', exact: true }).click()
}

async function signOutOfWorkspace(page: Page) {
  await page.getByRole('button', { name: /账号菜单/ }).click()
  await page.getByRole('menuitem', { name: '退出登录' }).click()
}

test('操作者从项目目录登录、刷新、回跳和退出，匿名页面不发私有请求', async ({ page, context }) => {
  withAccounts()
  const operator = process.env.KEI_HUB_OPERATOR!
  const projectRequests: string[] = []
  page.on('request', request => { if (request.url().includes('/api/v1/projects')) projectRequests.push(request.url()) })
  await page.goto('/portal/catalog?project=trade-agent#content')
  await page.getByRole('link', { name: '前往登录工作台' }).click()
  await expect(page).toHaveURL(/\/login\?next=/)
  expect(projectRequests).toEqual([])
  const otherTab = await context.newPage()
  await otherTab.goto('/portal/catalog')
  await expect(otherTab.getByRole('link', { name: '前往登录工作台' })).toBeVisible()
  const search = new URL(page.url()).search
  expect(new URLSearchParams(search).get('next')).toBe('/portal/catalog?project=trade-agent#content')
  await page.getByRole('link', { name: '注册账号', exact: true }).click()
  await expect(page.getByRole('heading', { name: '创建工作台账号' })).toBeVisible()
  expect(new URL(page.url()).search).toBe(search)
  await page.getByRole('link', { name: '返回登录' }).click()
  await expect(page.getByRole('heading', { name: '登录评测工作台' })).toBeVisible()
  await signIn(page, operator, process.env.KEI_HUB_OPERATOR_PASSWORD!)
  await expect(page).toHaveURL(/\/portal\/catalog\?project=trade-agent#content$/)
  await expect(page.getByRole('button', { name: '账号菜单 · ' + operator })).toBeVisible()
  await expect(page.getByRole('link', { name: /专业研究 Agent/ })).toBeVisible()
  await expect(otherTab.getByRole('link', { name: /TradeAgent/ })).toBeVisible()
  const cookie = (await context.cookies()).find(item => item.name === 'kei_session')
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' })
  expect(await page.evaluate(() => document.cookie)).not.toContain('kei_session')
  await page.reload()
  await expect(page.getByRole('button', { name: '账号菜单 · ' + operator })).toBeVisible()
  await page.goto('/portal/finance/quality')
  await expect(page).toHaveURL(/\/portal\/finance\/quality$/)
  await page.goto('/portal/catalog')
  await page.getByRole('button', { name: '退出登录' }).click()
  for (const tab of [page, otherTab]) {
    await expect(tab.getByRole('link', { name: '前往登录工作台' })).toBeVisible()
    await expect(tab.getByRole('link', { name: /TradeAgent/ })).toHaveCount(0)
  }
  expect(await (await context.request.get('/api/v1/auth/me')).json()).toEqual({ authenticated: false, user: null })
  await page.reload()
  await expect(page.getByRole('link', { name: '前往登录工作台' })).toBeVisible()
})

test('注册校验、密码显隐、重复账号、真实退出与重新登录', async ({ page, context }) => {
  withAccounts()
  await page.goto('/register')
  const name = page.getByLabel('姓名', { exact: true })
  const email = page.getByLabel('工作邮箱', { exact: true })
  const password = page.getByLabel('设置密码', { exact: true })
  const address = randomUUID() + '@example.org'
  const secret = 'Aa1!' + randomBytes(12).toString('hex')
  const create = page.getByRole('button', { name: '创建账号', exact: true })
  await expectShake(page, create)
  await expect(name).toBeFocused()
  await name.fill('林致远')
  await email.fill(address)
  await password.fill('Aa1!')
  const meter = page.getByRole('meter', { name: '密码强度' })
  await expect(meter).toHaveAttribute('aria-valuenow', '3')
  await expectShake(page, create)
  await expect(password).toBeFocused()
  await expect(password).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByRole('alert')).toContainText('补全')
  await password.fill(secret)
  await expect(meter.locator('.meter-seg.on')).toHaveCount(4)
  await password.evaluate((input: HTMLInputElement) => input.setSelectionRange(2, 4))
  await page.getByRole('button', { name: '显示密码' }).click()
  await expect(password).toHaveAttribute('type', 'text')
  await expect.poll(() => password.evaluate((input: HTMLInputElement) => [input.selectionStart, input.selectionEnd])).toEqual([2, 4])
  await page.getByRole('button', { name: '隐藏密码' }).click()
  await expect(password).toHaveAttribute('type', 'password')
  await create.click()
  await expect(page).toHaveURL('/portal')
  await expect(page.getByRole('heading', { name: '当前账号没有可访问的项目' })).toBeVisible()
  await expect(page.getByRole('link', { name: '打开免配置只读样例' })).toBeVisible()
  await expect(page.getByText(/联系项目维护人/)).toBeVisible()
  expect(await (await context.request.get('/api/v1/projects')).json()).toEqual([])
  expect((await context.request.get('/api/v1/projects/trade-agent')).status()).toBe(404)
  await signOutOfWorkspace(page)
  await expect(page.getByRole('link', { name: '前往登录工作台' })).toBeVisible()
  await page.goto('/register')
  await name.fill('林致远')
  await email.fill(address)
  await password.fill(secret)
  await create.click()
  await expect(page.getByRole('alert')).toHaveText('此邮箱已被使用')
  await expect(email).toBeFocused()
  await page.getByRole('link', { name: '返回登录' }).click()
  await expect(page.getByLabel('工作邮箱或本地账号')).toHaveValue(address)
  await expect(page.getByLabel('密码', { exact: true })).toHaveValue('')
  const login = page.getByRole('button', { name: '登录', exact: true })
  await page.getByLabel('密码', { exact: true }).fill('wrong-password')
  await expectShake(page, login)
  await expect(page.getByRole('alert')).toHaveText('邮箱或密码不正确')
  await page.getByLabel('密码', { exact: true }).fill(secret)
  await login.click()
  await expect(page.getByRole('button', { name: '账号菜单 · 林致远' })).toBeVisible()
})

test('健康接口断线后，登录与注册保留字段并可用键盘重试连接', async ({ page }, info) => {
  let offline = true
  let probes = 0
  await page.route('**/api/v1/health', route => {
    probes++
    return offline ? route.fulfill({ status: 503, json: {} }) : route.continue()
  })
  for (const [route, account, label] of [['login', '工作邮箱或本地账号', '登录'], ['register', '工作邮箱', '创建账号']]) {
    offline = true
    await page.goto('/' + route)
    const retry = page.getByRole('button', { name: '重试连接' })
    await expect(retry).toBeVisible()
    await expect(page.getByRole('alert')).toContainText('账号服务暂不可用')
    const input = page.getByLabel(account, { exact: true })
    await input.fill('recovery@example.org')
    await page.screenshot({ path: info.outputPath(route + '-offline.png') })
    offline = false
    await retry.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('button', { name: label, exact: true })).toBeEnabled()
    await expect(input).toHaveValue('recovery@example.org')
    await expect(page.getByRole('alert')).toHaveCount(0)
  }
  expect(probes).toBeGreaterThanOrEqual(4)
})

test('已注册但会话确认失败时锁定账号，双语重试只读取会话', async ({ page }) => {
  withAccounts()
  const me = '**/api/v1/auth/me'
  await Promise.all([page.waitForResponse(response => response.url().endsWith('/api/v1/auth/me')), page.goto('/register?lang=en')])
  await page.route(me, route => route.fulfill({ status: 503, json: {} }), { times: 1 })
  const identity = randomUUID() + '@example.org'
  const posts: string[] = []
  page.on('request', request => { if (request.method() === 'POST') posts.push(new URL(request.url()).pathname) })
  await page.getByLabel('Name', { exact: true }).fill('Confirmation fixture')
  await page.getByLabel('Work email', { exact: true }).fill(identity)
  await page.getByLabel('Create a password', { exact: true }).fill('Aa1!' + randomBytes(12).toString('hex'))
  await page.getByRole('button', { name: 'Create account', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Unable to confirm the session')
  await expect(page.getByLabel('Work email', { exact: true })).not.toBeEditable()
  await expect(page.getByLabel('Work email', { exact: true })).toHaveValue(identity)
  await expect(page.getByLabel('Create a password', { exact: true })).toHaveValue('')
  await page.getByRole('link', { name: 'Sign in', exact: true }).press('Enter')
  await expect(page).toHaveURL(/\/register\?/)
  await page.getByRole('button', { name: '中文', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('暂时无法确认刚提交账号')
  await page.getByRole('button', { name: '重试确认会话' }).click()
  await expect(page.getByRole('button', { name: '账号菜单 · Confirmation fixture' })).toBeVisible()
  expect(posts).toEqual(['/api/v1/auth/register'])
})

test('待确认时会话清空或换号不会误进工作台，并可重新输入账号', async ({ page, context }) => {
  withAccounts()
  const operator = process.env.KEI_HUB_OPERATOR!
  const secret = process.env.KEI_HUB_OPERATOR_PASSWORD!
  await Promise.all([page.waitForResponse(response => response.url().endsWith('/api/v1/auth/me')), page.goto('/login')])
  const pauseConfirmation = () => page.route('**/api/v1/auth/me', route => route.fulfill({ status: 503, json: {} }), { times: 1 })
  await pauseConfirmation()
  await signIn(page, operator, secret)
  const confirm = page.getByRole('button', { name: '重试确认会话' })
  await expect(confirm).toBeVisible()
  await expect(await context.request.post('/api/v1/auth/logout')).toBeOK()
  await confirm.click()
  await expect(page.getByRole('alert')).toHaveText('会话未建立，请检查浏览器 Cookie 设置。')
  const account = page.getByLabel('工作邮箱或本地账号', { exact: true })
  await expect(account).toBeEditable()
  await pauseConfirmation()
  await signIn(page, operator, secret)
  await expect(confirm).toBeVisible()
  await expect(await context.request.post('/api/v1/auth/register', { data: {
    email: randomUUID() + '@example.org', display_name: 'Another fixture', password: 'Aa1!' + randomBytes(12).toString('hex'),
  } })).toBeOK()
  await confirm.click()
  await expect(page.getByRole('alert')).toContainText('当前会话属于其他账号')
  await expect(page).toHaveURL(/\/login$/)
  await page.getByRole('button', { name: '重新输入账号' }).click()
  await expect(account).toBeEditable()
  await signIn(page, operator, secret)
  await expect(page.getByRole('button', { name: '账号菜单 · ' + operator })).toBeVisible()
})

for (const [width, height] of [[1440, 900], [360, 800]]) {
  test(`定稿登录注册的双语布局与动效 ${width}×${height}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    for (const route of ['login', 'register']) {
      await page.goto('/' + route + '?lang=zh&next=%2Fportal%2Fsupport%2Fquality')
      for (const [locale, button, heading] of [
        ['zh-CN', '中文', route === 'login' ? '登录评测工作台' : '创建工作台账号'],
        ['en', 'EN', route === 'login' ? 'Sign in to KEI Fabric' : 'Create your account'],
      ]) {
        await page.getByRole('button', { name: button, exact: true }).click()
        await expect(page.locator('html')).toHaveAttribute('lang', locale)
        await expect(page.getByRole('heading', { name: heading })).toBeVisible()
        expect(new URL(page.url()).searchParams.get('next')).toBe('/portal/support/quality')
        await page.evaluate(() => document.fonts.ready)
        await expect(page.locator('#art')).toBeVisible()
        const sizes = await page.evaluate(() => {
          const box = document.querySelector('.box')!.getBoundingClientRect()
          const art = document.querySelector('#art')!.getBoundingClientRect()
          return { width: document.documentElement.scrollWidth, center: box.x + box.width / 2,
            bottom: box.bottom, artTop: art.top }
        })
        expect(sizes.width).toBeLessThanOrEqual(width)
        expect(Math.abs(sizes.center - width / 2)).toBeLessThan(2)
        if (width === 360) expect(sizes.artTop).toBeGreaterThanOrEqual(sizes.bottom - 1)
        await expect(page.getByText(/口令|模拟后端断连|演示密码|重播开场|测试弱密码/)).toHaveCount(0)
        await page.screenshot({ path: info.outputPath(`${route}-${locale}-${width}.png`), fullPage: true, animations: 'disabled' })
      }
    }
  })
}

test('公开首页、旧锚点及财报、客服和发布示例免登录', async ({ page }) => {
  const errors: string[] = []
  const api: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', response => { if (response.status() >= 400) errors.push(response.url()) })
  page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/api/')) api.push(request.url()) })
  await page.goto('/?lang=zh#vault')
  await expect(page.locator('#hero-title')).toBeVisible()
  await expect(page).toHaveURL(/#vault$/)
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(500)
  expect(api).toEqual([])
  await expect(page.locator('.header-sign-in')).toHaveAttribute('href', '/login?lang=zh')
  await page.locator('.header-sign-in').click()
  await page.getByRole('link', { name: '免登录查看财报问答示例' }).click()
  await expect(page.getByRole('heading', { name: '财报问答评测集' })).toBeVisible()
  for (const [path, name] of [['support', '客服质检评测集'], ['release', '财报问答评测集']]) {
    await page.goto('/portal/' + path + '/quality')
    await expect(page.getByRole('heading', { name })).toBeVisible()
    await expect(page.getByRole('link', { name: '登录 / 注册' })).toBeVisible()
  }
  await page.goto('/login')
  await page.getByRole('link', { name: '返回首页' }).click()
  await expect(page).toHaveURL(/\/\?lang=zh$/)
  expect(api.filter(url => url.includes('/api/v1/projects'))).toEqual([])
  expect(errors).toEqual([])
})

test('首页键盘导航、样例弹窗、滚动和语言切换沿用定稿交互', async ({ page }, info) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', response => { if (response.status() >= 400) errors.push(response.url()) })
  await page.goto('/?lang=en')
  await expect(page.locator('html')).toHaveAttribute('data-locale', 'en')
  const group = page.locator('.nav-trigger').first()
  await group.focus()
  await page.keyboard.press('ArrowDown')
  await expect(group).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Escape')
  await expect(group).toBeFocused()
  await expect(group).toHaveAttribute('aria-expanded', 'false')

  const sample = page.getByRole('button', { name: 'Trace a sample answer' })
  await sample.click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open the read-only workspace example' }))
    .toHaveAttribute('href', '/portal/finance/quality?lang=en')
  await page.keyboard.press('Escape')
  await expect(sample).toBeFocused()
  await page.mouse.wheel(0, 850)
  await expect(page.locator('.site-header')).toHaveAttribute('data-scrolled', '')
  await page.locator('.language-picker [data-lang="zh"]').click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
  await expect(page.locator('.header-demo')).toHaveAttribute('href', '/register?lang=zh')
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(12)
  await page.screenshot({ path: info.outputPath('home-scroll-zh-1440.png') })
  expect(errors).toEqual([])
})

test('默认选择仍有权限的项目，查询失败后重试，外站回跳回工作台', async ({ page, context }) => {
  withAccounts()
  const operator = process.env.KEI_HUB_OPERATOR!
  const secret = process.env.KEI_HUB_OPERATOR_PASSWORD!
  await page.goto('/login?next=%2F%2Fevil.example%2F')
  await page.route('**/api/v1/projects', route => route.fulfill({ status: 503, json: {} }), { times: 1 })
  await signIn(page, operator, secret)
  await expect(page.getByText('暂时无法确认可访问的项目。')).toBeVisible()
  await page.getByRole('button', { name: '重试读取' }).click()
  await expect(page.getByText('请选择要打开的项目。')).toBeVisible()
  await page.getByRole('link', { name: /TradeAgent/ }).click()
  await expect(page.getByRole('heading', { name: 'TradeAgent', exact: true })).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL('/portal')
  await expect(page.getByText('请选择要打开的项目。')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'TradeAgent', exact: true })).toHaveCount(0)
  await signOutOfWorkspace(page)
  await expect(page.getByRole('link', { name: '前往登录工作台' })).toBeVisible()
  await page.goto('/login')
  await signIn(page, operator, secret)
  await expect(page).toHaveURL('/portal/projects/trade-agent/overview')
  await signOutOfWorkspace(page)
  await expect(page.getByRole('link', { name: '前往登录工作台' })).toBeVisible()
  const single = process.env.KEI_B01_SINGLE_ACCOUNT
  const singleSecret = process.env.KEI_B01_SINGLE_SECRET
  if (single && singleSecret) {
    await page.goto('/login')
    await signIn(page, single, singleSecret)
    await expect(page).toHaveURL('/portal/projects/b01-single/overview')
    const projects = await (await context.request.get('/api/v1/projects')).json()
    expect(projects.map((item: { id: string }) => item.id)).toEqual(['b01-single'])
    await expect(page.getByRole('link', { name: /TradeAgent/ })).toHaveCount(0)
  }
})

test('同页项目详情明确拒绝时移除条目与选择，恢复后重新读取', async ({ page, context }) => {
  withAccounts()
  await expect(await context.request.post('/api/v1/auth/login', { data: {
    email: process.env.KEI_HUB_OPERATOR, password: process.env.KEI_HUB_OPERATOR_PASSWORD,
  } })).toBeOK()
  await page.goto('/portal/catalog?project=trade-agent')
  const directory = page.getByRole('region', { name: '已登记项目' })
  const heading = directory.getByRole('heading', { name: 'TradeAgent · Agent 版本' })
  await expect(heading).toBeVisible()
  const user = (await (await context.request.get('/api/v1/auth/me')).json()).user.id as string
  const preference = () => page.evaluate(id => localStorage.getItem('kei:last-project:' + id), user)
  await expect.poll(preference).toBe('trade-agent')
  const detail = '**/api/v1/projects/trade-agent'
  await page.route(detail, route => route.fulfill({ status: 404, json: {} }))
  await page.getByRole('link', { name: '资产目录', exact: true }).click()
  await directory.getByRole('link', { name: /TradeAgent/ }).click()
  await expect(directory.getByText('项目不存在或无权访问。')).toBeVisible()
  await expect(directory.getByRole('link', { name: /TradeAgent/ })).toHaveCount(0)
  await expect(page.getByRole('option', { name: 'TradeAgent' })).toHaveCount(0)
  await expect(page).toHaveURL('/portal/catalog')
  await expect.poll(preference).toBeNull()
  await page.unroute(detail)
  await directory.getByRole('button', { name: '重试读取' }).click()
  await directory.getByRole('link', { name: /TradeAgent/ }).click()
  await expect(heading).toBeVisible()
})

type EntryFrameRecord = {
  url: string
  hasLoading: boolean
  hasForm: boolean
  heading: string
  text: string
}

async function installEntryFrameProbe(page: Page) {
  await page.addInitScript(() => {
    const events: EntryFrameRecord[] = []
    const frames: EntryFrameRecord[] = []
    const snapshot = (): EntryFrameRecord => {
      const root = document.getElementById('root')
      const text = (root ? root.innerText : document.body?.innerText || '').trim().slice(0, 160)
      const hasLoading = Boolean(document.querySelector('main.loading[role="status"]')) || text.includes('正在打开页面')
      const hasForm = Boolean(document.querySelector('.access-entry form'))
      const heading = document.querySelector('#heading')?.textContent?.trim() || ''
      return { url: location.pathname + location.search, hasLoading, hasForm, heading, text }
    }
    const pushIfChanged = (list: EntryFrameRecord[]) => {
      const snap = snapshot()
      const prev = list[list.length - 1]
      if (!prev || prev.url !== snap.url || prev.hasLoading !== snap.hasLoading || prev.hasForm !== snap.hasForm || prev.heading !== snap.heading || prev.text !== snap.text) {
        list.push(snap)
      }
    }
    const attach = () => {
      if (!document.documentElement) return
      const observer = new MutationObserver(() => pushIfChanged(events))
      observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true })
      pushIfChanged(events)
      let ticks = 0
      const step = () => {
        ticks += 1
        const snap = snapshot()
        if (snap.text || snap.hasLoading || snap.hasForm) pushIfChanged(frames)
        if (ticks < 120) requestAnimationFrame(step)
      }
      requestAnimationFrame(step)
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', attach, { once: true })
    attach()
    const target = window as unknown as {
      __authEntryProbe?: { reset: () => void; read: () => { events: EntryFrameRecord[]; frames: EntryFrameRecord[] } }
    }
    target.__authEntryProbe = {
      reset() {
        events.length = 0
        frames.length = 0
        pushIfChanged(events)
      },
      read() {
        pushIfChanged(events)
        return { events: events.slice(), frames: frames.slice() }
      },
    }
  })
}

async function readEntryProbe(page: Page) {
  return page.evaluate(() => {
    const target = window as unknown as {
      __authEntryProbe: { read: () => { events: EntryFrameRecord[]; frames: EntryFrameRecord[] } }
    }
    return target.__authEntryProbe.read()
  })
}

const authAsset = /\/assets\/(?:App-|AuthPage-|typography-|office-)/

test('登录和注册首帧直接呈现表单，不闪现整屏占位且保持首页与工作区拆包隔离', async ({ browser }) => {
  const cases = [
    { fromHome: true, route: 'login', lang: 'zh', width: 1440, height: 900, heading: '登录评测工作台', slowSession: false },
    { fromHome: true, route: 'register', lang: 'zh', width: 1440, height: 900, heading: '创建工作台账号', slowSession: false },
    { fromHome: false, route: 'login', lang: 'en', width: 360, height: 800, heading: 'Sign in to KEI Fabric', slowSession: false },
    { fromHome: false, route: 'register', lang: 'en', width: 360, height: 800, heading: 'Create your account', slowSession: false },
    { fromHome: false, route: 'login', lang: 'zh', width: 1440, height: 900, heading: '登录评测工作台', slowSession: true },
  ] as const

  for (const item of cases) {
    const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: item.width, height: item.height } })
    const page = await context.newPage()
    await installEntryFrameProbe(page)
    const assets: string[] = []
    page.on('request', request => {
      const path = new URL(request.url()).pathname
      if (path.startsWith('/assets/')) assets.push(path)
    })
    if (item.slowSession) {
      await page.route('**/api/v1/auth/me', async route => {
        await new Promise(resolve => setTimeout(resolve, 400))
        await route.continue()
      })
    }

    if (item.fromHome) {
      await page.goto('/?lang=' + item.lang, { waitUntil: 'networkidle' })
      expect(assets.some(path => path.includes('startApp') || path.includes('Portal-') || path.includes('AuthPage-'))).toBe(false)
      expect(assets.some(path => /\/assets\/(?:App-|office-)/.test(path))).toBe(false)
      const selector = item.route === 'login' ? '.header-sign-in' : '.header-demo'
      await Promise.all([page.waitForURL(new RegExp('/' + item.route)), page.locator(selector).click()])
    } else {
      await page.goto('/' + item.route + '?lang=' + item.lang + '&next=%2Fportal%2Ffinance%2Fquality', { waitUntil: 'domcontentloaded' })
    }

    const first = await page.waitForFunction(() => {
      if (document.querySelector('main.loading[role="status"]')) return 'loading'
      if (document.querySelector('.access-entry form')) return 'form'
      return null
    })
    expect(await first.jsonValue()).toBe('form')
    await expect(page.getByRole('heading', { name: item.heading })).toBeVisible()
    const probe = await readEntryProbe(page)
    expect(probe.events.some(entry => entry.hasLoading)).toBe(false)
    expect(probe.frames.some(entry => entry.hasLoading)).toBe(false)
    expect(probe.frames[0]?.hasForm).toBe(true)
    expect(assets.some(path => path.includes('AuthPage-'))).toBe(false)
    expect(assets.some(path => path.includes('Portal-'))).toBe(false)

    if (!item.fromHome && item.lang === 'zh') {
      await page.evaluate(() => {
        (window as unknown as { __authEntryProbe: { reset: () => void } }).__authEntryProbe.reset()
      })
      await page.getByRole('link', { name: '注册账号', exact: true }).click()
      await expect(page.getByRole('heading', { name: '创建工作台账号' })).toBeVisible()
      expect(new URL(page.url()).searchParams.get('next')).toBe('/portal/finance/quality')
      await page.getByRole('link', { name: '返回登录', exact: true }).click()
      await expect(page.getByRole('heading', { name: '登录评测工作台' })).toBeVisible()
      const switched = await readEntryProbe(page)
      expect(switched.events.some(entry => entry.hasLoading)).toBe(false)
      expect(switched.frames.some(entry => entry.hasLoading)).toBe(false)
    }
    await context.close()
  }

  const portalContext = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } })
  const portalPage = await portalContext.newPage()
  const portalAssets: string[] = []
  portalPage.on('request', request => {
    const path = new URL(request.url()).pathname
    if (path.startsWith('/assets/')) portalAssets.push(path)
  })
  await portalPage.goto('/portal/finance/quality?lang=zh', { waitUntil: 'networkidle' })
  await expect(portalPage.getByRole('heading', { name: '财报问答评测集' })).toBeVisible()
  expect(portalAssets.some(path => path.includes('Portal-'))).toBe(true)
  expect(portalAssets.filter(path => authAsset.test(path))).toEqual([])
  const portalStyles = await portalPage.evaluate(() => ({
    bg: getComputedStyle(document.documentElement).backgroundColor,
    font: getComputedStyle(document.documentElement).fontFamily,
    authFont: getComputedStyle(document.documentElement).getPropertyValue('--kei-font').trim(),
    authHeadingSize: getComputedStyle(document.documentElement).getPropertyValue('--heading-size').trim(),
    hasAccessEntry: Boolean(document.querySelector('.access-entry')),
  }))
  expect(portalStyles.bg).toBe('rgb(244, 243, 241)')
  expect(portalStyles.font).toContain('Fabric Sans')
  expect(portalStyles.authFont).toBe('')
  expect(portalStyles.authHeadingSize).toBe('')
  expect(portalStyles.hasAccessEntry).toBe(false)
  await portalContext.close()
})

test('从 Portal 冷进认证时慢分块仍先显示表单，返回 Portal 时清除认证样式', async ({ page }, info) => {
  await installEntryFrameProbe(page)
  const target = '/portal/finance/quality?lang=zh'
  await page.goto(target, { waitUntil: 'networkidle' })

  let delayedAuthRequests = 0
  await page.route('**/assets/App-*.js', async route => {
    delayedAuthRequests += 1
    await new Promise(resolve => setTimeout(resolve, 350))
    await route.continue()
  })
  const loginDocument = page.waitForRequest(request => request.isNavigationRequest() && new URL(request.url()).pathname === '/login')
  await page.getByRole('link', { name: '登录 / 注册' }).click()
  expect(new URL((await loginDocument).url()).searchParams.get('next')).toBe(target)
  await expect(page.getByRole('heading', { name: '登录评测工作台' })).toBeVisible()
  expect(delayedAuthRequests).toBeGreaterThan(0)
  await expect.poll(async () => (await readEntryProbe(page)).frames[0]?.hasForm).toBe(true)
  const loginProbe = await readEntryProbe(page)
  expect(loginProbe.events.some(entry => entry.hasLoading)).toBe(false)
  expect(loginProbe.frames.some(entry => entry.hasLoading)).toBe(false)
  expect(loginProbe.events.some(entry => entry.text.includes('财报问答评测集'))).toBe(false)
  await page.screenshot({ path: info.outputPath('portal-to-login.png') })

  const assets: string[] = []
  page.on('request', request => assets.push(new URL(request.url()).pathname))
  const portalDocument = page.waitForRequest(request => request.isNavigationRequest() && new URL(request.url()).pathname === '/portal/finance/quality')
  await page.getByRole('link', { name: '免登录查看财报问答示例' }).click()
  await portalDocument
  await expect(page).toHaveURL(target)
  await expect(page.getByRole('heading', { name: '财报问答评测集' })).toBeVisible()
  expect(assets.filter(path => authAsset.test(path))).toEqual([])
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--kei-font').trim())).toBe('')
  await page.goBack()
  await expect(page.getByRole('heading', { name: '登录评测工作台' })).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(target)
  await expect(page.getByRole('heading', { name: '财报问答评测集' })).toBeVisible()
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--kei-font').trim())).toBe('')
})

test('已登录访问登录和注册入口直接跳转工作台且入口页不闪现占位', async ({ browser }) => {
  withAccounts()
  const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } })
  await expect(await context.request.post('/api/v1/auth/login', {
    data: { email: process.env.KEI_HUB_OPERATOR, password: process.env.KEI_HUB_OPERATOR_PASSWORD },
  })).toBeOK()

  const page = await context.newPage()
  await installEntryFrameProbe(page)
  await page.goto('/login?lang=zh&next=%2Fportal%2Ffinance%2Fquality', { waitUntil: 'networkidle' })
  await expect(page).toHaveURL(/\/portal\/finance\/quality$/)
  await expect(page.getByRole('heading', { name: '财报问答评测集' })).toBeVisible()
  const loginProbe = await readEntryProbe(page)
  expect(loginProbe.events.filter(entry => entry.url.startsWith('/login') && entry.hasLoading)).toEqual([])
  expect(loginProbe.frames.filter(entry => entry.url.startsWith('/login') && entry.hasLoading)).toEqual([])

  await page.evaluate(() => {
    (window as unknown as { __authEntryProbe: { reset: () => void } }).__authEntryProbe.reset()
  })
  await page.goto('/register?lang=zh', { waitUntil: 'networkidle' })
  await expect(page).toHaveURL('/portal')
  const regProbe = await readEntryProbe(page)
  expect(regProbe.events.filter(entry => entry.url.startsWith('/register') && entry.hasLoading)).toEqual([])
  expect(regProbe.frames.filter(entry => entry.url.startsWith('/register') && entry.hasLoading)).toEqual([])
  await context.close()
})

for (const entry of [
  { encoded: '/lo%67in', canonical: '/login', lang: 'zh', hash: '#entry',
    heading: '登录评测工作台', otherHeading: '创建工作台账号', field: '工作邮箱或本地账号',
    switchLabel: '注册账号', submit: '登录', focus: '姓名' },
  { encoded: '/re%67ister', canonical: '/register', lang: 'en', hash: '#form',
    heading: 'Create your account', otherHeading: 'Sign in to KEI Fabric', field: 'Name',
    switchLabel: 'Sign in', submit: 'Create account', focus: 'Email or username' },
] as const) {
  test(`编码路径 ${entry.encoded} 只请求一次文档并呈现正确表单`, async ({ page }, info) => {
    const documents: string[] = []
    const posts: string[] = []
    await installEntryFrameProbe(page)
    await page.route('**/*', route => {
      const request = route.request()
      if (request.isNavigationRequest()) {
        documents.push(new URL(request.url()).pathname)
        if (documents.length > 2) return route.abort()
      }
      return route.continue()
    })
    page.on('request', request => {
      if (request.method() === 'POST') posts.push(new URL(request.url()).pathname)
    })
    const next = '/portal/catalog?project=trade-agent#content'
    const query = '?' + new URLSearchParams({ lang: entry.lang, next })
    const response = await page.goto(entry.encoded + query + entry.hash, { waitUntil: 'commit' })
    expect(response?.status()).toBe(200)
    await expect(page).toHaveURL(entry.canonical + query + entry.hash)
    await expect(page.getByRole('heading', { name: entry.heading })).toBeVisible()
    await expect(page).toHaveTitle(entry.heading + ' | KEI Fabric')
    await expect(page.getByLabel(entry.field, { exact: true })).toBeEditable()
    await expect(page.getByRole('button', { name: entry.submit, exact: true })).toBeEnabled()
    await expect.poll(async () => (await readEntryProbe(page)).frames[0]?.heading).toBe(entry.heading)
    const records = await readEntryProbe(page)
    expect(records.frames.some(item => item.hasLoading)).toBe(false)
    expect(documents).toEqual([entry.encoded])
    await page.screenshot({ path: info.outputPath('encoded-form.png') })

    await page.getByRole('link', { name: entry.switchLabel, exact: true }).click()
    await expect(page.getByRole('heading', { name: entry.otherHeading })).toBeVisible()
    await expect(page).toHaveTitle(entry.otherHeading + ' | KEI Fabric')
    const focus = entry.canonical === '/register' ? page.getByPlaceholder(entry.focus) : page.getByLabel(entry.focus, { exact: true })
    await expect(focus).toBeFocused()
    expect(new URL(page.url()).searchParams.get('next')).toBe(next)
    await page.goBack()
    await expect(page).toHaveURL(entry.canonical + query + entry.hash)
    await expect(page.getByRole('heading', { name: entry.heading })).toBeVisible()
    await page.goForward()
    await expect(page.getByRole('heading', { name: entry.otherHeading })).toBeVisible()
    expect(documents).toEqual([entry.encoded])
    expect(posts).toEqual([])
  })
}

for (const entry of [
  { path: '/login?lang=zh&next=%2Fportal%2Fcatalog%23content#entry', width: 1440, height: 900,
    error: '登录页面未能加载', retry: '重新加载', heading: '登录评测工作台' },
  { path: '/register?lang=en&next=%2Fportal%2Fcatalog%23content#form', width: 360, height: 800,
    error: 'Unable to load the registration page', retry: 'Reload', heading: 'Create your account' },
] as const) {
  test(`认证分块失败后可键盘重试 ${entry.width}px ${entry.heading}`, async ({ page }, info) => {
    await page.setViewportSize({ width: entry.width, height: entry.height })
    await installEntryFrameProbe(page)
    let failChunk = true
    let failures = 0
    const documents: number[] = []
    const posts: string[] = []
    page.on('response', response => {
      if (response.request().isNavigationRequest()) documents.push(response.status())
    })
    page.on('request', request => {
      if (request.method() === 'POST') posts.push(new URL(request.url()).pathname)
    })
    await page.route('**/assets/App-*.js', route => {
      if (!failChunk) return route.continue()
      failures += 1
      return route.abort('failed')
    })
    await page.goto(entry.path, { waitUntil: 'networkidle' })
    const error = page.getByRole('heading', { name: entry.error, exact: true })
    const retry = page.getByRole('button', { name: entry.retry, exact: true })
    await expect(error).toBeVisible()
    expect(failures).toBeGreaterThan(0)
    expect(documents).toEqual([200])
    const failed = await readEntryProbe(page)
    expect(failed.frames[0]?.text).toContain(entry.error)
    expect(failed.frames.some(frame => frame.hasForm || frame.hasLoading)).toBe(false)

    for (const restore of [false, true]) {
      await page.keyboard.press('Tab')
      await expect(retry).toBeFocused()
      await page.screenshot({ path: info.outputPath(restore ? 'keyboard-retry.png' : 'load-failed.png') })
      const previousFailures = failures
      failChunk = !restore
      await Promise.all([page.waitForNavigation({ waitUntil: 'commit' }), page.keyboard.press('Enter')])
      await expect(page).toHaveURL(entry.path)
      if (!restore) {
        await expect(error).toBeVisible()
        expect(failures).toBeGreaterThan(previousFailures)
        expect(documents).toEqual([200, 200])
      }
    }
    await expect(page.getByRole('heading', { name: entry.heading })).toBeVisible()
    await expect.poll(async () => (await readEntryProbe(page)).frames[0]?.hasForm).toBe(true)
    const recovered = await readEntryProbe(page)
    expect(recovered.frames.some(frame => frame.hasLoading || frame.text.includes(entry.error))).toBe(false)
    expect(documents).toEqual([200, 200, 200])
    expect(posts).toEqual([])
    await page.screenshot({ path: info.outputPath('recovered-form.png') })
  })
}

test('切换到注册时同一个事件里的旧登录表单不能提交', async ({ page }) => {
  const posts: string[] = []
  await page.route('**/api/v1/auth/*', route => {
    if (route.request().method() !== 'POST') return route.continue()
    posts.push(new URL(route.request().url()).pathname)
    return route.fulfill({ status: 401, json: {} })
  })
  await page.goto('/login?lang=zh', { waitUntil: 'networkidle' })
  await page.getByLabel('工作邮箱或本地账号', { exact: true }).fill('switch-guard@example.test')
  await page.getByLabel('密码', { exact: true }).fill('Synthetic9!NoSend')
  await page.evaluate(() => {
    const link = document.querySelector<HTMLAnchorElement>('.access-entry .mode-link')!
    const form = document.querySelector<HTMLFormElement>('.access-entry form')!
    link.click()
    form.requestSubmit()
  })
  await expect(page).toHaveURL('/register?lang=zh')
  await expect(page.getByRole('heading', { name: '创建工作台账号' })).toBeVisible()
  await expect(page).toHaveTitle('创建工作台账号 | KEI Fabric')
  await expect(page.getByLabel('姓名', { exact: true })).toBeFocused()
  await page.waitForLoadState('networkidle')
  expect(posts).toEqual([])
})
