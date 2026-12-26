import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { promisify } from 'node:util'
import type { components } from '../src/api/generated'

const fixturePath = process.env.KEI_B07_REPORTS_FIXTURE
const password = process.env.KEI_HUB_OPERATOR_PASSWORD
const readerPassword = process.env.KEI_TEST_SETS_SECRET
test.skip(!fixturePath || !password || !readerPassword, 'Requires the dedicated reports fixture')

type Report = components['schemas']['FrozenScenarioReport']
type Comparison = components['schemas']['FrozenScenarioComparison']
type Fixture = {
  project: string; owner: string; original: Report; rejudge: Report[]; private: Report;
  blackbox: Report;
  comparison: Comparison; layout_comparison: Comparison; private_comparison: Comparison;
  roles: { curator: { email: string }; reader: { email: string } }
  childMarkers: Record<'materials' | 'baseline-answer' | 'candidate-answer', string>
}
type Runs = {
  project: string; assessment: string; batch: string; record: string;
  industry: { run: string; answer: string; sha256: string; report_sha256: string; report: string; revision: number;
    source: { source_id: string; version_id: string; page: number } }[]
}
type RepairFixture = {
  mixed: Comparison
  delivery: {
    project: string
    comparison: Comparison
    expected: Record<'degraded' | 'unpublished', { run: string; digest: string;
      attempt: components['schemas']['RunEvidence']; recorded: components['schemas']['RunEvidence'] }>
  }
  historical: { original: Report; revised: Report; unknown: Report; run: string; runSha: string; oldAnswer: string;
    delivered: string; early: string }
  deep: Record<'comparisons' | 'reports', { cursorsBefore200: string[]; pages: string[][] }>
  missing: { sha256: string }
}

async function fixture(): Promise<Fixture> { return JSON.parse(await readFile(fixturePath!, 'utf8')) }
async function repairFixture(): Promise<RepairFixture> {
  return JSON.parse(await readFile(process.env.KEI_B07_REPORTS_REPAIR_FIXTURE!, 'utf8'))
}
async function runs(): Promise<Runs> {
  return JSON.parse(await readFile(resolve(dirname(fixturePath!), 'runs-fixture.json'), 'utf8'))
}
async function login(page: Page, email: string, secret: string) {
  const response = await page.request.post('/api/v1/auth/login', { data: { email, password: secret } })
  expect(response.status()).toBe(200)
}
function projectPath(project: string, path: string) { return `/portal/projects/${project}/${path}` }
function reportPath(project: string, report: Report) {
  return projectPath(project, `reports/${report.snapshot.kind}/${report.snapshot.id}/${report.sha256}`)
}
function comparisonPath(project: string, comparison: Comparison, candidate = 'candidate-ok') {
  return projectPath(project, `comparisons/${comparison.snapshot.id}/${candidate}/${comparison.sha256}`)
}
async function shot(page: Page, info: TestInfo, name: string) {
  await page.evaluate(async () => { await document.fonts.ready })
  const geometry = await page.evaluate(() => ({ width: window.innerWidth, scrollWidth: document.documentElement.scrollWidth }))
  expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.width + 1)
  await page.screenshot({ path: info.outputPath(name + '.png'), fullPage: false, animations: 'disabled' })
}

test('P1-01 the report origin survives candidate selection and refresh', async ({ page }, info) => {
  const data = await fixture()
  await login(page, data.owner, password!)
  await page.goto(reportPath(data.project, data.original) + '?lang=en')
  await page.getByRole('link', { name: 'Related comparisons' }).click()
  const exact = page.locator('.analysis-directory li').filter({ hasText: data.comparison.snapshot.id })
  await expect(exact.getByRole('link')).toHaveText(['Compare with candidate-import'])
  await exact.getByRole('link').click()
  await expect(page.getByLabel('Candidate version')).toHaveAttribute('data-choice-value', 'candidate-import')
  await expect(page.getByLabel('Candidate version')).toHaveAttribute('data-choice-count', '1')
  await page.locator('.workspace-locale').click()
  await expect(page.getByLabel('候选版本')).toHaveAttribute('data-choice-count', '1')
  await page.locator('.workspace-locale').click()
  await page.reload()
  await expect(page.getByLabel('Candidate version')).toHaveAttribute('data-choice-count', '1')
  const address = new URL(page.url())
  address.pathname = address.pathname.replace('/candidate-import/', '/candidate-ok/')
  await shot(page, info, 'report-related-exact-candidate')
  await page.goBack()
  await expect(exact.getByRole('link')).toHaveText(['Compare with candidate-import'])
  await page.goto(address.href)
  await expect(page.getByText('The record is unavailable or access is denied.')).toBeVisible()
  await page.goto(comparisonPath(data.project, data.comparison) + '?lang=en')
  await expect(page.getByLabel('Candidate version')).toHaveAttribute('data-choice-count', '2')
})

for (const [lang, width] of [['en', 1440], ['zh', 1440], ['en', 360], ['zh', 360]] as const) {
  test(`P1-03 comparison with zero valid pairs and real changes ${lang} ${width}`, async ({ page }, info) => {
    const data = await fixture()
    const en = lang === 'en'
    await login(page, data.owner, password!)
    await page.setViewportSize({ width, height: width === 360 ? 780 : 900 })
    await page.goto(comparisonPath(data.project, data.comparison, 'candidate-import') + '?lang=' + lang)
    const summary = page.locator('.analysis-comparison-summary')
    await expect(summary).toContainText(en ? 'No comparable judged questions' : '暂无可比较的已判题')
    await expect(summary).not.toContainText(en ? 'Net change' : '通过数净变动')
    await expect(page.locator('.analysis-comparison-counts')).toContainText('0 / 1')
    await shot(page, info, `no-effective-pairs-${lang}-${width}`)
    if (!process.env.KEI_B07_REPORTS_REPAIR_FIXTURE) return
    const { mixed } = await repairFixture()
    await page.goto(comparisonPath(data.project, mixed, 'repair-after') + '?lang=' + lang)
    await expect(summary).toContainText(en ? '1 improved · 1 regressed · Net change 0' : '1 题改善 · 1 题退步 · 通过数净变动 0')
    const regression = page.locator('path[data-flow="passed:failed"]')
    const improvement = page.locator('path[data-flow="failed:passed"]')
    await expect(regression).toHaveCount(1)
    await expect(improvement).toHaveCount(1)
    expect(await regression.evaluate(node => getComputedStyle(node).stroke)).not.toBe(await improvement.evaluate(node => getComputedStyle(node).stroke))
    await shot(page, info, `real-paired-changes-${lang}-${width}`)
    await regression.focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('.analysis-compare-question')).toHaveCount(1)
    await expect(page.locator('.analysis-compare-question')).toContainText('income')
    const answer = page.getByRole('button', { name: en ? 'Read this side’s answer' : '核对该侧原答' })
    await answer.first().click()
    await answer.last().click()
    await expect(page.locator('.analysis-compared-answer').first()).toContainText('120 万元')
    await expect(page.locator('.analysis-compared-answer').last()).toContainText('80 万元')
    await page.getByRole('button', { name: en ? 'Comparison overview' : '比较概览', exact: true }).click()
    await page.getByRole('link', { name: en ? 'Candidate report' : '候选侧报告', exact: true }).click()
    const priority = page.locator('.analysis-row[data-question="income"]')
    await expect(priority).toContainText(en ? /regression/i : /退步/)
    await expect(page.getByText('repair-before → repair-after')).toBeVisible()
    await shot(page, info, `candidate-priority-${lang}-${width}`)
    await page.getByRole('link', { name: en ? 'Back to comparison' : '返回版本比较', exact: true }).click()
    await page.getByRole('link', { name: en ? 'Baseline report' : '基线侧报告', exact: true }).click()
    await expect(page.locator('.analysis-row[data-question="income"]')).toHaveCount(0)
    await expect(page.getByText('repair-before → repair-after')).toBeVisible()
    await page.getByLabel(en ? 'Candidate version' : '候选版本').click()
    await page.getByRole('menuitem', { name: 'repair-stable', exact: true }).click()
    await expect(page.locator('.analysis-row')).not.toContainText(en ? /regression/i : /退步/)
  })
}

test('P11 separates the actual delivery from a cited model output on a failed attempt', async ({ page }, info) => {
  const data = await fixture()
  const { delivery } = await repairFixture()
  await login(page, data.owner, password!)
  for (const label of ['degraded', 'unpublished'] as const) {
    const expected = delivery.expected[label]
    await page.goto(comparisonPath(delivery.project, delivery.comparison, label) + '?lang=en&view=questions&q=income')
    const side = page.getByRole('region', { name: 'Candidate', exact: true }).first()
    await side.getByRole('button', { name: 'Read this side’s answer' }).click()
    const card = side.locator('.analysis-compared-answer')
    await expect(card).toContainText(expected.attempt.answer!.text)
    await card.scrollIntoViewIfNeeded()
    await shot(page, info, `p11-${label}-answer`)
    if (expected.recorded.delivered_output) {
      await expect(card.getByText(expected.recorded.delivered_output, { exact: true })).toBeVisible()
    } else {
      await expect(card.getByText('No recorded delivery', { exact: true })).toBeVisible()
    }
    const output = card.getByRole('region', { name: 'Undelivered model output' })
    await expect(output).toContainText(expected.attempt.answer!.text)
    expect(await card.locator('details').count()).toBe(1)
    await output.locator('summary').click()
    const citation = expected.attempt.answer!.citation!
    const pageSource = expected.attempt.references.find(source =>
      source.source_id === citation.source_id && source.version_id === citation.version_id && source.page === citation.page)!
    await expect(output.locator('blockquote')).toHaveText(pageSource.text)
    await expect(card.getByText('No verified delivery citation')).toHaveCount(label === 'degraded' ? 1 : 0)
    await shot(page, info, `p11-${label}-model-citation`)
    const diagnosis = side.getByRole('link', { name: 'Open diagnosis' })
    await diagnosis.click()
    await expect(page).toHaveURL(new RegExp(expected.run + '/' + expected.digest))
    await page.getByRole('link', { name: 'Back to comparison' }).click()
    await expect(diagnosis).toBeFocused()
    await expect(page.getByLabel('Candidate version')).toHaveAttribute('data-choice-value', label)
  }
  for (const [label, gap] of [
    ['missing-page', 'No retained excerpt for this page'], ['uncited', 'No verified delivery citation'],
  ]) {
    await page.goto(comparisonPath(delivery.project, delivery.comparison, label) + '?lang=en&view=questions&q=income')
    const side = page.getByRole('region', { name: 'Candidate', exact: true }).first()
    await side.getByRole('button', { name: 'Read this side’s answer' }).click()
    const actual = side.getByRole('region', { name: 'Delivered answer' })
    await expect(actual.getByText('120 万元', { exact: true })).toBeVisible()
    await expect(actual).toContainText(gap)
    await expect(actual).not.toContainText('合成运行摘要')
    await expect(actual.locator('blockquote')).toHaveCount(0)
    await shot(page, info, `p11-old-delivery-${label}`)
  }
})

for (const lang of ['en', 'zh'] as const) {
  test(`P11 flow endpoint sizes, layers and counts at four widths ${lang}`, async ({ page }, info) => {
    const data = await fixture()
    const { mixed } = await repairFixture()
    await login(page, data.owner, password!)
    for (const [width, height, minimum] of [[360, 780, 12], [1366, 768, 13], [1440, 900, 13], [1920, 1080, 14]]) {
      await page.setViewportSize({ width, height })
      await page.goto(comparisonPath(data.project, mixed, 'repair-after') + '?lang=' + lang)
      const flow = page.locator('.analysis-flow')
      await flow.scrollIntoViewIfNeeded()
      await page.evaluate(async () => { await document.fonts.ready })
      const measured = await flow.evaluate(node => {
        const labels = [...node.querySelectorAll('svg text, .analysis-flow-endpoint')].map(label => {
          const css = getComputedStyle(label)
          const range = document.createRange()
          range.selectNodeContents(label)
          const box = label.getBoundingClientRect()
          return { label: label.textContent?.trim(), side: label.parentElement?.dataset.side,
            px: parseFloat(css.fontSize) * (label instanceof SVGTextElement ? label.getScreenCTM()!.d : 1),
            box: box.toJSON(), lines: Array.from(range.getClientRects(), line => line.toJSON()),
            count: Number(label.querySelector('strong')?.textContent ?? label.textContent?.match(/\d+/)?.[0]) }
        })
        return { labels, diagram: node.getBoundingClientRect().toJSON(), viewport: document.documentElement.scrollWidth,
          bands: [...node.querySelectorAll('path[data-flow]')].map(path => ({ key: path.getAttribute('data-flow'),
            width: Number(path.getAttribute('stroke-width')) })),
          nodes: [...node.querySelectorAll('svg rect')].map(rect => Number(rect.getAttribute('height'))) }
      })
      await info.attach(`flow-geometry-${lang}-${width}`, { body: JSON.stringify(measured), contentType: 'application/json' })
      if (width === 360 || width === 1440) await shot(page, info, `p11-flow-${lang}-${width}`)
      expect(measured.labels).toHaveLength(6)
      expect(measured.viewport).toBeLessThanOrEqual(width + 1)
      expect(Math.min(...measured.labels.map(label => label.px))).toBeGreaterThanOrEqual(minimum)
      for (const side of ['left', 'right']) {
        const positions = measured.labels.filter(label => label.side === side)
        expect(positions.map(label => label.count)).toEqual([1, 1, 0])
        for (const [i, label] of positions.entries()) {
          expect(label.box.top).toBeGreaterThanOrEqual(measured.diagram.top)
          expect(label.box.bottom).toBeLessThanOrEqual(measured.diagram.bottom)
          for (const line of label.lines) {
            expect(line.left).toBeGreaterThanOrEqual(label.box.left - 1)
            expect(line.right).toBeLessThanOrEqual(label.box.right + 1)
          }
          if (i) expect(label.box.top).toBeGreaterThanOrEqual(positions[i - 1].box.bottom + 3)
        }
      }
      expect(measured.bands.map(band => band.width)).toEqual([75, 75])
      expect(measured.nodes).toEqual([75, 75, 75, 75, 0, 0])
    }
  })
}

test.describe('P11 touch flows', () => {
  test.use({ hasTouch: true, viewport: { width: 360, height: 780 } })
  test('the actual regression and improvement strokes open only their own answers', async ({ page }, info) => {
    const data = await fixture()
    const { mixed } = await repairFixture()
    await login(page, data.owner, password!)
    const path = comparisonPath(data.project, mixed, 'repair-after') + '?lang=en'
    await page.goto(path)
    for (const [key, id, label, before, after] of [
      ['passed:failed', 'income', 'Regressed', '120 万元', '80 万元'],
      ['failed:passed', 'income-alt', 'Improved', '80 万元', '120 万元'],
    ] as const) {
      const band = page.locator(`path[data-flow="${key}"]`)
      await page.locator('.analysis-flow-diagram').scrollIntoViewIfNeeded()
      const { x, y, hit } = await band.evaluate(node => {
        const path = node as SVGPathElement
        const point = path.getPointAtLength(path.getTotalLength() * 0.15).matrixTransform(path.getScreenCTM()!)
        return { x: point.x, y: point.y, hit: document.elementFromPoint(point.x, point.y) === path }
      })
      expect(hit).toBe(true)
      await page.touchscreen.tap(x, y)
      const row = page.locator('.analysis-compare-question')
      await expect(row.getByRole('heading', { name: id, exact: true })).toBeVisible()
      await expect(row).toHaveCount(1)
      for (const [side, amount] of [['Baseline', before], ['Candidate', after]] as const) {
        const panel = row.getByRole('region', { name: side, exact: true })
        await panel.getByRole('button', { name: 'Read this side’s answer' }).tap()
        const delivery = panel.getByRole('region', { name: 'Delivered answer' })
        await expect(delivery.getByText(amount, { exact: true })).toBeVisible()
        await delivery.locator('summary').tap()
        await expect(delivery.locator('blockquote')).toContainText('120 万元')
      }
      const diagnosis = row.getByRole('region', { name: 'Candidate', exact: true }).getByRole('link', { name: 'Open diagnosis' })
      await diagnosis.tap()
      await page.getByRole('link', { name: 'Back to comparison' }).tap()
      await expect(diagnosis).toBeFocused()
      await expect(page).toHaveURL(new RegExp(`status=${encodeURIComponent(key)}`))
      await expect(page.getByLabel('Candidate version')).toHaveAttribute('data-choice-value', 'repair-after')
      await page.getByRole('button', { name: 'Comparison overview' }).tap()
      await expect(page.locator('.analysis-legend').getByRole('button', { name: `${label} 1`, exact: true })).toHaveAttribute('aria-pressed', 'true')
      await expect(band).toHaveAttribute('aria-pressed', 'true')
      await shot(page, info, `p11-touch-${label.toLowerCase()}`)
    }
  })
})

test('P11 controlled display preserves the fixed C2 vector, zero flows and a one-in-twenty band', async ({ page }, info) => {
  const data = await fixture()
  const { mixed } = await repairFixture()
  await login(page, data.owner, password!)
  await page.setViewportSize({ width: 360, height: 780 })
  const path = comparisonPath(data.project, mixed, 'repair-after') + '?lang=en'
  const plain = [
    ['A', 'effective', 'passed', 'passed'], ['B', 'effective', 'failed', 'passed'],
    ['C', 'effective', 'passed', 'failed'], ['D', 'effective', 'failed', 'failed'],
    ['E', 'pending', 'passed', 'pending'], ['F', 'pending', 'pending', 'failed'], ['G', 'pending', 'pending', 'pending'],
    ['H', 'unpaired', 'passed', null], ['J', 'different', 'passed', 'passed'], ['K', 'missing', 'passed', null],
  ]
  const thin = [...Array.from({ length: 19 }, (_, i) => [`pass-${i}`, 'effective', 'passed', 'passed']),
    ['last', 'pending', 'pending', 'pending']]
  let samples = plain
  await page.route(`**/overview/analysis/comparisons/${mixed.snapshot.id}/repair-after?**`, async route => {
    const response = await route.fetch()
    expect(response.status()).toBe(200)
    const original = await response.json() as components['schemas']['ComparisonDetail']
    const pairs = samples.map(([case_id, state, baseline_result, candidate_result]) => ({
      case_id, state, baseline_result, candidate_result, critical: case_id === 'C', differences: [],
    }))
    const withCases = (side: typeof original.baseline) => ({
      ...side, cases: pairs.map(pair => ({ ...side.cases[0], case_id: pair.case_id })),
    })
    await route.fulfill({ response, json: { ...original, pairs, baseline: withCases(original.baseline), candidate: withCases(original.candidate) } })
  })
  await page.goto(path)
  const flow = page.locator('.analysis-flow')
  const counts = (side: string) => flow.locator(`[data-side="${side}"] strong`)
  await expect(counts('left')).toHaveText(['3', '2', '2'])
  await expect(counts('right')).toHaveText(['2', '3', '2'])
  await expect(flow.locator('path[data-flow]')).toHaveCount(7)
  await flow.getByRole('button', { name: 'Pending review → Failed 1', exact: true }).last().click()
  await expect(page.locator('.analysis-compare-question h3')).toHaveText(['F'])
  samples = [plain[4]]
  await page.goto(path)
  await expect(page.locator('.analysis-comparison-summary')).toContainText('No comparable judged questions')
  await expect(flow.locator('path[data-flow]')).toHaveCount(1)
  await expect(counts('right')).toHaveText(['0', '0', '1'])
  samples = []
  await page.goto(path)
  await expect(page.getByText('No verified result transitions.')).toBeVisible()
  await expect(flow.locator('path[data-flow]')).toHaveCount(0)
  samples = thin
  await page.goto(path)
  await expect(counts('left')).toHaveText(['19', '0', '1'])
  await expect(counts('right')).toHaveText(['19', '0', '1'])
  const thinBand = flow.locator('path[data-flow="pending:pending"]')
  await expect(thinBand).toHaveAttribute('stroke-width', '7.5')
  await expect(flow.locator('path[data-flow="passed:passed"]')).toHaveAttribute('stroke-width', '142.5')
  const endpoints = flow.locator('.analysis-flow-endpoint')
  expect(await endpoints.evaluateAll(nodes => nodes.every(node => {
    const next = node.nextElementSibling?.getBoundingClientRect()
    return !next || next.top > node.getBoundingClientRect().bottom + 3
  }))).toBe(true)
  await flow.scrollIntoViewIfNeeded()
  await shot(page, info, 'p11-controlled-thin-band-360')
  await thinBand.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.analysis-compare-question h3')).toHaveText(['last'])
})

test('P1-02 saved basis and current delivery retain their own attempt and report identity', async ({ page }, info) => {
  test.skip(!process.env.KEI_B07_REPORTS_REPAIR_FIXTURE, 'Requires legal synthetic historical snapshots')
  const data = await fixture()
  const { historical } = await repairFixture()
  await login(page, data.owner, password!)
  const address = (report: Report) => projectPath(data.project, `diagnosis/${historical.run}/${historical.runSha}?` +
    new URLSearchParams({ lang: 'en', report_kind: report.snapshot.kind, report_id: report.snapshot.id,
      report_digest: report.sha256, criterion: 'amount' }))
  await page.goto(address(historical.original))
  await expect(page.getByRole('heading', { name: 'Answer used for the original judgment' })).toBeVisible()
  await page.getByRole('button', { name: 'Answer comparison' }).click()
  await expect(page.locator('.analysis-compare-sides').first()).toContainText(historical.delivered)
  await expect(page.locator('[aria-label="Saved judgment evidence"]')).toContainText(historical.oldAnswer)
  await page.getByRole('button', { name: 'Verdict evidence' }).click()
  const dialog = page.getByRole('dialog', { name: 'Verdict evidence' })
  await expect(dialog).toContainText(historical.original.sha256)
  await expect(dialog).toContainText(historical.early)
  await shot(page, info, 'separate-original-judgment-source')
  await page.keyboard.press('Escape')
  await page.getByLabel('Attempt', { exact: true }).selectOption('1')
  await expect(page.locator('[aria-label="Saved judgment evidence"]')).toContainText(historical.oldAnswer)
  await expect(page.getByRole('link', { name: 'Back to report' })).toHaveAttribute('href', new RegExp(historical.original.sha256))
  await page.goto(address(historical.revised))
  await page.getByRole('button', { name: 'Verdict evidence' }).click()
  await expect(dialog).toContainText(historical.revised.sha256)
  await page.keyboard.press('Escape')
  await page.goto(address(historical.unknown))
  await expect(page.getByText('The answer step used in this saved judgment cannot be verified.')).toBeVisible()
})

for (const kind of ['reports', 'comparisons'] as const) {
  test(`P2-01 ${kind} moves past page 202 with one URL cursor`, async ({ page }, info) => {
    test.skip(!process.env.KEI_B07_REPORTS_REPAIR_FIXTURE, 'Requires deep synthetic directories')
    const data = await fixture()
    const { deep } = await repairFixture()
    await login(page, data.owner, password!)
    const { cursorsBefore200, pages } = deep[kind]
    const path = projectPath(data.project, kind)
    await page.goto(path + '?' + new URLSearchParams({ lang: 'en', cursor: cursorsBefore200.at(-1)! }))
    for (let index = 0; index < pages.length; index++) {
      await expect(page.locator('.analysis-directory li code')).toHaveText(pages[index])
      if (index < pages.length - 1) await page.getByRole('button', { name: 'Next', exact: true }).click()
    }
    expect(new URL(page.url()).searchParams.getAll('cursor')).toHaveLength(1)
    await page.reload()
    await expect(page.locator('.analysis-directory li code')).toHaveText(pages[3])
    await page.getByRole('button', { name: 'Previous', exact: true }).click()
    await expect(page.locator('.analysis-directory li code')).toHaveText(pages[2])
    await page.goBack()
    await expect(page.locator('.analysis-directory li code')).toHaveText(pages[3])
    await shot(page, info, `${kind}-deep-page-203`)
  })
}

for (const [lang, width] of [['en', 1440], ['zh', 1440], ['en', 360], ['zh', 360]] as const) {
  test(`P2-02 selected receipt gap and unavailable dependency ${lang} ${width}`, async ({ page }, info) => {
    test.skip(!process.env.KEI_B07_REPORTS_REPAIR_FIXTURE, 'Requires a retained run with an incomplete execution path')
    const initial = await fixture()
    const { missing } = await repairFixture()
    const en = lang === 'en'
    await login(page, initial.owner, password!)
    await page.setViewportSize({ width, height: width === 360 ? 780 : 900 })
    await page.goto(projectPath(initial.project, `diagnosis/repair-receipt-gap/${missing.sha256}?lang=${lang}`))
    const step = page.locator('[data-diagnosis-step="reply"]')
    if (width === 360) {
      await step.scrollIntoViewIfNeeded()
      const box = await step.boundingBox()
      expect(box).not.toBeNull()
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart',
        touchPoints: [{ x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 }] })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await cdp.detach()
    } else {
      await step.focus()
      await page.keyboard.press('Enter')
    }
    await expect(step).toHaveAttribute('aria-pressed', 'true')
    await expect(step).toContainText(en ? 'Receipt unavailable' : '缺少可核回执')
    expect(await step.evaluate(node => [getComputedStyle(node).borderTopStyle, getComputedStyle(node).borderTopColor]))
      .toEqual(['dashed', 'rgb(137, 85, 20)'])
    const unavailable = page.getByText(en ? 'Upstream step unavailable · not-captured' : '上游步骤未收录 · not-captured')
    await expect(unavailable).toBeVisible()
    await expect(page.getByRole('button', { name: /not-captured/ })).toHaveCount(0)
    await shot(page, info, `receipt-gap-${lang}-${width}`)
    const materials = page.getByRole('button', { name: en ? 'Material evidence' : '材料流转' })
    await materials.click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(materials).toBeFocused()
    await page.locator('.workspace-locale').click()
    await expect(step).toHaveAttribute('aria-pressed', 'true')
    await expect(step).toContainText(en ? '缺少可核回执' : 'Receipt unavailable')
  })
}

test('R1 R2 R3 saved versions, exact source, chart views and retry', async ({ page }, info) => {
  const data = await fixture()
  await login(page, data.owner, password!)
  const writes: string[] = []
  page.on('request', request => {
    if (request.url().includes('/api/v1/') && request.method() !== 'GET') writes.push(new URL(request.url()).pathname)
  })
  await page.goto(projectPath(data.project, 'overview?lang=en'))
  await page.getByRole('link', { name: 'Report', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Evaluation reports', exact: true })).toBeVisible()
  const entry = page.locator(`#report-entry-${data.original.snapshot.id}`)
  await expect(entry).toContainText('Saved original verdict')
  await entry.click()
  await expect(page.locator('.analysis-metric strong')).toHaveText('100.0%')
  await shot(page, info, 'p09-bars-en-1440')
  await page.getByRole('button', { name: 'Pie', exact: true }).click()
  await expect(page.getByRole('img', { name: 'Passed 1', exact: true })).toBeVisible()
  await shot(page, info, 'p09-pie-en-1440')
  await page.getByRole('button', { name: 'Decided 1', exact: true }).click()
  await expect(page.locator('.analysis-metric')).toContainText('1 / 1 questions')
  await page.getByRole('button', { name: 'Question results', exact: true }).click()
  await page.getByRole('button', { name: /income Passed/ }).click()
  await expect(page.getByRole('link', { name: 'Open diagnosis' })).toBeVisible()
  await page.getByRole('searchbox').fill('absent-query')
  await page.getByRole('searchbox').press('Enter')
  await expect(page.getByText('No questions match these filters.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open diagnosis' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Report information' }).click()
  await page.getByRole('link', { name: 'Browse saved versions' }).click()
  await expect(page.locator('.analysis-directory > li')).toHaveCount(3)
  for (const version of data.rejudge) {
    const row = page.locator(`#report-entry-${version.snapshot.id}`)
    await expect(row).toContainText('Saved rejudgment')
  }
  await page.locator(`#report-entry-${data.rejudge[0].snapshot.id}`).click()
  await expect(page.getByText('Saved rejudgment', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Report information' }).click()
  await page.getByRole('link', { name: /Linked saved original/ }).click()
  await expect(page).toHaveURL(new RegExp(data.original.sha256))
  await page.getByRole('button', { name: 'Report information' }).click()
  await page.getByRole('link', { name: 'Check rules on read' }).click()
  await expect(page.getByText('Rules checked on read', { exact: true })).toBeVisible()

  let first = true
  await page.route('**/overview/analysis/reports/import/**', async route => {
    if (!first) return route.continue()
    first = false
    await route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"synthetic offline"}' })
  })
  await page.goto(reportPath(data.project, data.original) + '?lang=en')
  await expect(page.getByText('Unable to read right now.')).toBeVisible()
  await shot(page, info, 'p09-read-failed')
  await page.getByRole('button', { name: 'Retry read' }).click()
  await expect(page.locator('.analysis-metric strong')).toHaveText('100.0%')
  await shot(page, info, 'p09-read-recovered')
  expect(writes).toEqual([])
})

test('D1 D2 D4 exact retry evidence, tabs, material dialog and cancel', async ({ page }, info) => {
  const data = await fixture()
  const run = await runs()
  await login(page, data.owner, password!)
  const path = projectPath(run.project, `runs/trial/${run.assessment}/${run.batch}/rounds/1/attempts/2?lang=en`)
  await page.goto(path)
  await page.getByRole('link', { name: 'View evaluation report' }).click()
  await expect(page.getByText('Rules checked on read', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Question results' }).click()
  await page.locator('.analysis-question').first().click()
  await page.getByRole('link', { name: 'Open diagnosis' }).click()
  await expect(page.getByRole('heading', { name: 'Issue diagnosis', exact: true })).toBeVisible()
  await expect(page.getByLabel('Attempt', { exact: true })).toHaveValue('2')
  await shot(page, info, 'p10-path-en-1440')
  const chosen = page.locator('[data-diagnosis-step]').last()
  await chosen.click()
  const name = await chosen.getAttribute('data-diagnosis-step')
  expect(name).toBeTruthy()
  await page.getByRole('button', { name: 'Timings', exact: true }).click()
  await expect(page.getByLabel('Step timeline')).toBeVisible()
  await page.getByRole('button', { name: 'Usage and fees', exact: true }).click()
  await expect(page.locator('.analysis-fees')).toContainText('12000')
  await page.getByRole('button', { name: 'Execution path', exact: true }).click()
  await expect(page.locator(`[data-diagnosis-step="${name}"]`)).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Answer comparison', exact: true }).click()
  await expect(page.getByText('120 万元', { exact: true })).toBeVisible()
  await expect(page.getByText(/kei-single-run-v1\./)).toBeVisible()
  const material = page.getByRole('button', { name: 'Material evidence', exact: true })
  await material.click()
  await expect(page.getByRole('dialog', { name: 'Source excerpts' })).toContainText('Frozen reference excerpts')
  await shot(page, info, 'p10-source-en-1440')
  await page.keyboard.press('Escape')
  await expect(material).toBeFocused()
  await page.getByRole('button', { name: 'Prepare verification' }).click()
  await expect(page.getByRole('dialog')).toContainText('Nothing submitted or executed.')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('button', { name: 'Prepare verification' })).toBeFocused()
  await page.getByLabel('Attempt', { exact: true }).selectOption('1')
  await expect(page.getByLabel('Attempt', { exact: true })).toHaveValue('1')
  await expect(page.getByText('120 万元', { exact: true })).toHaveCount(0)
  await page.getByRole('link', { name: 'Back to report', exact: true }).click()
  await expect(page.getByRole('link', { name: 'Open diagnosis' })).toBeFocused()
})

for (const language of ['en', 'zh']) {
  test(`C1 C2 C3 and corresponding report at 360px ${language}`, async ({ page }, info) => {
    const data = await fixture()
    const en = language === 'en'
    await login(page, data.owner, password!)
    await page.setViewportSize({ width: 360, height: 780 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(comparisonPath(data.project, data.comparison) + '?lang=' + language)
    await expect(page.locator('.analysis-comparison-counts')).toContainText('1 / 1')
    await shot(page, info, `p11-overview-${language}-360`)
    const flow = page.locator('path[data-flow="passed:passed"]')
    await flow.focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('.analysis-compare-question')).toHaveCount(1)
    await shot(page, info, `p11-questions-${language}-360`)
    await page.getByRole('button', { name: en ? 'Read this side’s answer' : '核对该侧原答' }).first().click()
    await expect(page.locator('.analysis-compared-answer')).toContainText('120 万元')
    await page.locator('#compare-diagnosis-candidate-income-1').click()
    await expect(page.getByRole('heading', { name: en ? 'Issue diagnosis' : '问题诊断', exact: true })).toBeVisible()
    await shot(page, info, `p10-path-${language}-360`)
    await page.getByRole('link', { name: en ? 'Back to comparison' : '返回版本比较', exact: true }).click()
    const source = page.locator('#compare-diagnosis-candidate-income-1')
    await expect(source).toBeFocused()
    expect(await source.evaluate(node => {
      const rect = node.getBoundingClientRect()
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
      return node === hit || node.contains(hit)
    })).toBe(true)
    await page.getByLabel(en ? 'Candidate version' : '候选版本', { exact: true }).click()
    await page.getByRole('menuitem', { name: 'candidate-import', exact: true }).click()
    await expect(page).toHaveURL(/candidate-import/)
    await expect(page.locator('.analysis-comparison-counts')).toContainText('0 / 1')
    await page.goBack({ waitUntil: 'commit' })
    await expect(page.locator('#compare-diagnosis-candidate-income-1')).toBeVisible()

    await page.goto(reportPath(data.project, data.original) + '?lang=' + language)
    await expect(page.locator('.analysis-chart')).toBeVisible()
    await shot(page, info, `p09-bars-${language}-360`)
    await page.getByRole('button', { name: en ? 'Pie' : '饼图', exact: true }).click()
    await shot(page, info, `p09-pie-${language}-360`)
    const header = page.locator('.workspace-top').first()
    const initial = await header.boundingBox()
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await shot(page, info, `p09-scroll-${language}-360`)
    const sticky = await header.boundingBox()
    if (initial && sticky) expect(sticky.y).toBeGreaterThanOrEqual(-1)
    await page.evaluate(() => window.scrollTo(0, 0))
    await shot(page, info, `p09-top-${language}-360`)
  })
}

test('I1 eight imported industry reports reopen the exact saved judgment and version', async ({ page }, info) => {
  const data = await fixture()
  const entries = (await runs()).industry
  await login(page, data.owner, password!)
  for (const row of entries) {
    await page.goto(projectPath('sets-alpha', `runs/record/${row.run}?lang=en`))
    await page.getByRole('link', { name: 'View evaluation report' }).click()
    await expect(page).toHaveURL(new RegExp(`${row.report}/${row.report_sha256}`))
    await expect(page.getByText('Saved original verdict', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Report information' }).click()
    await expect(page.locator('#analysis-report-info')).toContainText(`v${row.revision}`)
    await page.getByRole('button', { name: 'Question results' }).click()
    await page.locator('.analysis-question').first().click()
    await page.getByRole('link', { name: 'Open diagnosis' }).click()
    await expect(page.getByRole('heading', { name: 'Issue diagnosis', exact: true })).toBeVisible()
    await expect(page.getByText(row.answer, { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: new RegExp(`${row.source.source_id} · ${row.source.version_id} · p. ${row.source.page}`) })).toBeVisible()
    await page.getByRole('link', { name: 'Back to report' }).click()
    await expect(page.getByRole('link', { name: 'Open diagnosis' })).toBeFocused()
    await page.getByRole('link', { name: 'Related comparisons' }).click()
    await expect(page.getByText('No saved comparison is linked to this source.')).toBeVisible()
  }
  await info.attach('industry-sources', { body: JSON.stringify(entries, null, 2), contentType: 'application/json' })
})

test('D4 nested evidence in a black-box diagnosis returns focus to the original trigger', async ({ page }, info) => {
  const data = await fixture()
  const report = data.blackbox
  const run = report.snapshot.score
  await login(page, data.owner, password!)
  const location = projectPath(data.project, `diagnosis/${run.run_id}/${run.run_sha256}`) + '?' + new URLSearchParams({
    report_kind: report.snapshot.kind, report_id: report.snapshot.id, report_digest: report.sha256, lang: 'en',
  })
  await page.goto(location)
  await expect(page.getByText('No internal execution path was captured.', { exact: false })).toBeVisible()
  const basis = page.getByRole('button', { name: 'Verdict evidence', exact: true })
  await basis.click()
  const dialog = page.getByRole('dialog', { name: 'Verdict evidence', exact: true })
  await dialog.getByRole('button', { name: 'Evidence', exact: true }).first().click()
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(basis).toBeFocused()
  await shot(page, info, 'p10-blackbox-return-en-1440')
})

test('X5 project overview and run board retain exact report and comparison entry points', async ({ page }, info) => {
  const data = await fixture()
  const run = await runs()
  await login(page, data.owner, password!)
  await page.goto(projectPath(run.project, 'runs?lang=en'))
  const card = page.locator(`[data-run-anchor="record:${run.record}"]`)
  await expect(card).toBeVisible()
  await card.click()
  await page.getByRole('link', { name: `View report · ${run.record}`, exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Evaluation report', exact: true })).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/reports/(?:import|read_time)/`))
  await page.getByRole('link', { name: 'Back to source', exact: true }).click()
  await expect(card).toBeFocused()

  await page.goto(projectPath(data.project, 'overview?lang=en'))
  const compare = page.getByRole('link', { name: 'Open frozen comparison', exact: true })
  const address = await compare.getAttribute('href')
  expect(address).toContain(data.comparison.sha256)
  await compare.click()
  await expect(page.getByRole('heading', { name: 'Compare versions', exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Back to source', exact: true }).click()
  await expect(compare).toBeFocused()
  await shot(page, info, 'p01-exact-return')
})

test('R3 C2 two frozen questions retain both identities and the layout reflows without overlap', async ({ page }, info) => {
  const data = await fixture()
  await login(page, data.owner, password!)
  const source = comparisonPath(data.project, data.layout_comparison, 'two-after')
  await page.goto(source + '?view=questions&lang=en')
  const cards = page.locator('.analysis-compare-question')
  await expect(cards.locator('h3')).toHaveText(['income', 'profit'])
  const positions = () => cards.evaluateAll((nodes: Element[]) => nodes.map(node => {
    const { x, y, width, height } = node.getBoundingClientRect()
    return { x, y, width, height }
  }))
  await expect.poll(async () => {
    const [first, second] = await positions()
    return Math.abs(first.y - second.y) < 2 && second.x >= first.x + first.width
  }).toBe(true)
  await shot(page, info, 'p11-two-questions-en-1440')
  await page.setViewportSize({ width: 360, height: 780 })
  await expect.poll(async () => {
    const [first, second] = await positions()
    return Math.abs(first.x - second.x) < 2 && second.y >= first.y + first.height
  }).toBe(true)
  await cards.last().scrollIntoViewIfNeeded()
  await shot(page, info, 'p11-two-questions-en-360')
  await page.goto(source + '?report=candidate&chart=pie&lang=en')
  await expect(page.locator('.analysis-metric')).toContainText('1 / 2 questions')
  const pie = page.getByRole('img', { name: 'Passed 1 · Not measured 1', exact: true })
  await expect(pie).toBeVisible()
  await pie.scrollIntoViewIfNeeded()
  await shot(page, info, 'p09-not-measured-en-360')
})

type ProtectedPage = { path: string; prefix: string; marker: string; content?: string; emptyDirectory?: boolean }

async function holdAuthorized(page: Page, scope: ProtectedPage, hold = true) {
  await page.addInitScript(({ prefix, marker, content, hold }) => {
    const realFetch = window.fetch.bind(window)
    let held = false
    const matches = (value: string | null | undefined) => Boolean(value &&
      (value.includes(marker) || content && value.includes(content)))
    window.addEventListener('analysis-new-permission', () => {
      const root = document.documentElement
      root.dataset.newPermission = String(performance.now())
      root.dataset.leaked = 'no'
      const leak = () => { root.dataset.leaked = 'yes' }
      const inspect = () => {
        const regions = [...document.querySelectorAll('main, [role="dialog"], dialog, .analysis-dialog')]
        const links = [...document.querySelectorAll('a[href]')]
        if (regions.some(node => matches(node.textContent)) || links.some(link => matches(link.getAttribute('href'))) ||
          matches(document.activeElement?.textContent) || matches(document.activeElement?.getAttribute('href')) ||
          matches(document.title)) leak()
      }
      const spy = new MutationObserver(records => {
        for (const record of records) {
          if (matches(record.oldValue) || [...record.addedNodes, ...record.removedNodes].some(node =>
            matches(node.textContent) || (node instanceof Element && matches(node.getAttribute('href'))))) leak()
        }
        inspect()
      })
      spy.observe(document.documentElement, { subtree: true, childList: true, characterData: true, characterDataOldValue: true,
        attributes: true, attributeFilter: ['href', 'aria-label', 'title'], attributeOldValue: true })
      document.addEventListener('focusin', inspect, true)
      inspect()
      requestAnimationFrame(() => {
        inspect()
        root.dataset.analysisFirstFrame = root.dataset.leaked
      })
    }, { once: true })
    if (!hold) return
    window.fetch = async (input, init) => {
      const response = await realFetch(input, init)
      if (held || response.status !== 200 || new URL(response.url).pathname !== prefix) return response
      const json = response.json.bind(response)
      response.json = async () => {
        const body = await json()
        const serialized = JSON.stringify(body)
        if (!held && serialized.includes(marker) && (!content || serialized.includes(content))) {
          held = true
          document.documentElement.dataset.oldParsed = String(performance.now())
          await new Promise<void>(done => window.addEventListener('analysis-release-response', () => done(), { once: true }))
          document.documentElement.dataset.oldDelivered = String(performance.now())
        }
        return body
      }
      return response
    }
  }, { ...scope, hold })
}

async function releaseAuthorized(page: Page) {
  await page.evaluate(() => {
    window.dispatchEvent(new Event('analysis-new-permission'))
    window.dispatchEvent(new Event('analysis-release-response'))
  })
  const root = page.locator('html')
  await expect(root).toHaveAttribute('data-old-delivered', /^\d/)
  await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
  await expect(root).toHaveAttribute('data-analysis-first-frame', 'no')
  await expect(root).toHaveAttribute('data-leaked', 'no')
  const timings = await root.evaluate(node => [node.dataset.oldParsed, node.dataset.newPermission, node.dataset.oldDelivered].map(Number))
  expect(timings[0]).toBeLessThanOrEqual(timings[1]); expect(timings[1]).toBeLessThanOrEqual(timings[2])
  return timings
}

for (const resource of ['report', 'reports', 'diagnosis', 'comparison', 'comparisons'] as const) {
  test(`X2 real authorized ${resource} response is discarded after a lower-permission account is confirmed`, async ({ page }, info) => {
    const data = await fixture()
    const project = data.project
    const report = data.private
    const score = report.snapshot.score
    const comparison = data.private_comparison
    const base = `/api/v1/projects/${project}/overview/analysis/`
    const scopes: Record<typeof resource, ProtectedPage> = {
      report: { path: reportPath(project, report), prefix: `${base}reports/import/${report.snapshot.id}`, marker: score.run_id },
      reports: { path: projectPath(project, 'reports'), prefix: `${base}reports`, marker: report.snapshot.id, emptyDirectory: true },
      diagnosis: { path: projectPath(project, `diagnosis/${score.run_id}/${score.run_sha256}`), prefix: `${base}run-evidence/${score.run_id}`, marker: score.run_id },
      comparison: { path: comparisonPath(project, comparison), prefix: `${base}comparisons/${comparison.snapshot.id}/candidate-ok`, marker: 'unselected-protected' },
      comparisons: { path: projectPath(project, 'comparisons'), prefix: `${base}comparisons`, marker: 'unselected-protected', emptyDirectory: true },
    }
    const scope = scopes[resource]
    await login(page, data.roles.curator.email, readerPassword!)
    const other = await page.context().newPage()
    await other.goto('/?lang=en')
    await holdAuthorized(page, scope)
    await page.goto(projectPath(project, 'overview?lang=en'))
    await page.goto(scope.path + '?lang=en')
    const root = page.locator('html')
    await expect(root).toHaveAttribute('data-old-parsed', /^\d/)
    await login(other, data.roles.reader.email, readerPassword!)
    await other.evaluate(() => {
      const channel = new BroadcastChannel('kei-session')
      channel.postMessage('changed'); channel.close()
    })
    await expect(page.getByRole('button', { name: /Account menu.*Reports reader/ })).toBeVisible()
    if (!scope.emptyDirectory) await expect(page.getByText('The record is unavailable or access is denied.')).toBeVisible()
    const timings = await releaseAuthorized(page)
    await shot(page, info, `x2-${resource}-after-delivery`)
    await info.attach('actual-old-body-delivery', { body: JSON.stringify({ resource, timings }), contentType: 'application/json' })
    await page.goBack({ waitUntil: 'commit' })
    await expect(page.getByRole('heading', { name: project, exact: true })).toBeVisible()
    await page.goForward({ waitUntil: 'commit' })
    await expect(page.getByText(scope.marker, { exact: false })).toHaveCount(0)
    await other.close()
  })
}

test('X2 same account loses holdout access while a real body is awaiting consumption', async ({ page }, info) => {
  const data = await fixture()
  const report = data.private
  const scope = { path: reportPath(data.project, report), marker: report.snapshot.score.run_id,
    prefix: `/api/v1/projects/${data.project}/overview/analysis/reports/import/${report.snapshot.id}` }
  const mutate = (action: 'withdraw' | 'restore') => promisify(execFile)(process.env.KEI_P01_PYTHON!, [
    '-X', 'utf8', '-B', resolve(dirname(fixturePath!), '../change-analysis-access.py'), action,
  ], { env: process.env, windowsHide: true })
  await login(page, data.roles.curator.email, readerPassword!)
  await holdAuthorized(page, scope)
  await page.goto(scope.path + '?lang=en')
  await expect(page.locator('html')).toHaveAttribute('data-old-parsed', /^\d/)
  const identity = await (await page.request.get('/api/v1/auth/me')).json()
  await mutate('withdraw')
  try {
    expect((await page.request.get(scope.prefix, { params: { digest: report.sha256 } })).status()).toBe(404)
    expect(await (await page.request.get('/api/v1/auth/me')).json()).toEqual(identity)
    await page.getByRole('link', { name: 'Report', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Evaluation reports', exact: true })).toBeVisible()
    await page.goBack({ waitUntil: 'commit' })
    await expect(page.getByText('The record is unavailable or access is denied.')).toBeVisible()
    const timings = await releaseAuthorized(page)
    await shot(page, info, 'x2-same-account-holdout')
    await info.attach('actual-old-body-delivery', { body: JSON.stringify({ scope: 'same-account', timings }), contentType: 'application/json' })
  } finally {
    await mutate('restore')
  }
})

function changeHoldout(action: 'withdraw' | 'restore') {
  return promisify(execFile)(process.env.KEI_P01_PYTHON!, [
    '-X', 'utf8', '-B', resolve(dirname(fixturePath!), '../change-analysis-access.py'), action,
  ], { env: process.env, windowsHide: true })
}

for (const resource of ['materials', 'baseline-answer', 'candidate-answer'] as const) {
  test(`X2 same account discards the in-flight ${resource} body after Back`, async ({ page }, info) => {
    const data = await fixture()
    const report = data.private
    const snapshot = data.private_comparison.snapshot
    const round = (resource === 'baseline-answer' ? snapshot.baseline : snapshot.candidates[0]).cases[0].rounds[0]
    const privateRun = report.snapshot.score
    const marker = resource === 'materials' ? privateRun.run_id : round.run_id!
    const pathname = resource === 'materials'
      ? projectPath(data.project, `diagnosis/${privateRun.run_id}/${privateRun.run_sha256}`)
      : comparisonPath(data.project, data.private_comparison)
    const query = new URLSearchParams({ lang: 'en' })
    if (resource === 'materials') {
      query.set('report_kind', report.snapshot.kind)
      query.set('report_id', report.snapshot.id)
      query.set('report_digest', report.sha256)
    } else query.set('view', 'questions')
    const prefix = `/api/v1/projects/${data.project}/overview/analysis/run-evidence/${marker}`
    const path = pathname + '?' + query
    const token = data.childMarkers[resource]
    expect(token).toMatch(/^R03-FIXTURE-/)
    await login(page, data.roles.curator.email, readerPassword!)
    const consented = page.waitForResponse(response => new URL(response.url()).pathname === prefix && response.status() === 200)
    await page.goto(path)
    const panel = page.getByRole('region', { name: resource === 'baseline-answer' ? 'Baseline' : 'Candidate', exact: true }).first()
    const read = panel.getByRole('button', { name: 'Read this side’s answer' })
    if (resource === 'materials') await page.getByRole('button', { name: 'Material evidence' }).click()
    else await read.click()
    const old = await consented
    expect(JSON.stringify(await old.json())).toContain(token)
    const container = resource === 'materials' ? page.getByRole('dialog', { name: 'Source excerpts' }) : panel
    await expect(container.getByText(token, { exact: false })).toBeVisible()
    await shot(page, info, `x2-authorized-${resource}`)
    await holdAuthorized(page, { path, marker, content: token, prefix })
    await page.goto(path)
    if (resource !== 'materials') await read.click()
    await expect(page.locator('html')).toHaveAttribute('data-old-parsed', /^\d/)
    const identity = await (await page.request.get('/api/v1/auth/me')).json()
    await changeHoldout('withdraw')
    try {
      expect(await (await page.request.get('/api/v1/auth/me')).json()).toEqual(identity)
      expect((await page.request.get(old.url())).status()).toBe(404)
      await page.getByRole('link', { name: 'Report', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Evaluation reports' })).toBeVisible()
      await page.goBack({ waitUntil: 'commit' })
      await expect(page.getByText('The record is unavailable or access is denied.')).toBeVisible()
      const timings = await releaseAuthorized(page)
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await expect(page.getByText(token, { exact: false })).toHaveCount(0)
      await info.attach('same-account-child-delivery', {
        body: JSON.stringify({ resource, marker, content: token, authorized: old.status(), refused: 404, timings }),
        contentType: 'application/json',
      })
      await shot(page, info, `x2-same-account-${resource}`)
      await expect(page.locator('html')).toHaveAttribute('data-leaked', 'no')
    } finally {
      await changeHoldout('restore')
    }
  })
}

test('X2 an open materials dialog closes when the same account loses access', async ({ page }, info) => {
  const data = await fixture()
  const report = data.private
  const run = report.snapshot.score
  const prefix = `/api/v1/projects/${data.project}/overview/analysis/run-evidence/${run.run_id}`
  const path = projectPath(data.project, `diagnosis/${run.run_id}/${run.run_sha256}?`) + new URLSearchParams({
    lang: 'en', report_kind: report.snapshot.kind, report_id: report.snapshot.id, report_digest: report.sha256,
  })
  const content = data.childMarkers.materials
  await login(page, data.roles.curator.email, readerPassword!)
  await holdAuthorized(page, { path, prefix, marker: run.run_id, content }, false)
  const initial = page.waitForResponse(response => new URL(response.url()).pathname === prefix && response.status() === 200)
  await page.goto(path)
  await page.getByRole('button', { name: 'Material evidence' }).click()
  const dialog = page.getByRole('dialog', { name: 'Source excerpts' })
  await expect(dialog.getByText(content, { exact: false })).toBeVisible()
  expect(JSON.stringify(await (await initial).json())).toContain(content)
  const identity = await (await page.request.get('/api/v1/auth/me')).json()
  await changeHoldout('withdraw')
  try {
    const denied = page.waitForResponse(response => new URL(response.url()).pathname === prefix && response.status() === 404)
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    expect((await denied).status()).toBe(404)
    await expect(page.getByText('The record is unavailable or access is denied.')).toBeVisible()
    await expect(dialog).toHaveCount(0)
    await page.evaluate(() => window.dispatchEvent(new Event('analysis-new-permission')))
    await expect(page.locator('html')).toHaveAttribute('data-analysis-first-frame', 'no')
    await expect(page.getByText(content, { exact: false })).toHaveCount(0)
    expect(await (await page.request.get('/api/v1/auth/me')).json()).toEqual(identity)
    await shot(page, info, 'x2-already-open-materials-after-revalidation')
  } finally {
    await changeHoldout('restore')
  }
})

test('X2 real browser history restoration records whether the private document was cached', async ({ page }, info) => {
  const data = await fixture()
  const report = data.private
  const marker = report.snapshot.score.run_id
  await login(page, data.roles.curator.email, readerPassword!)
  await page.goto(reportPath(data.project, report) + '?lang=en')
  await expect(page.locator('.analysis-meta')).toContainText('income')
  await page.getByRole('button', { name: 'Report information' }).click()
  await expect(page.locator('main')).toContainText(marker)
  await page.evaluate(value => {
    function capture(phase: string, persisted: boolean) {
      const records = JSON.parse(sessionStorage.getItem('analysis-bfcache') ?? '[]')
      const main = document.querySelector('main')
      const canPaint = [...(main?.querySelectorAll('code, span, a, p') ?? [])].some(node =>
        (node.textContent?.includes(value) || node.getAttribute('href')?.includes(value)) &&
        node.getClientRects().length > 0 && getComputedStyle(node).visibility === 'visible')
      records.push({ phase, persisted, canPaint })
      sessionStorage.setItem('analysis-bfcache', JSON.stringify(records))
    }
    window.addEventListener('pagehide', event => capture('pagehide', event.persisted))
    window.addEventListener('pageshow', event => {
      capture('pageshow', event.persisted)
      requestAnimationFrame(() => capture('first-frame', event.persisted))
    })
  }, marker)
  await page.goto('/?lang=en')
  await changeHoldout('withdraw')
  try {
    await page.goBack({ waitUntil: 'commit' })
    await expect(page.getByText('The record is unavailable or access is denied.')).toBeVisible()
    const log = await page.evaluate(() => JSON.parse(sessionStorage.getItem('analysis-bfcache') ?? '[]'))
    await info.attach('analysis-bfcache', { body: JSON.stringify(log), contentType: 'application/json' })
    expect(log[0]?.phase).toBe('pagehide')
    if (log[0]?.persisted) {
      expect(log).toEqual(['pagehide', 'pageshow', 'first-frame'].map(phase => ({ phase, persisted: true, canPaint: false })))
    } else {
      await expect(page.locator('main')).not.toContainText(marker)
    }
  } finally {
    await changeHoldout('restore')
  }
})

for (const lang of ['en', 'zh']) {
  test(`X4 desktop sticky header and keyboard focus ${lang}`, async ({ page }, info) => {
    const data = await fixture()
    const en = lang === 'en'
    await login(page, data.owner, password!)
    const run = data.original.snapshot.score
    const diagnostic = projectPath(data.project, `diagnosis/${run.run_id}/${run.run_sha256}`) + '?' + new URLSearchParams({
      report_kind: data.original.snapshot.kind, report_id: data.original.snapshot.id, report_digest: data.original.sha256, lang,
    })
    const routes = [['report', reportPath(data.project, data.original) + '?lang=' + lang], ['diagnosis', diagnostic],
      ['comparison', comparisonPath(data.project, data.comparison) + '?lang=' + lang]] as const
    for (const [section, address] of routes) {
      await page.goto(address)
      await expect(page.locator('.analysis-workspace h1')).toBeVisible()
      const banner = page.locator('.workspace-top').first()
      await expect(banner).toHaveAttribute('data-scrolled', 'false')
      await shot(page, info, `${section}-initial-${lang}-1440`)
      if (section === 'report') {
        const bars = page.getByRole('button', { name: en ? 'Bars' : '柱状图', exact: true })
        const pie = page.getByRole('button', { name: en ? 'Pie' : '饼图', exact: true })
        await bars.focus()
        await page.keyboard.press('ArrowLeft')
        await expect(pie).toBeFocused()
        await expect(pie).toHaveAttribute('aria-pressed', 'true')
        await page.keyboard.press('ArrowRight')
        await expect(bars).toBeFocused()
        await expect(bars).toHaveAttribute('aria-pressed', 'true')
      } else if (section === 'diagnosis') {
        const open = page.getByRole('button', { name: en ? 'Prepare verification' : '准备复验' })
        await open.focus()
        await page.keyboard.press('Space')
        await expect(page.getByRole('dialog')).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(open).toBeFocused()
      }
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
      const position = await page.evaluate(() => window.scrollY)
      if (position > 8) {
        await expect(banner).toHaveAttribute('data-scrolled', 'true')
        await shot(page, info, `${section}-sticky-${lang}-1440`)
        await page.evaluate(() => window.scrollBy(0, -40))
        await shot(page, info, `${section}-reverse-${lang}-1440`)
      }
      await page.evaluate(() => window.scrollTo(0, 0))
      await expect(banner).toHaveAttribute('data-scrolled', 'false')
      await shot(page, info, `${section}-top-${lang}-1440`)
    }
  })
}
