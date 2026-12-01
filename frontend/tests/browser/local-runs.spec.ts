import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { promisify } from 'node:util'
import { expect, test } from '@playwright/test'

const execute = promisify(execFile)
const operator = process.env.KEI_HUB_OPERATOR
const password = process.env.KEI_HUB_OPERATOR_PASSWORD
const submitPath = '**/api/v1/projects/queue-check/runs'

test.use({ trace: 'off' })

test('登记版本的草稿可重试、刷新、完成和取消', async ({ browser, baseURL }, info) => {
  test.skip(process.env.KEI_HUB_E2E_LOCAL_RUNS !== '1', '需要独立本地运行数据库。')
  if (!baseURL || !operator || !password) throw new Error('本地运行测试缺少隔离身份')
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
    httpCredentials: { username: operator, password, origin: new URL(baseURL).origin },
  })
  try {
    const page = await context.newPage()
    const registry = page.getByRole('region', { name: '已登记项目' })
    const run = page.getByRole('region', { name: '本地运行' })
    let firstKey = ''
    let firstRunId = ''

    async function saveLocalDraft(title: string, input: string) {
      await registry.getByRole('link', { name: /queue-check/ }).click()
      await registry.getByRole('link', { name: /本地测试执行器 · 可本地试跑/ }).click()
      await registry.getByRole('button', { name: '建立本地试跑草稿' }).click()
      const form = page.getByRole('dialog', { name: '新建任务草稿' })
      await form.getByLabel('任务名称').fill(title)
      await expect(form.getByLabel('使用的版本')).toHaveValue('本地测试执行器 · 可本地试跑 · 隔离本地测试')
      await form.getByLabel('任务输入').fill(input)
      await form.getByRole('button', { name: '保存草稿' }).click()
      await page.getByRole('button', { name: new RegExp(title) }).click()
      return page.getByRole('dialog', { name: title })
    }

    await page.goto('/portal/catalog')
    await registry.getByRole('link', { name: '验证身份' }).click()
    await registry.getByRole('link', { name: /queue-check/ }).click()
    const history = page.getByRole('region', { name: '运行历史列表' })
    await page.route(submitPath, route => route.fulfill({ status: 503, json: {} }))
    await registry.getByRole('link', { name: '运行历史' }).click()
    await expect(history.getByRole('alert')).toContainText('运行服务暂不可用')
    await page.unroute(submitPath)
    await history.getByRole('button', { name: '重试读取历史' }).click()
    await expect(history.getByText('这个项目暂无运行')).toBeVisible()
    await page.screenshot({ path: info.outputPath('run-history-empty-390.png'), animations: 'disabled' })
    await page.goto('/portal/catalog')
    const text = '集中台本地样本'
    const draft = await saveLocalDraft('本地运行回归', text)
    await page.route(submitPath, async (route) => {
      firstKey = route.request().postDataJSON().submission_key
      const authorization = 'Basic ' + Buffer.from(operator + ':' + password).toString('base64')
      const committed = await route.fetch({ headers: { ...route.request().headers(), authorization } })
      expect(committed.status()).toBe(202)
      firstRunId = (await committed.json()).id
      await route.abort()
    })
    await draft.getByRole('button', { name: '提交本地运行' }).click()
    await expect(draft.getByRole('alert')).toContainText('运行服务暂不可用')
    await expect(draft.getByText(text, { exact: true })).toBeVisible()
    await page.unroute(submitPath)
    const accepted = page.waitForResponse(response =>
      response.status() === 202 && new URL(response.url()).pathname.endsWith('/runs'))
    await draft.getByRole('button', { name: '重试提交' }).click()
    const response = await accepted
    expect(firstKey).toMatch(/^[0-9a-f-]+$/)
    expect(response.request().postDataJSON().submission_key).toBe(firstKey)
    const submitted = await response.json()
    expect(submitted.id).toBe(firstRunId)
    await expect(run.getByRole('status')).toHaveText('已排队')
    const stableLocation = page.url()
    expect(new URL(stableLocation).searchParams.get('run')).toBe(submitted.id)
    await page.reload()
    await expect(page).toHaveURL(stableLocation)
    await expect(run).toContainText(submitted.id)
    await expect(run.getByRole('status')).toHaveText('已排队')
    await page.screenshot({ path: info.outputPath('local-run-queued-390.png'), fullPage: true })

    const worker = await execute(resolve('../backend/.venv/Scripts/python.exe'),
      ['-X', 'utf8', '-B', '-m', 'kei_hub.modules.run_worker'], { timeout: 15000, windowsHide: true })
    expect(worker.stdout.trim()).toBe(submitted.id)
    await expect(run.getByRole('status')).toHaveText('已完成')
    await expect(run).toContainText(createHash('sha256').update(text).digest('hex'))
    await expect(run.getByRole('button', { name: '取消运行' })).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    await page.screenshot({ path: info.outputPath('local-run-done-390.png'), fullPage: true })

    await run.getByRole('link', { name: '查看运行记录' }).press('Enter')
    const record = page.getByRole('dialog', { name: '运行详情' })
    await expect(record).toContainText(submitted.id)
    await expect(record).toContainText(text)
    await expect(record.getByRole('link', { name: '本地测试执行器 · 可本地试跑 · 隔离本地测试' })).toHaveAttribute(
      'href', '/portal/catalog?project=queue-check&agent=runner&version=v1',
    )
    await expect(record.getByRole('heading', { name: /尝试 1/ })).toBeVisible()
    await expect(record).toContainText(createHash('sha256').update(text).digest('hex'))
    await expect(record.getByText('本地试跑仅记录任务输入和运行状态。')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    await page.screenshot({ path: info.outputPath('run-record-390.png'), animations: 'disabled' })
    const recordLocation = page.url()
    const recordPath = submitPath + '/' + submitted.id + '/record'
    await page.route(recordPath, route => route.fulfill({ status: 503, json: {} }))
    await page.reload()
    await expect(record.getByRole('alert')).toContainText('运行服务暂不可用')
    await page.screenshot({ path: info.outputPath('run-record-failure-390.png'), animations: 'disabled' })
    await page.unroute(recordPath)
    await record.getByRole('button', { name: '重试读取详情' }).click()
    await expect(record).toContainText(submitted.id)
    await page.keyboard.press('Escape')
    await expect(record).toHaveCount(0)
    await history.getByRole('link', { name: '运行 ' + submitted.id }).press('Enter')
    await expect(page).toHaveURL(recordLocation)
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(page.getByRole('complementary', { name: '运行详情' })).toContainText(submitted.id)
    await page.screenshot({ path: info.outputPath('run-record-1440.png'), animations: 'disabled' })
    await page.setViewportSize({ width: 390, height: 844 })

    await page.goto('/portal/catalog')
    const cancelDraft = await saveLocalDraft('取消本地运行', '仅用于取消')
    await cancelDraft.getByRole('button', { name: '提交本地运行' }).click()
    await expect(run.getByRole('status')).toHaveText('已排队')
    await run.getByRole('button', { name: '取消运行' }).click()
    await expect(run.getByRole('status')).toHaveText('已取消')
    await page.reload()
    await expect(run.getByRole('status')).toHaveText('已取消')

    await page.goto('/portal/catalog')
    await registry.getByRole('link', { name: /queue-check/ }).click()
    await registry.getByRole('link', { name: /本地测试执行器 · 已登记版本/ }).click()
    await expect(registry.getByRole('button', { name: '建立本地试跑草稿' })).toHaveCount(0)
  } finally {
    await context.close()
  }
})
