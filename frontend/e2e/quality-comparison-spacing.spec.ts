import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'

const fixturePath = process.env.KEI_REVIEW_WORKSPACE_FIXTURE
const password = process.env.KEI_REVIEW_WORKSPACE_SECRET
test.skip(!fixturePath || !password, 'Requires Review04 fixture')

type Fixture = {
  member: string; reader: string; project: string; routed: string; issue: string; issueSha: string; held: string; heldSha: string;
  paged: { project: string; issue: string; issueSha: string; comparison: string; sha: string }
}

async function openFixture(page: Page): Promise<Fixture> {
  const data: Fixture = JSON.parse(await readFile(fixturePath!, 'utf8'))
  const auth = await page.request.post('/api/v1/auth/login', { data: { email: data.member, password } })
  expect(auth.status()).toBe(200)
  return data
}

const portal = (project: string) => '/portal/projects/' + project
const exactCheck = '#comparison-check-candidate-income-1'
type FocusEvent = { at: number; path: string; event: string; id: string }
type FocusWindow = Window & { comparisonFocusTrace?: FocusEvent[] }

async function observeFocus(page: Page) {
  await page.addInitScript(() => {
    const trace: FocusEvent[] = []
    const focusWindow = window as FocusWindow
    focusWindow.comparisonFocusTrace = trace
    const record = (event: string, target: Element | null) => {
      trace.push({ at: performance.now(), path: location.pathname + location.search, event, id: target?.id ?? '' })
    }
    document.addEventListener('focusin', event => record('focusin', event.target as Element))
    document.addEventListener('focusout', event => record('focusout', event.target as Element))
    window.addEventListener('popstate', () => record('popstate', document.activeElement))
  })
}

function returnFocusFrames(page: Page) {
  return page.evaluate(async () => {
    const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
    const read = (stage: string) => {
      const active = document.activeElement
      return { stage, id: active?.id ?? '', top: active?.getBoundingClientRect().top ?? null, scrollY: window.scrollY }
    }
    const samples = [read('evidence and links visible')]
    await document.fonts.ready
    await frame()
    samples.push(read('first frame after fonts'))
    await frame()
    samples.push(read('second frame after fonts'))
    await new Promise<void>(resolve => setTimeout(resolve, 180))
    await frame()
    samples.push(read('settled frame'))
    await frame()
    samples.push(read('later frame'))
    return samples
  })
}

async function screenshot(page: Page, info: TestInfo, name: string) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await page.screenshot({ path: info.outputPath(name + '.png'), fullPage: false, animations: 'disabled' })
}

for (const lang of ['en', 'zh']) for (const width of [1440, 360]) {
  test(`P13 comparison round links have distinct 8px spacing at ${width} ${lang}`, async ({ page }, info) => {
    test.setTimeout(60_000)
    await page.setViewportSize({ width, height: width === 360 ? 780 : 900 })
    const { paged: data } = await openFixture(page)
    await observeFocus(page)
    await page.goto(portal(data.project) + '/retest?lang=' + lang + '&issue=' + data.issue + '&issue_sha=' + data.issueSha)
    const origin = page.locator('#retest-original-problem')
    await origin.click()
    await expect(page).toHaveURL(new RegExp(data.comparison + '/selected/' + data.sha))
    const sourceUrl = page.url()
    const source = new URL(sourceUrl)
    const check = page.locator(exactCheck)
    await expect(check).toBeFocused()
    await expect(check).toContainText('result:amount')
    const row = check.locator('..')
    const links = row.getByRole('link')
    await expect(links).toHaveText(lang === 'en' ? ['Open diagnosis', 'Human review', 'Retest'] : ['定位问题', '人工复核', '问题复测'])
    const measure = await links.evaluateAll(nodes => {
      const rects = nodes.map(node => node.getBoundingClientRect().toJSON())
      const gaps = rects.slice(1).map((rect, index) => {
        const previous = rects[index]
        const wrap = rect.top >= previous.bottom - 0.5
        return { wrap, pixels: wrap ? rect.top - previous.bottom : rect.left - previous.right }
      })
      return { rects, gaps, viewport: window.innerWidth, contentWidth: document.documentElement.scrollWidth }
    })
    await writeFile(info.outputPath('spacing.json'), JSON.stringify(measure, null, 2))
    await page.evaluate(() => window.scrollTo(0, 0))
    await screenshot(page, info, 'comparison-before-scroll')
    for (const step of measure.gaps) expect(step.pixels).toBeGreaterThanOrEqual(7.5)
    expect(measure.contentWidth).toBeLessThanOrEqual(width)
    for (const rect of measure.rects) {
      expect(rect.left).toBeGreaterThanOrEqual(0)
      expect(rect.right).toBeLessThanOrEqual(width)
    }
    for (let index = 0; index < 3; index++) {
      await page.keyboard.press('Tab')
      await expect(links.nth(index)).toBeFocused()
    }
    const ids = ['compare-diagnosis-candidate-income-1', 'compare-review-candidate-income-1', 'compare-retest-income-1']
    await expect(links.nth(0)).toHaveAttribute('id', ids[0])
    await expect(links.nth(1)).toHaveAttribute('id', ids[1])
    await expect(links.nth(2)).toHaveAttribute('id', ids[2])
    const rows = []
    for (let index = 0; index < 3; index++) {
      const id = ids[index]
      const anchor = page.locator('#' + id)
      const href = await anchor.getAttribute('href')
      expect(href).toBeTruthy()
      const destination = new URL(href!, sourceUrl).href
      await anchor.click()
      await expect(page).toHaveURL(destination)
      let loaded: string
      if (index === 0) {
        loaded = lang === 'en' ? 'Issue diagnosis' : '问题诊断'
        await expect(page.getByRole('heading', { name: loaded, exact: true })).toBeVisible()
        await expect(page.locator('.analysis-finding-card')).toBeVisible()
      } else if (index === 1) {
        loaded = lang === 'en' ? 'The local review source has not been confirmed.' : '尚未确认本机人工复核来源。'
        await expect(page.locator('.quality-review').getByText(loaded, { exact: true })).toBeVisible()
      } else {
        loaded = lang === 'en' ? 'income · Original problem' : 'income · 原问题'
        await expect(page.locator('.quality-issue-source').getByRole('heading', { name: loaded, exact: true })).toBeVisible()
        await expect(origin).toBeVisible()
      }
      const start = await page.evaluate(() => performance.now())
      await page.goBack()
      await expect(page).toHaveURL(sourceUrl)
      await expect(check).toBeVisible()
      await expect(check).toContainText('result:amount')
      await expect(anchor).toBeVisible()
      const samples = await returnFocusFrames(page)
      const focused = await anchor.evaluate(node => node === document.activeElement)
      const trace = await page.evaluate(since => (window as FocusWindow).comparisonFocusTrace?.filter(row => row.at >= since) ?? [], start)
      const entered = trace.filter(row => row.event === 'focusin' && row.path === source.pathname + source.search).map(row => row.id)
      rows.push({ lang, width, expectedId: id, destination, loaded, expectedUrl: sourceUrl, actualUrl: page.url(),
        focused, samples, trace })
      await writeFile(info.outputPath('back-focus.json'), JSON.stringify(rows, null, 2))
      await screenshot(page, info, 'back-' + id)
      await expect.soft(anchor).toBeFocused({ timeout: 750 })
      await expect.soft(anchor).toBeInViewport()
      expect.soft(entered, 'The original link should be the only focus target on return').toEqual([id])
      expect.soft(samples.map(sample => sample.id), 'The original link should stay focused in every sampled frame').toEqual(
        samples.map(() => id),
      )
    }
    await links.last().scrollIntoViewIfNeeded()
    await screenshot(page, info, 'comparison-after-scroll')
    await page.getByRole('link', { name: lang === 'en' ? 'Back to source' : '返回来源', exact: true }).click()
    await expect(origin).toBeFocused()
  })

  test(`P13 all four saved answers have loaded at ${width} ${lang}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 360 ? 780 : 900 })
    const f = await openFixture(page)
    await page.goto(portal(f.project) + '/retest?' + new URLSearchParams({
      lang, issue: f.issue, issue_sha: f.issueSha, retest: f.held, retest_sha: f.heldSha, view: 'pairs',
    }))
    const answers = page.locator('.quality-pair .quality-pair-side .quality-excerpt')
    await expect(answers).toHaveText(['80 万元', '120 万元', '资料不足', '资料不足'])
    await expect(page.locator('.quality-pair .analysis-notice')).toHaveCount(0)
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    await page.screenshot({ path: info.outputPath('all-four-answers.png'), fullPage: true, animations: 'disabled' })
  })
}

test('direct comparison evidence and Back without a saved link still focus the exact check', async ({ page }) => {
  const { paged: data, reader } = await openFixture(page)
  const source = portal(data.project) + '/comparisons/' + data.comparison + '/selected/' + data.sha +
    '?lang=en&view=questions&evidence_case=income&evidence_round=1&evidence_check=result%3Aamount'
  const check = page.locator(exactCheck)
  await page.goto(source)
  await expect(check).toBeFocused()
  await expect(check).toContainText('result:amount')
  await page.getByRole('link', { name: 'Report', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Evaluation reports', exact: true })).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(url => url.pathname + url.search === source)
  await expect(check).toBeFocused()

  await page.goto(source.replace(data.sha, '0'.repeat(64)))
  await expect(page.getByText('The frozen reference does not match the evidence. Check the source again.')).toBeVisible()
  await expect(check).toHaveCount(0)

  const session = await page.request.post('/api/v1/auth/login', { data: { email: reader, password } })
  expect(session.status()).toBe(200)
  await page.goto(source)
  await expect(page.getByText('Project not found or access denied.', { exact: true })).toBeVisible()
  await expect(check).toHaveCount(0)
})

test('exact comparison and review history dialog recover from a failed read', async ({ page }, info) => {
  const f = await openFixture(page)
  const data = f.paged
  await page.goto(portal(data.project) + '/retest?lang=en&issue=' + data.issue + '&issue_sha=' + data.issueSha)
  const origin = page.locator('#retest-original-problem')
  const failure = { status: 503, json: { code: 'QUALITY_UNAVAILABLE', detail: 'Synthetic one-time read failure' } }
  await page.route(url => url.pathname.includes('/overview/analysis/comparisons/' + data.comparison),
    route => route.fulfill(failure), { times: 1 })
  await origin.click()
  await expect(page.getByText('Unable to read right now.')).toBeVisible()
  await screenshot(page, info, 'comparison-read-failed')
  await page.getByRole('button', { name: 'Retry read' }).click()
  await expect(page.locator(exactCheck)).toBeFocused()
  await screenshot(page, info, 'comparison-read-recovered')
  await page.goBack()
  await expect(origin).toBeFocused()

  await page.goto(portal(f.project) + '/review?lang=en&item=' + f.routed)
  await expect(page.locator('#review-question')).toBeVisible()
  await page.route(url => url.pathname.endsWith('/quality/reviews/' + f.routed),
    route => route.fulfill(failure), { times: 1 })
  const trigger = page.getByRole('button', { name: 'History', exact: true })
  await trigger.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Unable to read right now.')).toBeVisible()
  await screenshot(page, info, 'dialog-read-failed')
  await dialog.getByRole('button', { name: 'Retry read' }).click()
  await expect(dialog.getByRole('heading', { name: 'Queue history' })).toBeVisible()
  await screenshot(page, info, 'dialog-read-recovered')
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
})


