import { expect, test, type Page } from '@playwright/test'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

const fixturePath = process.env.KEI_B0711_FIXTURE
const secret = process.env.KEI_B0711_SECRET
const screenshotDir = process.env.KEI_B0711_SCREENSHOT_DIR
test.skip(!fixturePath || !secret, 'Requires the isolated B07.11 full-site fixture')

type FullSiteFixture = {
  project: string
  email: string
  runId: string
  runSha: string
  scenarioId: string
  calibrationId: string
  reviewItemId: string
  issueId: string
}

async function loadFixture(): Promise<FullSiteFixture> {
  return JSON.parse(await readFile(fixturePath!, 'utf8'))
}

async function snap(page: Page, name: string) {
  if (!screenshotDir) return
  await mkdir(screenshotDir, { recursive: true })
  await page.evaluate(async () => {
    window.scrollTo(0, 0)
    await document.fonts.ready
  })
  await page.screenshot({ path: join(screenshotDir, name), fullPage: true, animations: 'disabled' })
}

async function assertNoHorizontalOverflow(page: Page) {
  const diff = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(diff).toBeLessThanOrEqual(2)
}

test('B07.11 full-site journey: Home -> Auth -> P01-P15 on one build with bilingual, keyboard, reduced-motion, recovery & 360', async ({ page }) => {
  test.setTimeout(120_000)
  const f = await loadFixture()

  // 0. Home -> Auth -> Login
  await page.goto('/?lang=zh')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await snap(page, '01-home-1440.png')

  await page.goto('/login?lang=zh')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.getByLabel(/邮箱|账号/).fill(f.email)
  await page.getByLabel('密码', { exact: true }).fill(secret!)
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page).toHaveURL(/\/portal/)
  await page.goto(`/portal/projects/${f.project}/overview?lang=zh`)

  // 1. P01 Project Overview + Keyboard Ctrl+K workspace search + bilingual switch
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.locator('.workspace-sidebar')).toBeVisible()
  await snap(page, '02-p01-overview-1440.png')

  // Keyboard Ctrl+K opens global workspace search, Escape closes it
  await page.keyboard.press('Control+k')
  const searchDialog = page.getByRole('dialog', { name: '搜索工作空间' })
  await expect(searchDialog).toBeVisible()
  await searchDialog.getByRole('combobox').fill('项目设置')
  await expect(searchDialog.getByRole('option', { name: /项目设置/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(searchDialog).toHaveCount(0)

  // Formal language switcher (replaces legacy .p2-lang-btn)
  await page.locator('button.workspace-locale').click()
  await expect(page).toHaveURL(/lang=en/)
  await expect(page.locator('.workspace-sidebar')).toContainText('Overview')
  await page.locator('button.workspace-locale').click()
  await expect(page).toHaveURL(/lang=zh/)
  await expect(page.locator('.workspace-sidebar')).toContainText('项目总览')

  // 2. P03 Test Sets & P04 Test Set Detail
  await page.goto(`/portal/projects/${f.project}/sets?lang=zh`)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.goto(`/portal/projects/${f.project}/sets/finance/versions/v1?lang=zh`)
  await expect(page.getByRole('heading', { name: '本期收入是多少？' })).toBeVisible()
  await snap(page, '03-p03-p04-sets-1440.png')

  // 3. P05 Scenarios & Standards + P06 Assistants
  await page.goto(`/portal/projects/${f.project}/scenarios/${f.scenarioId}/versions/1?lang=zh`)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.goto(`/portal/projects/${f.project}/assistants?lang=zh`)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByText('v1').first()).toBeVisible()
  await snap(page, '04-p05-p06-resources-1440.png')

  // 4. P02 New Evaluation
  await page.goto(`/portal/projects/${f.project}/evaluations/new?lang=zh`)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await snap(page, '05-p02-new-eval-1440.png')

  // 5. P07 Evaluation Runs & P08 Run Evidence
  await page.goto(`/portal/projects/${f.project}/runs?lang=zh`)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await snap(page, '06-p07-runs-1440.png')
  await page.goto(`/portal/projects/${f.project}/runs/record/${f.runId}?lang=zh`)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.locator('code', { hasText: f.runId }).first()).toBeAttached()

  // 6. P09 Reports, P10 Diagnosis, P11 Comparisons
  await page.goto(`/portal/projects/${f.project}/reports?lang=zh`)
  await expect(page.getByRole('heading', { level: 1, name: '评测报告' })).toBeVisible()
  await expect(page.locator('.analysis-directory [data-slot="table"] tbody tr').first()).toBeVisible()
  await snap(page, '07-p09-p11-analysis-1440.png')

  await page.goto(`/portal/projects/${f.project}/diagnosis/${f.runId}/${f.runSha}?lang=zh`)
  await expect(page.getByRole('heading', { level: 1, name: '问题诊断' })).toBeVisible()

  await page.goto(`/portal/projects/${f.project}/comparisons?lang=zh`)
  await expect(page.getByRole('heading', { level: 1, name: '版本比较' })).toBeVisible()

  // 7. P12 Human Review & P13 Retest
  await page.goto(`/portal/projects/${f.project}/review?lang=zh&item=${f.reviewItemId}`)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.goto(`/portal/projects/${f.project}/retest?lang=zh&issue=${f.issueId}`)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await snap(page, '08-p12-p13-quality-1440.png')

  // 8. P14 Calibration (1440 + failure recovery + reduced motion + 360 loaded DOM check!)
  await page.goto(`/portal/projects/${f.project}/calibration/${f.calibrationId}?lang=zh`)
  await expect(page.getByRole('heading', { name: '校准集表现' })).toBeVisible()
  await expect(page.locator('.cal14-chip', { hasText: '留出已验证' }).first()).toBeVisible()
  await snap(page, '09-p14-calibration-1440.png')

  // Failure recovery check on P14
  await page.route(`**/api/v1/projects/${f.project}/calibrations`, route =>
    route.fulfill({ status: 503, json: { detail: 'B07.11 simulated error' } }), { times: 1 })
  await page.reload()
  await expect(page.getByRole('alert')).toContainText('B07.11 simulated error')
  await page.getByRole('button', { name: '重试读取' }).click()
  await expect(page.getByRole('heading', { name: '校准集表现' })).toBeVisible()

  // Reduced motion + 360px narrow screen on P14 (assert REAL loaded content before snap!)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto(`/portal/projects/${f.project}/calibration/${f.calibrationId}?lang=zh`)
  await expect(page.getByRole('heading', { name: '校准集表现' })).toBeVisible()
  await expect(page.locator('.cal14-chip', { hasText: '留出已验证' }).first()).toBeVisible()
  await assertNoHorizontalOverflow(page)
  await snap(page, '10-p14-calibration-360.png')

  // 9. P15 Project Settings (1440 save + reload persistence + 360 loaded DOM check!)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`/portal/projects/${f.project}/settings?lang=zh`)
  await expect(page.getByRole('heading', { name: '运行前检查' })).toBeVisible()
  await page.getByLabel('单次评测上限').fill('40')
  await page.getByLabel('项目月度上限').fill('800')
  await page.getByRole('button', { name: '保存设置', exact: true }).click()
  await expect(page.getByText(/已保存至数据库/)).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('单次评测上限')).toHaveValue('40')
  await expect(page.getByLabel('项目月度上限')).toHaveValue('800')
  await snap(page, '11-p15-settings-1440.png')

  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto(`/portal/projects/${f.project}/settings?lang=zh`)
  await expect(page.getByRole('heading', { name: '运行前检查' })).toBeVisible()
  await expect(page.getByLabel('项目月度上限')).toHaveValue('800')
  await assertNoHorizontalOverflow(page)
  await snap(page, '12-p15-settings-360.png')
})
