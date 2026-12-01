import { createHash, randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { expect, test, type Locator } from '@playwright/test'
import type { components } from '../../src/api/generated'

const project = 's2-comparison'
const prefix = `/api/v1/projects/${project}/experiments`
const pairTitle = '财报问答 · 双版本比较'
const retryTitle = '财报问答 · 超时恢复'

test.use({ trace: 'off' })

test('真实 Portal 可逐题比较、读执行和来源证据，并从超时和读取失败恢复', async ({ browser, baseURL }, info) => {
  test.skip(process.env.KEI_HUB_E2E_COMPARISON !== '1', '需要 S2.2 隔离数据库。')
  const operator = process.env.KEI_HUB_OPERATOR
  const password = process.env.KEI_HUB_OPERATOR_PASSWORD
  if (!baseURL || !operator || !password) throw new Error('缺少隔离浏览器身份。')
  const context = await browser.newContext({
    baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce',
    httpCredentials: { username: operator, password, origin: new URL(baseURL).origin },
  })
  const network: { path: string; status: number }[] = []
  const pageErrors: string[] = []
  const consoleErrors: string[] = []
  function namePath(url: string) { return new URL(url).pathname }
  try {
    const page = await context.newPage()
    page.on('response', response => {
      const path = namePath(response.url())
      if (path.startsWith('/api/v1/')) network.push({ path, status: response.status() })
    })
    page.on('pageerror', error => pageErrors.push(error.message))
    page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()) })

    await page.goto('/portal/catalog')
    const registry = page.getByRole('region', { name: '已登记项目' })
    await registry.getByRole('link', { name: '验证身份' }).click()
    await registry.getByRole('link', { name: new RegExp(project) }).click()
    await registry.getByRole('link', { name: '改动对比' }).click()
    await expect(page.getByRole('heading', { name: '改动对比' })).toBeVisible()
    await expect(page.getByRole('link', { name: new RegExp(retryTitle) })).toBeVisible()
    const comparisonLink = page.getByRole('link', { name: new RegExp(pairTitle) })
    const qualityPath = (await comparisonLink.getAttribute('href'))!
    await page.route(`**${prefix}/*/comparison`, route => route.fulfill({ status: 503, json: {} }))
    await comparisonLink.click()
    await expect(page.getByText('暂时无法读取这次对比。')).toBeVisible()
    await page.unroute(`**${prefix}/*/comparison`)
    await page.getByRole('button', { name: '重试读取' }).click()
    await expect(page).toHaveTitle(pairTitle + ' · 改动对比 | KEI Fabric')
    await page.route(`**${prefix}/*/comparison`, route => route.fulfill({ status: 404, json: {} }), { times: 1 })
    await page.getByRole('button', { name: '刷新比较' }).click()
    await expect(page.getByText('这条对比记录不存在或你没有访问权限。')).toBeVisible()
    await expect(page).toHaveTitle('改动对比 | KEI Fabric')
    await page.getByRole('button', { name: '重试读取' }).click()
    await expect(page).toHaveTitle(pairTitle + ' · 改动对比 | KEI Fabric')
    await page.route(`**${prefix}/*/comparison`, route => route.fulfill({ status: 403, json: {} }), { times: 1 })
    await page.getByRole('button', { name: '刷新比较' }).click()
    await expect(page.getByText('请先验证本地操作者身份。')).toBeVisible()
    await expect(page).toHaveTitle('改动对比 | KEI Fabric')
    await page.reload()
    await expect(page).toHaveTitle(pairTitle + ' · 改动对比 | KEI Fabric')
    await expect(page.getByRole('group', { name: '改动前通过 3 / 4' })).toBeVisible()
    await expect(page.getByRole('group', { name: '改动后通过 3 / 4' })).toBeVisible()
    await expect(page.getByText('关键题由对变错 1', { exact: true })).toBeVisible()
    await page.screenshot({ path: info.outputPath('comparison-1440.png'), animations: 'disabled' })
    await page.getByLabel('筛选答题变化').selectOption('关键题由对变错')
    await expect(page.getByRole('row').filter({ has: page.getByText('由对变错', { exact: true }) })).toHaveCount(1)
    await expect(page.getByRole('row', { name: /本期支出是多少/ })).toHaveCount(0)
    await page.getByRole('link', { name: /本期收入是多少/ }).click()
    const evidence = page.getByRole('complementary', { name: '单题详情' })
    await expect(evidence).toContainText('预期回答 · 120 万元')
    await expect(evidence).toContainText('210')
    const pairId = qualityPath.split('/').at(-2)
    const executionPath = `${prefix}/${pairId}/outputs/v2/income/1/evidence`
    const execution = evidence.getByText('改动后的运行过程 · 第 1 次', { exact: true })
    await page.route(`**${executionPath}`, route => route.fulfill({ status: 503, json: {} }))
    await execution.click()
    await expect(evidence.getByText('暂时无法读取运行过程。')).toBeVisible()
    await page.unroute(`**${executionPath}`)
    await evidence.getByRole('button', { name: '重试读取运行过程' }).click()
    await expect(evidence.getByText('这次运行没有留下过程记录。')).toBeVisible()
    const capture = await context.request.put(executionPath, {
      data: {
        collector: 'kei-local-fixture', trace_id: 'income-candidate-trace',
        steps: [{
          id: 'parse-1', name: 'parse-local-amount', kind: 'tool', started_at: '2026-11-28T01:00:00Z',
          duration_ms: 2, status: 'failed', error_code: 'invalid-amount',
        }],
      },
    })
    expect(capture.status()).toBe(200)
    await page.reload()
    await execution.click()
    await evidence.getByText('运行过程的技术记录', { exact: true }).click()
    await expect(evidence.getByText('income-candidate-trace')).toBeVisible()
    await expect(evidence.getByRole('list', { name: '运行步骤' })).toContainText('运行失败 · 2 毫秒')
    await expect(evidence.getByText('invalid-amount', { exact: true })).toBeVisible()
    await page.screenshot({ path: info.outputPath('attempt-evidence-1440.png'), animations: 'disabled' })
    await evidence.getByRole('button', { name: /隔离财务摘要/ }).click()
    let source = page.getByRole('dialog', { name: '原文摘录' })
    await source.getByText('技术记录', { exact: true }).click()
    await expect(source).toContainText('2026-q3')
    await expect(source.getByText(/^\w{64}$/)).toBeVisible()
    await source.getByRole('link', { name: '查看资料与记录' }).click()
    await expect(page.getByRole('heading', { name: '资料与记录' })).toBeVisible()
    await page.getByRole('button', { name: /隔离财务摘要.*第 3 页/ }).click()
    await expect(source).toContainText('本期支出为 30 万元。')
    await page.keyboard.press('Escape')
    await page.screenshot({ path: info.outputPath('lineage-1440.png'), animations: 'disabled' })
    await page.getByRole('link', { name: '题目与字段' }).click()
    await expect(page.getByRole('cell', { name: 'input_text', exact: true })).toBeVisible()
    await page.getByRole('button', { name: '查看题目' }).click()
    await expect(page.getByRole('row', { name: /expense.*30 万元.*第 3 页/ })).toBeVisible()
    await page.getByRole('link', { name: 'expense', exact: true }).click()
    await expect(evidence).toContainText('已修复')

    await page.getByRole('link', { name: '返回改动对比' }).click()
    await page.getByRole('link', { name: new RegExp(retryTitle) }).click()
    await expect(page.getByRole('group', { name: '改动后通过 0 / 4' })).toContainText('未判定 4')
    await expect(page.getByRole('row', { name: /本期收入是多少.*超时/ })).toBeVisible()
    const retryId = namePath(page.url()).split('/').at(-2)
    const retry = await context.request.put(`${prefix}/${retryId}/outputs/v2/income/3`, {
      data: { kind: 'answer', text: '0.012 亿元' },
    })
    expect(retry.status()).toBe(200)
    await page.getByRole('button', { name: '刷新比较' }).click()
    await expect(page.getByRole('group', { name: '改动后通过 1 / 4' })).toContainText('未判定 3')
    await expect(page.getByRole('row', { name: /本期收入是多少.*0.012 亿元/ })).toBeVisible()
    await expect(evidence).toContainText('尝试 3')

    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(qualityPath)
    const income = page.getByRole('link', { name: /本期收入是多少/ })
    await income.focus()
    await page.keyboard.press('Enter')
    const narrowEvidence = page.getByRole('dialog', { name: '单题详情' })
    await expect(narrowEvidence).toBeVisible()
    await expect(narrowEvidence).toContainText('预期回答 · 120 万元')
    const narrowExecution = narrowEvidence.getByText('改动后的运行过程 · 第 1 次', { exact: true })
    await narrowExecution.focus()
    await page.keyboard.press('Enter')
    await narrowEvidence.getByText('运行过程的技术记录', { exact: true }).press('Enter')
    await expect(narrowEvidence.getByText('income-candidate-trace')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    await page.screenshot({ path: info.outputPath('attempt-evidence-390.png'), animations: 'disabled' })
    const sourceButton = narrowEvidence.getByRole('button', { name: /隔离财务摘要/ })
    await sourceButton.focus()
    await page.keyboard.press('Enter')
    source = page.getByRole('dialog', { name: '原文摘录' })
    await expect(source).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(sourceButton).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(income).toBeFocused()

    await page.goto(qualityPath.replace(project, project + '-private'))
    await expect(page.getByText('这条对比记录不存在或你没有访问权限。')).toBeVisible()
    const anonymous = await browser.newContext({ baseURL })
    try {
      const unverified = await anonymous.newPage()
      await unverified.goto(qualityPath)
      await expect(unverified.getByRole('link', { name: '验证身份' })).toBeVisible()
      await expect(unverified.getByText(pairTitle, { exact: true })).toHaveCount(0)
    } finally {
      await anonymous.close()
    }
    expect(network.some(result => result.status === 503)).toBeTruthy()
    expect(network.some(result => result.status === 200 && result.path.endsWith('/comparison'))).toBeTruthy()
    expect(pageErrors).toEqual([])
    expect(consoleErrors.every(message => /status of (403|404|503)/.test(message))).toBeTruthy()
  } finally {
    await context.close()
    await writeFile(info.outputPath('browser-observations.json'), JSON.stringify({
      desktopViewport: [1440, 900], narrowViewport: [390, 844], network, pageErrors, consoleErrors,
    }, null, 2))
  }
})

test('多条对比记录和长回答、原文不会挤坏右栏，窄屏仍能查阅', async ({ browser, baseURL }, info) => {
  test.skip(process.env.KEI_HUB_E2E_COMPARISON !== '1', '需要隔离数据库。')
  const operator = process.env.KEI_HUB_OPERATOR
  const password = process.env.KEI_HUB_OPERATOR_PASSWORD
  if (!baseURL || !operator || !password) throw new Error('缺少隔离浏览器身份。')
  const context = await browser.newContext({
    baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce',
    httpCredentials: { username: operator, password, origin: new URL(baseURL).origin },
  })
  const page = await context.newPage()
  const pageErrors: string[] = []
  const consoleErrors: string[] = []
  const measurements: Record<string, unknown> = {}
  page.on('pageerror', error => pageErrors.push(error.message))
  page.on('console', event => { if (event.type() === 'error') consoleErrors.push(event.text()) })

  async function measure(panel: Locator, label: string) {
    await page.evaluate(async () => { await document.fonts.ready })
    const result = await panel.evaluate(node => ({
      viewport: innerWidth, pageWidth: document.documentElement.scrollWidth,
      panelWidth: node.clientWidth, panelScrollWidth: node.scrollWidth,
      panelHeight: node.clientHeight, panelScrollHeight: node.scrollHeight,
    }))
    measurements[label] = result
    expect(result.pageWidth).toBeLessThanOrEqual(result.viewport)
    expect(result.panelScrollWidth).toBeLessThanOrEqual(result.panelWidth + 1)
    return result
  }

  try {
    await page.goto('/portal/catalog')
    await page.getByRole('link', { name: '验证身份' }).click()
    const title = '财报问答 · 长文和多道题'
    const token = 'TRACEENTRY0123456789'
    const sourceText = '这是一份用来核对版面的原文。\n' + token.repeat(120) + '\n原文结束。'
    const answer = '这是改动后的长回答。\n' + token.repeat(145) + '\n回答结束。'
    const source = { source_id: 'long-report', version_id: 'saved-copy', page: 27 }
    const suite: components['schemas']['SuiteDefinition'] = {
      title,
      rule: { id: 'amount-check', version_id: 'saved-rule',
        criteria: [{ id: 'amount', method: 'amount', condition: '把金额和原文换算成同一单位后再核对。' }] },
      sources: [{ ...source, title: '隔离财报原文 ' + token.repeat(5), text: sourceText,
        sha256: createHash('sha256').update(sourceText).digest('hex') }],
      cases: Array.from({ length: 32 }, (_, index) => ({
        id: 'question-' + index, input_text: index === 0 ? '首道收入题 ' + token.repeat(9) : '补充题 ' + index,
        expected: '120 万元', critical: index === 0, criterion_id: 'amount', source,
      })),
    }
    const stored = await context.request.put('/api/v1/projects/' + project + '/suites/long-read/versions/saved-set', { data: suite })
    expect(stored.status()).toBe(200)
    const first = randomUUID()
    const second = randomUUID()
    for (const id of [first, second]) {
      const response = await context.request.post(prefix, { data: {
        id, suite_id: 'long-read', suite_version_id: 'saved-set', agent_id: 'runner',
        baseline_version_id: 'v1', candidate_version_id: 'v2', as_of: '2026-11-29T12:00:00Z',
      } })
      expect(response.status()).toBe(201)
    }
    const caseId = suite.cases[0].id
    for (const [version, value] of [['v1', '120 万元'], ['v2', answer]]) {
      const output = await context.request.put(prefix + '/' + first + '/outputs/' + version + '/' + caseId + '/1', {
        data: { kind: 'answer', text: value, citation: source },
      })
      expect(output.status()).toBe(200)
    }

    const directory = '/portal/projects/' + project + '/experiments'
    const comparison = directory + '/' + first + '/quality'
    await page.goto(directory)
    const entries = page.getByRole('link', { name: new RegExp(title) })
    await expect(entries).toHaveCount(2)
    expect(new Set(await entries.allTextContents()).size).toBe(2)
    const entry = page.locator('[href="' + comparison + '"]')
    await expect(entry).toContainText(/第 [12] 条/)
    await expect(entry).not.toContainText(/saved-set|\bv[12]\b/)
    await entry.click()
    await expect(page.locator('.case-table tbody tr')).toHaveCount(32)
    const table = page.getByRole('table')
    await expect(table.getByRole('columnheader', { name: '改动前回答' })).toBeVisible()
    await expect(table.getByRole('columnheader', { name: '改动后回答' })).toBeVisible()
    await expect(page.getByRole('group', { name: '改动后通过 0 / 32' })).toBeVisible()
    await expect(page.getByRole('group', { name: '改动前通过 1 / 32' })).toBeVisible()
    const desktop = page.getByRole('complementary', { name: '单题详情' })
    await expect(desktop.getByText('回答结束。', { exact: false }).first()).toBeAttached()
    const desktopSize = await measure(desktop, 'comparison-1440')
    expect(desktopSize.panelScrollHeight).toBeGreaterThan(desktopSize.panelHeight)
    await page.screenshot({ path: info.outputPath('many-long-comparison-1440.png'), animations: 'disabled' })
    await desktop.focus()
    await page.keyboard.press('PageDown')
    await expect.poll(() => desktop.evaluate(node => node.scrollTop)).toBeGreaterThan(0)
    await desktop.getByRole('link', { name: '找原因并复测' }).click()
    const origin = page.getByRole('complementary', { name: '原始证据' })
    const step = page.getByRole('region', { name: '处理进度' })
    await expect(step.getByRole('button', { name: '开始找原因' })).toBeVisible()
    await expect(origin).toContainText('原文结束。')
    const originSize = await measure(origin, 'workflow-1440')
    expect(originSize.panelScrollHeight).toBeGreaterThan(originSize.panelHeight)
    await page.screenshot({ path: info.outputPath('many-long-workflow-1440.png'), animations: 'disabled' })

    await page.setViewportSize({ width: 390, height: 844 })
    const mobileSize = await measure(origin, 'workflow-390')
    expect(mobileSize.panelScrollHeight).toBeLessThanOrEqual(mobileSize.panelHeight + 1)
    expect((await origin.boundingBox())!.y).toBeGreaterThan((await step.boundingBox())!.y)
    await page.screenshot({ path: info.outputPath('many-long-workflow-390.png'), animations: 'disabled' })
    await page.getByRole('link', { name: '返回单题详情' }).press('Enter')
    const drawer = page.getByRole('dialog', { name: '单题详情' })
    await expect(drawer).toContainText('回答结束。')
    const drawerSize = await measure(drawer, 'comparison-390')
    expect(drawerSize.panelScrollHeight).toBeGreaterThan(drawerSize.panelHeight)
    await page.screenshot({ path: info.outputPath('many-long-drawer-390.png'), animations: 'disabled' })
    const sourceButton = drawer.getByRole('button', { name: /隔离财报原文/ })
    await sourceButton.press('Enter')
    const sourceModal = page.getByRole('dialog', { name: '原文摘录' })
    await expect(sourceModal.locator('.document-line')).toHaveText(sourceText)
    await measure(sourceModal, 'source-390')
    await page.screenshot({ path: info.outputPath('many-long-source-390.png'), animations: 'disabled' })
    await page.keyboard.press('Escape')
    await expect(sourceButton).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(drawer).toHaveCount(0)
    expect(pageErrors).toEqual([])
    expect(consoleErrors.every(message => /status of (401|403)/.test(message))).toBeTruthy()
  } finally {
    await context.close()
    await writeFile(info.outputPath('layout-observations.json'), JSON.stringify({
      measurements, pageErrors, consoleErrors,
    }, null, 2))
  }
})
