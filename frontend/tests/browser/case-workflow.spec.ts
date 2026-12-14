import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { promisify } from 'node:util'
import { expect, test } from '@playwright/test'
import type { components } from '../../src/api/generated'

const execute = promisify(execFile)
const project = 's2-comparison'
const experiment = '00000000-0000-4000-8000-000000000004'
const projectApi = `/api/v1/projects/${project}`
const workflowApi = `${projectApi}/experiments/${experiment}/cases/income/workflow`
const evidencePath = `/portal/projects/${project}/experiments/${experiment}/quality/income`
const workflowPath = evidencePath + '?repair=1'
const operator = process.env.KEI_HUB_OPERATOR
const password = process.env.KEI_HUB_OPERATOR_PASSWORD
type Workflow = components['schemas']['CaseWorkflow']
type Retest = components['schemas']['Retest']

test.use({ trace: 'off' })

test('真实退化题可登记和复测，失败重试、刷新与追加保留判定快照', async ({ browser, baseURL }, info) => {
  test.skip(process.env.KEI_HUB_E2E_CASE_WORKFLOW !== '1', '需要 S3.5 隔离数据库。')
  test.setTimeout(55000)
  if (!baseURL || !operator || !password) throw new Error('缺少隔离浏览器身份。')
  const context = await browser.newContext({
    baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce',
    httpCredentials: { username: operator, password, origin: new URL(baseURL).origin },
  })
  const network: { path: string; status: number }[] = []
  const records: Record<string, string> = {}
  const pageErrors: string[] = []
  const consoleErrors: string[] = []
  const page = await context.newPage()
  page.on('response', response => {
    const path = new URL(response.url()).pathname
    if (path.startsWith('/api/v1')) network.push({ path, status: response.status() })
  })
  page.on('pageerror', error => pageErrors.push(error.message))
  page.on('console', event => { if (event.type() === 'error') consoleErrors.push(event.text()) })
  async function readWorkflow(): Promise<Workflow> {
    const response = await context.request.get(workflowApi)
    expect(response.status()).toBe(200)
    return response.json()
  }

  try {
    await page.goto('/registry-access')
    await page.goto(evidencePath)
    const entry = page.getByRole('link', { name: '找原因并复测' })
    await entry.press('Enter')
    await expect(page.getByRole('heading', { name: '找原因并复测' })).toBeFocused()
    const step = page.getByRole('region', { name: '处理进度' })
    const origin = page.getByRole('complementary', { name: '原始证据' })
    await expect(origin).toContainText('本期收入为 120 万元。')
    await expect(origin.getByRole('link')).toHaveAttribute('href', evidencePath.replace('/income', ''))
    await expect(origin).toContainText('210')
    await expect(origin).toContainText('未通过')
    await page.route('**/diagnoses', route => route.fulfill({
      status: 409, json: { detail: '请选择当前退化的候选尝试' },
    }), { times: 1 })
    await step.getByRole('button', { name: '开始找原因' }).press('Enter')
    await expect(step.getByRole('alert')).toContainText('这次回答已更新，请刷新后查看还能否查找原因。')
    await page.screenshot({ path: info.outputPath('portal-cause-conflict-1440.png'), animations: 'disabled' })
    await step.getByRole('button', { name: '重试检查' }).press('Enter')
    await expect(step.getByRole('status')).toHaveText('已提交原因检查，正在排队。')
    const queued = (await readWorkflow()).diagnosis!
    expect(queued.state).toBe('queued')
    await page.reload()
    await expect(step.getByRole('status')).toHaveText('已提交原因检查，正在排队。')
    const worker = await execute(resolve('../backend/.venv/Scripts/python.exe'),
      ['-X', 'utf8', '-B', '-m', 'kei_hub.modules.run_worker'], { timeout: 15000, windowsHide: true })
    expect(worker.stdout.trim()).toBe(queued.id)
    await expect(step.getByRole('heading', { name: '登记问题' })).toBeFocused()
    await expect(origin).toContainText('发现有步骤运行失败')
    await expect(origin).toContainText('与原结果一致')
    await page.screenshot({ path: info.outputPath('portal-issue-1440.png'), animations: 'disabled' })

    await page.setViewportSize({ width: 390, height: 844 })
    await page.route(`**${projectApi}/issues`, route => route.fulfill({ status: 503, json: {} }), { times: 1 })
    const assignee = step.getByLabel('负责人')
    await assignee.selectOption('repair-owner')
    await step.getByRole('button', { name: '登记问题' }).press('Enter')
    await expect(step.getByRole('alert')).toContainText('登记问题失败')
    await expect(assignee).toHaveValue('repair-owner')
    await page.screenshot({ path: info.outputPath('portal-issue-recovery-390.png'), animations: 'disabled' })
    await step.getByRole('button', { name: '重试登记' }).press('Enter')
    await expect(step.getByRole('heading', { name: '建立复测' })).toBeFocused()
    const opened = (await readWorkflow()).issue!
    expect(opened.assignee).toBe('repair-owner')
    expect(opened.opened_by).toBe(operator)
    expect(opened.diagnosis.id).toBe(queued.id)
    expect(opened.id).not.toBe(queued.id)
    await page.reload()
    await expect(step.getByText('repair-owner')).toBeVisible()
    const version = step.getByLabel('用于复测的修复版本')
    const control = step.getByLabel('改动后已答对的另一道题')
    await expect(version.getByRole('option')).toHaveCount(2)
    await expect(control.locator('option[value="income"], option[value="profit"]')).toHaveCount(0)
    await expect(control.locator('option[value="expense"]')).toHaveText('本期支出是多少？')
    const repairLabel = '本地测试执行器 · 可本地试跑 · 隔离本地测试（第 3 条）'
    await version.selectOption({ label: repairLabel })
    await expect(version).toHaveValue('v3')
    await control.selectOption('citation')
    const prior = await (await context.request.get(`${projectApi}/experiments`)).json() as unknown[]
    let first: Retest | undefined
    const retests = `${projectApi}/issues/${opened.id}/retests`
    await page.route(`**${retests}`, async route => {
      const response = await route.fetch()
      if (response.ok()) first = await response.json()
      await route.abort('failed')
    }, { times: 1 })
    await step.getByRole('button', { name: '建立两题复测' }).press('Enter')
    await expect(step.getByRole('alert')).toContainText('建立复测失败')
    await expect(version).toHaveValue('v3')
    await expect(control).toHaveValue('citation')
    expect(first?.experiment_id).toBeTruthy()
    await step.getByRole('button', { name: '重试建立' }).press('Enter')
    await expect(step.getByRole('heading', { name: '发布判断' })).toBeFocused()
    const retest = (await readWorkflow()).retest!
    expect(retest).toEqual(first)
    expect(retest.experiment_id).not.toBe(experiment)
    const created = await (await context.request.get(`${projectApi}/experiments`)).json() as unknown[]
    expect(created).toHaveLength(prior.length + 1)
    await page.reload()
    await expect(step.getByRole('table', { name: '两题复测结果' }).getByRole('row')).toHaveCount(3)
    await expect(step.getByRole('status')).toContainText('待判断')
    await expect(step.getByRole('option', { name: '可采纳' })).toBeDisabled()

    async function openEditor(label: string) {
      const trigger = step.getByRole('button', { name: label })
      await expect(trigger).toBeEnabled()
      await trigger.press('Enter')
      await expect(step.getByRole('heading', { name: /填写.*结果/ })).toBeVisible()
    }
    async function answer(label: string, text: string) {
      await openEditor(label)
      const field = step.getByLabel('实际回答')
      await expect(field).toBeEnabled()
      await field.fill(text)
      await step.getByRole('button', { name: '保存结果' }).press('Enter')
    }
    await answer('填写原错题结果', '210 万元')
    await expect(step.getByRole('status')).toContainText('暂缓')
    await expect(step.getByRole('option', { name: '可采纳' })).toBeDisabled()
    await answer('填写原错题结果', '120 万元')
    await expect(step.getByRole('status')).toContainText('待判断')
    await openEditor('填写对照题结果')
    await step.getByLabel('结果类型').selectOption('timeout')
    await step.getByRole('button', { name: '保存结果' }).press('Enter')
    await expect(step.getByRole('table', { name: '两题复测结果' })).toContainText('超时')
    await openEditor('填写对照题结果')
    await step.getByLabel('实际回答').fill('财务摘要第 2 页')
    await step.getByLabel('回答引用了原文').check()
    await step.getByLabel('引用的资料和页码').selectOption({ label: '隔离财务摘要 · 第 2 页' })
    await step.getByRole('button', { name: '保存结果' }).press('Enter')
    await expect(step.getByRole('status')).toContainText('可采纳')
    await page.setViewportSize({ width: 360, height: 780 })
    await page.evaluate(() => window.scrollTo(0, 0))
    const logout = page.getByRole('button', { name: '退出登录' })
    await expect(logout).toBeVisible()
    const narrowLayout = await logout.evaluate(button => {
      const root = document.documentElement
      const { left, right } = button.getBoundingClientRect()
      return { width: innerWidth, clientWidth: root.clientWidth, scrollWidth: root.scrollWidth, left, right }
    })
    expect(narrowLayout.scrollWidth, JSON.stringify(narrowLayout)).toBeLessThanOrEqual(narrowLayout.clientWidth)
    expect(narrowLayout.left).toBeGreaterThanOrEqual(0)
    expect(narrowLayout.right).toBeLessThanOrEqual(narrowLayout.clientWidth)
    await logout.click({ trial: true })
    await page.setViewportSize({ width: 390, height: 844 })

    await step.getByLabel('发布判断').selectOption('adoptable')
    await step.getByLabel('判断依据').fill('冻结金额和来源页码均已核对')
    await step.getByRole('button', { name: '记录判断' }).press('Enter')
    await expect(step.getByRole('heading', { name: '判断已记录' })).toBeFocused()
    const saved = (await readWorkflow()).retest!
    expect(saved.decision?.operator).toBe(operator)
    expect(saved.decision?.reason).toBe('冻结金额和来源页码均已核对')
    const rewrite = await context.request.put(`${retests}/${saved.id}/decision`, {
      data: { choice: 'hold', reason: '复核已裁定记录的保护' },
    })
    expect(rewrite.status()).toBe(409)
    const conflict = await rewrite.json()
    expect(conflict.code).toBe('RETEST_ALREADY_DECIDED')
    expect(conflict.detail).toEqual(expect.any(String))
    Object.assign(records, { diagnosisId: queued.id, issueId: opened.id, retestIssueId: saved.issue_id,
      retestId: saved.id, decision: saved.decision!.choice, conflictCode: conflict.code })
    await expect(step.locator('time')).toHaveAttribute('datetime', saved.decision!.decided_at)
    expect(saved.results.wrong_case.repaired.attempt?.attempt).toBe(2)
    expect(saved.results.control_case.repaired.attempt?.attempt).toBe(2)
    await expect(step.getByRole('table', { name: '作出判断时的两题结果' })).toContainText('120 万元')
    await answer('为原错题追加结果', '210 万元')
    await expect(step.getByRole('table', { name: '最新尝试' })).toContainText('尝试 3')
    await expect(step.getByRole('status')).toContainText('可采纳')
    expect((await readWorkflow()).retest).toEqual(saved)

    await openEditor('为对照题追加结果')
    await step.getByLabel('实际回答').fill('引用另一份资料')
    await step.getByLabel('回答引用了原文').check()
    await step.getByLabel('引用的资料和页码').selectOption({ label: '手动填写其他引用' })
    await step.getByLabel('资料编号', { exact: true }).fill('other-report')
    await step.getByLabel('该资料的版本编号').fill('archived-copy')
    await step.getByLabel('页码', { exact: true }).fill('14')
    await step.getByRole('button', { name: '保存结果' }).press('Enter')
    await expect(step.getByRole('table', { name: '最新尝试' })).toContainText('引用了其他资料 · 第 14 页')
    expect((await readWorkflow()).retest).toEqual(saved)

    const newOutput = await context.request.put(`${projectApi}/experiments/${experiment}/outputs/v2/income/2`, {
      data: { kind: 'answer', text: '120 万元' },
    })
    expect(newOutput.status()).toBe(200)
    await page.getByRole('link', { name: '返回单题详情' }).press('Enter')
    await page.reload()
    const evidence = page.getByRole('dialog', { name: '单题详情' })
    await expect(evidence).toContainText('仍然通过')
    await evidence.getByRole('link', { name: '找原因并复测' }).press('Enter')
    await expect(origin).toContainText('查找原因时的回答')
    await expect(origin).toContainText('210')
    await expect(step.getByRole('heading', { name: '判断已记录' })).toBeVisible()
    await page.screenshot({ path: info.outputPath('portal-decision-390.png'), fullPage: true, animations: 'disabled' })
    const layout = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      overflowing: [...document.querySelectorAll('main *')]
        .filter(element => element.getBoundingClientRect().right > window.innerWidth + 1)
        .slice(0, 8).map(element => `${element.tagName}.${element.getAttribute('class') ?? ''}`),
    }))
    expect(layout.width, layout.overflowing.join(', ')).toBeLessThanOrEqual(390)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.screenshot({ path: info.outputPath('portal-decision-1440.png'), fullPage: true, animations: 'disabled' })
    expect(network.some(row => row.path === workflowApi && row.status === 200)).toBeTruthy()
    expect(network.some(row => row.path === `${projectApi}/issues` && row.status === 503)).toBeTruthy()
    expect(pageErrors).toEqual([])
    expect(consoleErrors.every(message => /status of (403|409|503)|ERR_FAILED/.test(message))).toBeTruthy()
  } finally {
    await context.close()
    await writeFile(info.outputPath('workflow-observations.json'), JSON.stringify({
      desktopViewport: [1440, 900], narrowViewport: [390, 844], records, network, pageErrors, consoleErrors,
    }, null, 2))
  }
})

test('空态无写入入口，未验证身份与跨项目流程不可见', async ({ browser, baseURL }, info) => {
  test.skip(process.env.KEI_HUB_E2E_CASE_WORKFLOW !== '1', '需要 S3.5 隔离数据库。')
  if (!baseURL || !operator || !password) throw new Error('缺少隔离浏览器身份。')
  const anonymous = await browser.newContext({ baseURL })
  const context = await browser.newContext({
    baseURL, viewport: { width: 390, height: 844 },
    httpCredentials: { username: operator, password, origin: new URL(baseURL).origin },
  })
  try {
    const unauthenticated = await anonymous.newPage()
    await unauthenticated.goto(workflowPath)
    await expect(unauthenticated.getByRole('link', { name: '前往登录工作台' })).toBeVisible()
    await expect(unauthenticated.getByText('原始证据', { exact: true })).toHaveCount(0)
    expect((await anonymous.request.get(workflowApi)).status()).toBe(401)
    const page = await context.newPage()
    await page.goto('/registry-access')
    await page.goto(workflowPath.replace('/income?', '/expense?'))
    await expect(page.getByText('这道题目前无需查找改错的原因。')).toBeVisible()
    await expect(page.getByRole('button', { name: '开始找原因' })).toHaveCount(0)
    await page.screenshot({ path: info.outputPath('portal-empty-390.png'), animations: 'disabled' })
    await page.goto(workflowPath.replace(project, project + '-private'))
    await expect(page.getByText('这条对比记录不存在或你没有访问权限。')).toBeVisible()
    expect((await context.request.get(workflowApi.replace(project, project + '-private'))).status()).toBe(404)
  } finally {
    await Promise.all([anonymous.close(), context.close()])
  }
})

test('同名与仅空白差异的对照题在下拉框中可分辨并选中预期编号', async ({ browser, baseURL }) => {
  test.skip(process.env.KEI_HUB_E2E_CASE_WORKFLOW !== '1', '需要 S3.5 隔离数据库。')
  if (!baseURL || !operator || !password) throw new Error('缺少隔离浏览器身份。')
  const context = await browser.newContext({
    baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce',
    httpCredentials: { username: operator, password, origin: new URL(baseURL).origin },
  })
  try {
    const page = await context.newPage()
    await page.goto('/registry-access')
    const sourceText = '本期支出为 30 万元，本期收入为 120 万元。'
    const source = { source_id: 'dup-controls-doc', version_id: 'v1', page: 1 }
    const controlCases = [
      { id: 'ctrl-exact-1', input_text: '核对 支出' },
      { id: 'ctrl-exact-2', input_text: '核对 支出' },
      { id: 'ctrl-spaces', input_text: '核对  支出' },
      { id: 'ctrl-newline', input_text: '核对\n支出' },
    ] as const
    const suite: components['schemas']['SuiteDefinition'] = {
      title: '财报问答 · 同名对照题消歧',
      rule: {
        id: 'dup-amount', version_id: 'v1',
        criteria: [{ id: 'amount', method: 'amount', condition: '把金额换算到同一单位后核对。' }],
      },
      sources: [{
        ...source, title: '消歧测试财报', text: sourceText,
        sha256: createHash('sha256').update(sourceText).digest('hex'),
      }],
      cases: [
        { id: 'income', input_text: '本期收入是多少？', expected: '120 万元', critical: true, criterion_id: 'amount', source },
        ...controlCases.map(item => ({
          id: item.id, input_text: item.input_text, expected: '30 万元', critical: false, criterion_id: 'amount', source,
        })),
      ],
    }
    expect((await context.request.put(`${projectApi}/suites/dup-controls/versions/v1`, { data: suite })).status()).toBe(200)
    const expId = randomUUID()
    expect((await context.request.post(`${projectApi}/experiments`, {
      data: {
        id: expId, suite_id: 'dup-controls', suite_version_id: 'v1', agent_id: 'runner',
        baseline_version_id: 'v1', candidate_version_id: 'v2', as_of: '2026-11-29T12:00:00Z',
      },
    })).status()).toBe(201)
    const expApi = `${projectApi}/experiments/${expId}`
    expect((await context.request.put(`${expApi}/outputs/v1/income/1`, { data: { kind: 'answer', text: '120 万元', citation: source } })).status()).toBe(200)
    expect((await context.request.put(`${expApi}/outputs/v2/income/1`, { data: { kind: 'answer', text: '210 万元', citation: source } })).status()).toBe(200)
    for (const item of controlCases) {
      for (const version of ['v1', 'v2']) {
        expect((await context.request.put(`${expApi}/outputs/${version}/${item.id}/1`, {
          data: { kind: 'answer', text: '30 万元', citation: source },
        })).status()).toBe(200)
      }
    }
    const diagRes = await context.request.post(`${projectApi}/diagnoses`, {
      data: { experiment_id: expId, version_id: 'v2', case_id: 'income', attempt: 1, max_rechecks: 1 },
    })
    expect(diagRes.status()).toBe(202)
    const diag = await diagRes.json() as { id: string }
    const worker = await execute(resolve('../backend/.venv/Scripts/python.exe'),
      ['-X', 'utf8', '-B', '-m', 'kei_hub.modules.run_worker'], { timeout: 15000, windowsHide: true })
    expect(worker.stdout.trim()).toBe(diag.id)
    expect((await context.request.post(`${projectApi}/issues`, {
      data: { diagnosis_id: diag.id, assignee: 'repair-owner' },
    })).status()).toBe(201)

    await page.goto(`/portal/projects/${project}/experiments/${expId}/quality/income?repair=1`)
    const step = page.getByRole('region', { name: '处理进度' })
    await expect(step.getByRole('heading', { name: '建立复测' })).toBeVisible()
    const control = step.getByLabel('改动后已答对的另一道题')
    const renderedLabels = await control.locator('option[value]:not([value=""])').evaluateAll(
      options => options.map(option => (option as HTMLOptionElement).label),
    )
    expect(renderedLabels).toEqual([
      '核对 支出（第 1 条）',
      '核对 支出（第 2 条）',
      '核对 支出（第 3 条）',
      '核对 支出（第 4 条）',
    ])
    await control.selectOption({ label: '核对 支出（第 3 条）' })
    await expect(control).toHaveValue('ctrl-spaces')
    await control.selectOption({ label: '核对 支出（第 4 条）' })
    await expect(control).toHaveValue('ctrl-newline')
    await step.getByLabel('用于复测的修复版本').selectOption('v3')
    await step.getByRole('button', { name: '建立两题复测' }).click()
    await expect(step.getByRole('heading', { name: '发布判断' })).toBeVisible()
    const wf = await (await context.request.get(`${expApi}/cases/income/workflow`)).json() as Workflow
    expect(wf.retest?.control_case_id).toBe('ctrl-newline')
  } finally {
    await context.close()
  }
})
