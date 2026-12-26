import { expect, test } from '@playwright/test'

const operator = process.env.KEI_HUB_OPERATOR
const password = process.env.KEI_HUB_OPERATOR_PASSWORD

test.use({ trace: 'off' })

test('真实项目和 Agent 版本可刷新，拒绝跨项目并能从错误恢复', async ({
  browser, baseURL,
}, info) => {
  test.skip(process.env.KEI_HUB_TEST_REGISTRY !== '1', '需要隔离的项目登记数据库。')
  if (!operator || !password || !baseURL) throw new Error('项目登记测试缺少隔离身份配置')
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
    httpCredentials: { username: operator, password, origin: new URL(baseURL).origin },
  })
  try {
    const page = await context.newPage()
    await page.goto('/portal/catalog')
    const registry = page.getByRole('region', { name: '已登记项目' })
    const signIn = registry.getByRole('link', { name: '前往登录工作台' })
    await expect(signIn).toHaveAttribute('href', '/login?next=%2Fportal%2Fcatalog')
    const redirect = page.waitForResponse((response) =>
      new URL(response.url()).pathname === '/registry-access' && response.status() === 303,
    )
    // Legacy tools and saved links can still enter the registry through HTTP Basic.
    await page.goto('/registry-access')
    await redirect
    await expect(page).toHaveURL(/\/portal\/catalog$/)

    await registry.getByRole('link', { name: /TradeAgent/ }).click()
    await registry.getByRole('link', { name: /专业研究 Agent/ }).click()
    const selected = page.url()
    await expect(registry.getByText('已登记，暂不能试跑')).toBeVisible()
    await expect(registry.getByText('构建校验值', { exact: true })).not.toBeVisible()
    await registry.getByText('技术记录', { exact: true }).click()
    await expect(registry.getByText('构建校验值', { exact: true })).toBeVisible()
    await page.reload()
    await expect(page).toHaveURL(selected)
    await registry.getByText('技术记录', { exact: true }).click()
    await expect(registry.getByText('构建校验值', { exact: true })).toBeVisible()
    await expect(registry).not.toContainText(/credential_ref|entry_ref|DEVELOPMENT_SECRET_REF/)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    await page.screenshot({ path: info.outputPath('registered-project-390.png'), fullPage: true })

    await page.goto('/portal/catalog?project=hidden-project')
    await expect(registry.getByRole('status')).toContainText('项目不存在或无权访问')
    await expect(registry.getByText('构建校验值', { exact: true })).toHaveCount(0)

    await page.route('**/api/v1/projects', (route) => route.fulfill({ status: 503, json: {} }))
    await page.goto('/portal/catalog')
    await expect(registry.getByRole('status')).toContainText('暂时无法读取项目记录')
    await page.unroute('**/api/v1/projects')
    await registry.getByRole('button', { name: '重试读取' }).click()
    await expect(registry.getByRole('link', { name: /TradeAgent/ })).toBeVisible()
    await page.getByRole('button', { name: '退出登录' }).click()
    await expect(signIn).toBeVisible()
    await page.reload()
    await expect(signIn).toBeVisible()
    await expect(registry.getByRole('link', { name: /TradeAgent/ })).toHaveCount(0)
  } finally {
    await context.close()
  }
})
