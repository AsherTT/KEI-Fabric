import { expect, test, type Page } from '@playwright/test'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

const fixturePath = process.env.KEI_B0710_FIXTURE
const secret = process.env.KEI_B0710_SECRET
const screenshotDir = process.env.KEI_B0710_SCREENSHOT_DIR
test.skip(!fixturePath || !secret, 'Requires the isolated B07.10 fixture')

type Fixture = {
  project: string
  emptyProject: string
  adminEmail: string
  memberEmail: string
  readonlyEmail: string
  reviewerEmail: string
  memberSubject: string
  calibrationId: string
  blindCalibrationId: string
  blindSampleId: string
}

async function loadFixture(): Promise<Fixture> {
  return JSON.parse(await readFile(fixturePath!, 'utf8'))
}

async function login(page: Page, email: string) {
  const response = await page.request.post('/api/v1/auth/login', {
    data: { email, password: secret },
  })
  expect(response.status()).toBe(200)
}

async function capture(page: Page, filename: string) {
  if (!screenshotDir) return
  await mkdir(screenshotDir, { recursive: true })
  await page.evaluate(async () => {
    window.scrollTo(0, 0)
    await document.fonts.ready
  })
  await page.screenshot({ path: join(screenshotDir, filename), fullPage: true, animations: 'disabled' })
}

test('P14 owner calibration overview, chart switch, comparison, failure recovery, bilingual & 360', async ({ page }) => {
  const f = await loadFixture()
  await login(page, f.adminEmail)

  // Real empty state on empty project
  await page.goto(`/portal/projects/${f.emptyProject}/calibration?lang=zh`)
  await expect(page.getByRole('heading', { level: 1, name: '评分器校准' })).toBeVisible()
  await expect(page.getByText(/当前项目暂无评分器校准记录/)).toBeVisible()

  // Full validated calibration on primary project (1440 desktop)
  await page.goto(`/portal/projects/${f.project}/calibration/${f.calibrationId}?lang=zh`)
  await expect(page.getByRole('heading', { level: 1, name: '评分器校准' })).toBeVisible()
  await expect(page.locator('.cal14-chip', { hasText: '留出已验证' }).first()).toBeVisible()
  await expect(page.getByRole('heading', { name: '校准集表现' })).toBeVisible()
  await capture(page, 'p14-calibration-desktop-1440.png')

  // Switch between 3D columns and solid pie chart
  await page.getByRole('button', { name: '饼图', exact: true }).click()
  await expect(page.locator('.cal14-pie')).toBeVisible()
  await page.getByRole('button', { name: '柱状图', exact: true }).click()
  await expect(page.locator('.cal14-bars')).toBeVisible()

  // Comparison view + Evidence modal
  await page.getByRole('group', { name: '校准视图' }).getByRole('button', { name: '判定对照', exact: true }).click()
  await expect(page.getByRole('heading', { name: '同一批回答，核对两版判定' })).toBeVisible()
  await page.locator('.cal14-table-row').first().click()
  await expect(page.getByRole('dialog', { name: '样本判定依据' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // Bilingual switch to English
  await page.getByRole('button', { name: 'Switch to English' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Calibration' })).toBeVisible()
  await page.getByRole('button', { name: 'Overview', exact: true }).click()

  // Failure recovery on reload
  await page.route(`**/api/v1/projects/${f.project}/calibrations`, route =>
    route.fulfill({ status: 503, json: { detail: 'Simulated outage' } }), { times: 1 })
  await page.reload()
  await expect(page.getByRole('alert')).toContainText('Simulated outage')
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByRole('heading', { name: 'Calibration set' })).toBeVisible()

  // 360 narrow screen without horizontal overflow (wait for loaded content, not just h1)
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto(`/portal/projects/${f.project}/calibration/${f.calibrationId}?lang=zh`)
  await expect(page.getByRole('heading', { name: '校准集表现' })).toBeVisible()
  await expect(page.locator('.cal14-chip', { hasText: '留出已验证' }).first()).toBeVisible()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(2)
  await capture(page, 'p14-calibration-mobile-360.png')
})

test('P14 blind reviewer sees zero machine verdicts and persists vote, readonly sees zero holdout', async ({ page }) => {
  const f = await loadFixture()

  // 1. Readonly project member: restricted reason shown, zero holdout leak
  await login(page, f.readonlyEmail)
  await page.goto(`/portal/projects/${f.project}/calibration/${f.calibrationId}?lang=zh`)
  await expect(page.getByText(/当前账号为只读成员/)).toBeVisible()
  await expect(page.getByText('无权查看留出明细')).toBeVisible()

  // 2. Non-member blind reviewer: discovers assigned study, zero machine verdict, submits vote & reads back
  await login(page, f.reviewerEmail)
  await page.goto(`/portal/projects/${f.project}/calibration/${f.blindCalibrationId}?lang=zh`)
  await expect(page.getByRole('heading', { level: 1, name: '专家盲评' })).toBeVisible()
  await expect(page.getByText('独立盲评账号 · 不展示机器判定')).toBeVisible()
  // Ensure no machine verdict leak strings exist in the blind view
  await expect(page.locator('.cal14-page')).not.toContainText('kei-scenario-score')
  await capture(page, 'p14-blind-review-desktop-1440.png')

  await page.getByRole('button', { name: '通过', exact: true }).click()
  await page.getByLabel('判定依据').fill('核对回答与步骤轨迹，金额与来源一致。')
  await page.getByRole('button', { name: '提交盲评', exact: true }).click()
  await expect(page.getByText(/已提交盲评/)).toBeVisible()

  // Reload and confirm persisted vote
  await page.reload()
  await expect(page.getByText(/已提交盲评/)).toBeVisible()
  await expect(page.getByText('核对回答与步骤轨迹，金额与来源一致。')).toBeVisible()
})

test('P15 admin settings persistence, independent budget, failure recovery, member role update & 360', async ({ page }) => {
  const f = await loadFixture()
  await login(page, f.adminEmail)
  await page.goto(`/portal/projects/${f.project}/settings?lang=zh`)
  await expect(page.getByRole('heading', { level: 1, name: '项目设置' })).toBeVisible()
  await expect(page.getByText('项目管理员').first()).toBeVisible()

  // Independent budget starts unset (not inferred from any plan!)
  await expect(page.getByLabel('单次评测上限')).toHaveValue('')
  await expect(page.getByLabel('项目月度上限')).toHaveValue('')

  // Fill independent budget caps
  await page.getByLabel('单次评测上限').fill('35')
  await page.getByLabel('项目月度上限').fill('600')

  // Simulate save failure: draft MUST be preserved, then retry succeeds
  await page.route(`**/api/v1/projects/${f.project}/settings`, route => {
    if (route.request().method() === 'PUT') {
      return route.fulfill({ status: 503, json: { detail: '暂时无法保存，请重试' } })
    }
    return route.continue()
  }, { times: 1 })
  await page.getByRole('button', { name: '保存设置', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('暂时无法保存')
  await expect(page.getByLabel('单次评测上限')).toHaveValue('35')
  await expect(page.getByLabel('项目月度上限')).toHaveValue('600')

  await page.getByRole('button', { name: '保存设置', exact: true }).click()
  await expect(page.getByText(/已保存至数据库/)).toBeVisible()
  await capture(page, 'p15-settings-desktop-1440.png')

  // Reload and verify real persistence
  await page.reload()
  await expect(page.getByLabel('单次评测上限')).toHaveValue('35')
  await expect(page.getByLabel('项目月度上限')).toHaveValue('600')

  // Change log modal shows persisted audit history
  await page.getByRole('button', { name: /变更记录/ }).click()
  await expect(page.getByRole('dialog', { name: '设置变更记录' })).toContainText('项目预算更新为')
  await page.keyboard.press('Escape')

  // Update collaborator role in Members category & verify readback
  await page.locator('[data-cat="members"]').click()
  const memberSelect = page.getByRole('combobox', { name: new RegExp(f.memberSubject) }).or(
    page.locator('select.ps15-select').nth(1),
  )
  await memberSelect.first().selectOption('readonly')
  await page.getByRole('button', { name: '更新角色', exact: true }).click()
  await expect(page.getByText(/角色更新为/)).toBeVisible()

  // Bilingual switch to English
  await page.getByRole('button', { name: 'Switch to English' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Project settings' })).toBeVisible()

  // 360 narrow screen: wait for loaded settings content before overflow check & focus return
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto(`/portal/projects/${f.project}/settings?lang=zh`)
  await expect(page.getByRole('heading', { name: '运行前检查' })).toBeVisible()
  await expect(page.getByLabel('项目月度上限')).toHaveValue('600')
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(2)
  await capture(page, 'p15-settings-mobile-360.png')

  await page.locator('[data-cat="trace"]').click()
  await page.getByRole('button', { name: '回到清单' }).click()
  await expect(page.locator('[data-cat="trace"]')).toBeFocused()
})

test('P15 readonly member sees explicit restricted reason and server rejects unauthorized writes with 403', async ({ page }) => {
  const f = await loadFixture()
  await login(page, f.readonlyEmail)
  await page.goto(`/portal/projects/${f.project}/settings?lang=zh`)
  await expect(page.getByRole('heading', { level: 1, name: '项目设置' })).toBeVisible()
  await expect(page.getByText(/当前成员角色为只读/)).toBeVisible()
  await expect(page.getByLabel('单次评测上限')).toBeDisabled()
  await capture(page, 'p15-settings-readonly-1440.png')

  // Direct API write attempt MUST return 403
  const putResp = await page.request.put(`/api/v1/projects/${f.project}/settings`, {
    data: {
      expected_revision: 1,
      connection_mode: 'paused',
      retrieval_policy: 'readonly_pinned',
      budget_currency: 'CNY',
      per_run_budget_cents: 100,
      monthly_budget_cents: 1000,
      trace_capture_mode: 'redacted_steps',
      trace_retention_days: 30,
      diagnostic_rule_replay: 'once',
    },
  })
  expect(putResp.status()).toBe(403)
  const roleResp = await page.request.put(`/api/v1/projects/${f.project}/members/${f.memberSubject}`, {
    data: { role: 'admin' },
  })
  expect(roleResp.status()).toBe(403)
})
