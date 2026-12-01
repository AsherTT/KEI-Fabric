import { expect, test } from '@playwright/test'

test('首页以只读样例展示回归，可从键盘打开证据和进入目录', async ({ page }, info) => {
  const requests: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname.startsWith('/api/')) requests.push(url.pathname)
  })

  await page.goto('/')
  await expect(page.getByRole('heading', { name: /Agent 评测集.*改动对比/ })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: info.outputPath('home.png') })

  const evidence = page.getByRole('button', { name: '核对改动后的回答' })
  await evidence.focus()
  await page.keyboard.press('Enter')
  const preview = page.getByRole('dialog', { name: '收入题的两次回答' })
  await expect(preview).toContainText(/120 万元.*210 万元/)
  await page.keyboard.press('Escape')
  await expect(preview).toHaveCount(0)
  await expect(evidence).toBeFocused()
  await page.getByRole('button', { name: '关键变化' }).click()
  await expect(page.locator('#plans').getByRole('heading', { name: '收入题由对变错' })).toBeVisible()
  expect(requests).toEqual([])

  await page.getByRole('link', { name: '进入 Portal', exact: true }).first().click()
  await expect(page.getByRole('heading', { name: '资产目录' })).toBeVisible()
})

test('四个资产视图可刷新，前进后退恢复对应的深链接', async ({ page }, info) => {
  const views = [
    ['quality', '答题结果', '逐题对比'],
    ['schema', '题目与字段', '题目与字段'],
    ['lineage', '资料与记录', '资料与记录'],
    ['runs', '运行历史', '运行历史'],
  ] as const
  const tabs = page.getByRole('navigation', { name: '评测资产视图' })

  await page.goto('/portal/overview')
  await expect(page.getByRole('heading', { name: '资产目录' })).toBeVisible()
  await page.getByRole('link', { name: /财报问答评测集/ }).click()

  for (const [path, label, heading] of views) {
    await tabs.getByRole('link', { name: label }).click()
    await expect(page).toHaveURL(new RegExp('/portal/finance/' + path + '$'))
    await expect(page.getByRole('heading', { name: heading })).toBeVisible()
    await page.reload()
    await expect(tabs.getByRole('link', { name: label })).toHaveAttribute('aria-current', 'page')
  }
  await page.goBack()
  await expect(tabs.getByRole('link', { name: '资料与记录' })).toHaveAttribute('aria-current', 'page')
  await page.goForward()
  await expect(tabs.getByRole('link', { name: '运行历史' })).toHaveAttribute('aria-current', 'page')
  await page.goto('/portal/finance/quality')
  await expect(page.getByRole('heading', { name: '财报问答评测集' })).toBeVisible()
  await page.evaluate(async () => {
    await document.fonts.ready
    const running = document.getAnimations().filter((animation) =>
      animation.playState === 'running' && Number.isFinite(animation.effect?.getComputedTiming().endTime),
    )
    await Promise.allSettled(running.map((animation) => animation.finished))
  })
  await page.screenshot({ path: info.outputPath('portal-1440.png') })

  await page.goto('/portal/missing')
  await expect(page.getByRole('heading', { name: '页面不存在' })).toBeVisible()
})

test('用例筛选、原文摘录与样本相互可查', async ({ page }) => {
  await page.goto('/portal/finance/quality')
  await page.getByRole('combobox', { name: '筛选答题变化' }).selectOption('由对变错')
  await expect(page.getByRole('link', { name: /本期支出/ })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '本期收入' })).toBeVisible()
  await page.getByRole('button', { name: /财务摘要 · 第 2 页/ }).click()
  const source = page.getByRole('dialog', { name: '原文摘录' })
  await expect(source).toContainText('本期收入为 120 万元。')
  await source.getByRole('link', { name: '查看资料与记录' }).click()
  await expect(page).toHaveURL(/\/lineage\/source$/)
  await expect(page.getByRole('heading', { name: '财务摘要' })).toBeVisible()

  await page.getByRole('link', { name: '题目与字段', exact: true }).click()
  await page.getByRole('button', { name: '查看题目' }).click()
  await page.getByRole('link', { name: 'FIN-02' }).click()
  await expect(page).toHaveURL(/\/quality\/FIN-02$/)
  await expect(page.getByRole('heading', { name: '本期支出' })).toBeVisible()
  await page.getByRole('combobox', { name: '筛选答题变化' }).selectOption('由对变错')
  await expect(page.getByRole('heading', { name: '本期收入' })).toHaveCount(0)
  await page.getByRole('combobox', { name: '筛选答题变化' }).selectOption('全部结果')
  await expect(page.getByRole('heading', { name: '本期支出' })).toBeVisible()
  await page.getByRole('searchbox', { name: '搜索题目' }).fill('不存在的题目')
  await expect(page.getByRole('heading', { name: '没有符合条件的题目' })).toBeVisible()
  await page.getByRole('button', { name: '清除筛选' }).click()
  await expect(page.getByRole('link', { name: /本期收入/ })).toBeVisible()
})

test('示例运行失败可沿用输入，重试草稿保存保留输入和运行引用', async ({ page }, info) => {
  await page.goto('/portal/finance/runs/RUN-1046')
  await expect(page.getByText(/这次没有生成回答/)).toBeVisible()
  await page.getByRole('button', { name: '沿用输入重试' }).click()
  const form = page.getByRole('dialog', { name: '新建任务草稿' })
  await expect(form.getByLabel('使用的版本')).toHaveValue('改动后')
  const input = form.getByLabel('任务输入')
  await expect(input).toHaveValue(/连接超时/)
  await form.getByText('演示选项').click()
  await form.getByRole('checkbox', { name: '模拟一次保存失败' }).check()
  await form.getByRole('button', { name: '保存草稿' }).click()
  await expect(form.getByRole('alert')).toContainText('输入已保留')
  await expect(input).toHaveValue(/连接超时/)
  await page.screenshot({ path: info.outputPath('save-error.png') })
  await form.getByRole('button', { name: '重试保存' }).click()
  await expect(page).toHaveURL(/\/portal\/finance\/drafts$/)
  await page.getByRole('button', { name: /改动后检查资料连接/ }).click()
  const draft = page.getByRole('dialog', { name: '改动后检查资料连接' })
  await expect(draft.getByRole('link', { name: '改动后检查资料连接' })).toHaveAttribute('href', '/portal/finance/runs/RUN-1046')

  await page.goto('/portal/service/quality')
  await expect(page.getByRole('heading', { name: '这个评测集暂无数据' })).toBeVisible()
  await page.screenshot({ path: info.outputPath('empty.png') })
})

test('Portal 读真实健康接口并能从请求失败恢复', async ({ page }, info) => {
  await page.goto('/portal')
  const health = page.getByRole('region', { name: 'API 连接状态' })
  await expect(health).toContainText('已连接 · kei-fabric')

  await page.route('**/api/v1/health', (route) => route.fulfill({ status: 503, body: 'unavailable' }))
  await health.getByRole('button', { name: '重新检查' }).click()
  await expect(health).toContainText('连接失败')
  await page.screenshot({ path: info.outputPath('health-error.png') })
  await page.unroute('**/api/v1/health')
  await health.getByRole('button', { name: '重试连接' }).click()
  await expect(health).toContainText('已连接 · kei-fabric')
})

test('390px 窄屏无横向溢出，减少动效时可用键盘查阅证据', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /Agent 评测集.*改动对比/ })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: info.outputPath('home-390.png') })

  await page.goto('/portal/finance/quality')
  await expect(page.getByRole('heading', { name: '财报问答评测集' })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: info.outputPath('portal-390.png') })
  await page.keyboard.press('Tab')
  const skip = page.getByRole('link', { name: '跳到工作区' })
  await expect(skip).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const first = page.getByRole('link', { name: /本期收入/ })
  await first.focus()
  await page.keyboard.press('Enter')
  const evidence = page.getByRole('dialog', { name: '单题详情' })
  await expect(evidence).toContainText('210')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.screenshot({ path: info.outputPath('evidence-drawer-390.png') })
  await page.keyboard.press('Escape')
  await expect(evidence).toHaveCount(0)
  await expect(first).toBeFocused()
  await page.getByRole('link', { name: '题目与字段', exact: true }).click()
  await expect(page.getByRole('heading', { name: '题目与字段' })).toBeVisible()
  await expect(page.locator('.turn-stage[data-travel]')).toHaveCount(0)
})
