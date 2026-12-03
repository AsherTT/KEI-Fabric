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
  await expect(page.getByRole('heading', { name: '创建工作区账号' })).toBeVisible()
  expect(new URL(page.url()).search).toBe(search)
  await page.getByRole('link', { name: '账号登录' }).click()
  await expect(page.getByRole('heading', { name: '登录评测工作台' })).toBeVisible()
  await page.getByLabel('工作邮箱', { exact: true }).fill(operator)
  await page.getByLabel('密码', { exact: true }).fill(process.env.KEI_HUB_OPERATOR_PASSWORD!)
  await page.getByRole('button', { name: '进入评测工作台' }).click()
  await expect(page).toHaveURL(/\/portal\/catalog\?project=trade-agent#content$/)
  await expect(page.getByRole('banner').getByText(operator, { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: /专业研究 Agent/ })).toBeVisible()
  await expect(otherTab.getByRole('link', { name: /TradeAgent/ })).toBeVisible()
  const cookie = (await context.cookies()).find(item => item.name === 'kei_session')
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' })
  expect(await page.evaluate(() => document.cookie)).not.toContain('kei_session')
  await page.reload()
  await expect(page.getByRole('button', { name: '退出登录' })).toBeVisible()
  await page.goto('/login?next=%2Fportal%2Ffinance%2Fquality')
  await expect(page).toHaveURL(/\/portal\/finance\/quality$/)
  await page.goto('/register?next=%2F%2Fexample.org')
  await expect(page).toHaveURL(/\/portal\/catalog$/)
  await page.getByRole('button', { name: '退出登录' }).click()
  await expect(page.getByRole('link', { name: '登录 / 注册' })).toBeVisible()
  await expect(page.getByRole('link', { name: '前往登录工作台' })).toBeVisible()
  await expect(page.getByRole('link', { name: /TradeAgent/ })).toHaveCount(0)
  await expect(otherTab.getByRole('link', { name: '前往登录工作台' })).toBeVisible()
  await expect(otherTab.getByRole('link', { name: /TradeAgent/ })).toHaveCount(0)
  expect(await (await context.request.get('/api/v1/auth/me')).json()).toEqual({ authenticated: false, user: null })
  await page.reload()
  await expect(page.getByRole('link', { name: '前往登录工作台' })).toBeVisible()
})

test('注册清单双向聚焦、四段强度与短密码抖动，真实注册后可用邮箱再次登录', async ({ page, context }, info) => {
  withAccounts()
  await page.goto('/register')
  const name = page.getByLabel('你的姓名', { exact: true })
  const email = page.getByLabel('工作邮箱', { exact: true })
  const pwd = page.getByLabel('设置密码', { exact: true })
  const emailValue = randomUUID() + '@example.org'
  const secret = 'Aa1!' + randomBytes(12).toString('hex')
  for (const [label, input] of [['填写姓名', name], ['有效工作邮箱', email], ['密码满足安全基线', pwd]] as const) {
    const row = page.getByRole('button', { name: new RegExp(label) })
    await row.click()
    await expect(input).toBeFocused()
    await expect(row).toHaveClass(/focus-linked/)
  }
  await name.fill('林致远')
  await expect(page.getByRole('button', { name: /填写姓名.*已就绪/ })).toHaveClass(/focus-linked/)
  await email.fill(emailValue)
  await expect(page.getByRole('button', { name: /有效工作邮箱.*已就绪/ })).toHaveClass(/focus-linked/)
  await pwd.fill('A1!😀😀')
  const meter = page.getByRole('meter', { name: '密码强度' })
  await expect(meter).toHaveAttribute('aria-valuenow', '3')
  await expect(page.getByRole('button', { name: /密码满足安全基线.*强度不足/ })).toHaveClass(/focus-linked/)
  const submit = page.getByRole('button', { name: '创建账号并加入' })
  await expectShake(page, submit)
  await expect(page.getByRole('alert')).toContainText('密码至少 10 位')
  await expect(pwd).toHaveAttribute('aria-invalid', 'true')
  await page.screenshot({ path: info.outputPath('register-weak.png') })
  await pwd.fill(secret)
  await expect(meter.locator('.meter-seg.on')).toHaveCount(4)
  await expect(page.getByRole('button', { name: /密码满足安全基线.*已达标/ })).toBeVisible()
  await page.getByRole('button', { name: '显示密码' }).click()
  await expect(pwd).toHaveAttribute('type', 'text')
  await page.getByRole('button', { name: '隐藏密码' }).click()
  await expect(pwd).toHaveAttribute('type', 'password')
  await submit.click()
  await expect(page).toHaveURL(/\/portal\/catalog$/)
  await expect(page.getByText('当前身份没有可查看的项目。')).toBeVisible()
  expect(await (await context.request.get('/api/v1/projects')).json()).toEqual([])
  expect((await context.request.get('/api/v1/projects/trade-agent')).status()).toBe(404)
  await page.getByRole('button', { name: '退出登录' }).click()
  await page.getByRole('link', { name: '前往登录工作台' }).click()
  await page.getByLabel('工作邮箱', { exact: true }).fill(emailValue)
  await page.getByLabel('密码', { exact: true }).fill('wrong-password')
  const login = page.getByRole('button', { name: '进入评测工作台' })
  await expectShake(page, login)
  await expect(page.getByRole('alert')).toHaveText('邮箱或密码不正确')
  await page.getByLabel('密码', { exact: true }).fill(secret)
  await login.click()
  await expect(page.getByRole('banner').getByText('林致远')).toBeVisible()
})

test('健康检测记录真实延迟，两种表单在 503 时联动并可从左右两侧重测', async ({ page }, info) => {
  let offline = true
  let probes = 0
  await page.route('**/api/v1/health', route => {
    probes++
    return offline ? route.fulfill({ status: 503, json: {} }) : route.continue()
  })
  await page.goto('/login')
  const health = page.locator('.depth-card.ink')
  const retry = page.getByRole('button', { name: /后端未连接.*重试连接/ })
  await expect(retry).toBeVisible()
  await expect(health.getByRole('status')).toHaveText('后端未连接')
  await expect(retry).toHaveClass(/offline-sync/)
  await page.screenshot({ path: info.outputPath('login-offline.png') })
  offline = false
  await retry.click()
  await expect(page.getByRole('button', { name: '进入评测工作台' })).toBeVisible()
  await expect(health.getByRole('status')).toHaveText('服务在线')
  await page.getByRole('link', { name: '注册账号', exact: true }).click()
  offline = true
  await health.click({ position: { x: 30, y: 50 } })
  await expect(retry).toBeVisible()
  offline = false
  await page.getByRole('button', { name: '重新检测' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: '创建账号并加入' })).toBeVisible()
  for (let i = 0; i < 7; i++) {
    const result = page.waitForResponse(response => response.url().endsWith('/api/v1/health') && response.ok())
    await page.getByRole('button', { name: '重新检测' }).click()
    await result
  }
  await expect(health.locator('.bars-viz i[data-ms]')).toHaveCount(7)
  expect(probes).toBeGreaterThanOrEqual(9)
})

for (const [width, height] of [[1440, 900], [390, 844]]) {
  test(`方案 C 登录与注册布局 ${width}×${height}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height })
    for (const route of ['login', 'register']) {
      await page.goto('/' + route)
      await expect(page.getByRole('heading', { name: /Agent 评测/ })).toBeVisible()
      await expect(page.getByRole('status')).toHaveText('服务在线')
      await page.evaluate(() => document.fonts.ready)
      await expect(page.locator('.bars-viz i[data-ms]')).toHaveCount(7, { timeout: 12000 })
      const sizes = await page.evaluate(() => {
        const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect().toJSON()
        return { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight,
          ink: box('.depth-card.ink'), lavender: box('.depth-card.lav'), form: box('.cockpit') }
      })
      expect(sizes.width).toBeLessThanOrEqual(width)
      if (width === 1440) {
        if (route === 'login') {
          const subtitleLines = await page.locator('.f-sub').evaluate(node => {
            const range = document.createRange()
            range.selectNodeContents(node)
            return range.getClientRects().length
          })
          expect(subtitleLines).toBe(1)
        }
        expect(sizes.height).toBeLessThanOrEqual(height)
        expect(sizes.ink.right).toBeLessThan(sizes.lavender.left)
        expect(sizes.lavender.right).toBeLessThan(sizes.form.left)
        expect(sizes.ink.top).toBeLessThan(sizes.lavender.top)
        for (const row of [sizes.ink, sizes.lavender, sizes.form]) expect(row.bottom).toBeLessThanOrEqual(height)
      } else {
        expect(sizes.ink.bottom).toBeLessThan(sizes.lavender.top)
        expect(sizes.lavender.bottom).toBeLessThan(sizes.form.top)
      }
      await expect(page.getByText(/口令|模拟后端断连|演示密码|重播开场|测试弱密码/)).toHaveCount(0)
      await page.screenshot({ path: info.outputPath(`${route}-${width}x${height}.png`), fullPage: true, animations: 'disabled' })
    }
    await page.locator('.ticker').hover()
    await expect(page.locator('.ticker-track')).toHaveCSS('animation-play-state', 'paused')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect(page.locator('.ticker-track')).toHaveCSS('animation-name', 'none')
  })
}

test('公开首页与财报、客服、发布示例可从匿名浏览器访问', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', response => { if (response.status() >= 400) errors.push(response.url()) })
  await page.goto('/login')
  await page.getByRole('link', { name: /免登录浏览财报问答示例/ }).click()
  await expect(page.getByRole('heading', { name: '财报问答评测集' })).toBeVisible()
  for (const [path, name] of [['support', '客服质检评测集'], ['release', '财报问答评测集']]) {
    await page.goto('/portal/' + path + '/quality')
    await expect(page.getByRole('heading', { name })).toBeVisible()
    await expect(page.getByRole('link', { name: '登录 / 注册' })).toBeVisible()
  }
  await page.goto('/login')
  await page.getByRole('link', { name: /查看产品机制与首页演示/ }).click()
  await expect(page).toHaveURL(/\/$/)
  expect(errors).toEqual([])
})
