import { execFile } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { expect, test, type Page } from '@playwright/test'

type Fixture = { project: string; member: string; reader: string; verdict: string; routed: string; missing: string; historical: string;
  legacy?: { project: string; issue: string; empty: string; emptyDiagnosis: string; experiment: string; first: string; second: string };
  links?: { project: string; comparison: string; sha: string; queue: string[]; issueProject: string; issue: string; issueSha: string;
    diagnostic: string; diagnosticSha: string; reports: { kind: string; report: string; sha: string; item: string }[] } }
const fixturePath = process.env.KEI_REVIEW_WORKSPACE_FIXTURE
const password = process.env.KEI_REVIEW_WORKSPACE_SECRET
test.skip(!fixturePath || !password || !process.env.KEI_REVIEW_WORKSPACE_SEED, 'Requires isolated review fixtures')
async function fixture(): Promise<Fixture> { return JSON.parse(await readFile(fixturePath!, 'utf8')) }
async function login(page: Page, email: string) {
  expect((await page.request.post('/api/v1/auth/login', { data: { email, password } })).status()).toBe(200)
}
const root = (project: string) => '/api/v1/projects/' + project + '/quality'
const portal = (project: string) => '/portal/projects/' + project
const cli = (action: string, item: string) => promisify(execFile)(process.env.KEI_REVIEW_WORKSPACE_PYTHON!,
  ['-X', 'utf8', '-B', process.env.KEI_REVIEW_WORKSPACE_SEED!, action, item], { windowsHide: true })
async function note(name: string, value: unknown) {
  await writeFile(join(process.env.KEI_REVIEW_WORKSPACE_OUT!, name + '.json'), JSON.stringify(value, null, 2))
}
async function opinion(page: Page, reason: string) {
  await page.getByRole('button', { name: 'Fail', exact: true }).click()
  await page.getByLabel('Review reason').fill(reason)
}

test('P12 stale queue skips a reassigned next item after a real opinion', async ({ page }) => {
  const f = await fixture()
  await login(page, f.member)
  await page.goto(portal(f.project) + '/review?lang=en&item=' + f.verdict)
  await opinion(page, 'Synthetic current verdict before reassign')
  const before = await page.request.get(root(f.project) + '/reviews').then(r => r.json())
  const index = before.items.findIndex((item: { id: string }) => item.id === f.verdict)
  expect(before.items[index + 1]).toMatchObject({ id: f.routed, can_continue: true })
  await cli('assign-next', f.routed)
  const stale = page.locator('#quality-review-' + f.routed)
  await expect(stale).toContainText('Mine')
  const changed = page.waitForResponse(response => response.request().method() === 'POST' &&
    response.url().endsWith('/reviews/' + f.verdict + '/actions'))
  await page.getByRole('button', { name: 'Confirm and continue' }).click()
  expect((await changed).status()).toBe(200)
  await expect(stale).toHaveCount(0)
  const after = await page.request.get(root(f.project) + '/reviews/' + f.verdict).then(r => r.json())
  const next = await page.request.get(root(f.project) + '/reviews/' + f.routed)
  const nextStatus = next.status()
  await note('stale-queue', { url: page.url(), state: after.item.state, actions: after.actions.length, nextStatus })
  expect(after.item.state).toBe('closed')
  expect(after.actions).toHaveLength(1)
  await expect(page).toHaveURL(new RegExp('item=' + f.verdict))
  await expect(page.getByText('No later assigned review is available.')).toBeVisible()
})

test('P12 real revision conflict permits an explicit same-item refresh', async ({ page }) => {
  const f = await fixture()
  await login(page, f.member)
  await page.goto(portal(f.project) + '/overview?lang=en')
  await page.locator('#p01-review-resume').click()
  const entry = page.locator('#p01-formal-review')
  const original = new URL((await entry.getAttribute('href'))!, 'http://127.0.0.1')
  const id = original.searchParams.get('item')!
  const revision = Number(original.searchParams.get('revision'))
  expect(revision).toBeGreaterThan(0)
  await entry.click()
  await page.getByRole('button', { name: 'Route to development' }).click()
  await page.getByLabel('Routing reason').fill('Synthetic draft before CLI reopen')
  await cli('close-reopen', id)
  const posted = page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/actions'))
  await page.getByRole('button', { name: 'Confirm routing' }).click()
  const response = await posted
  expect(response.status()).toBe(409)
  const now = await page.request.get(root(f.project) + '/reviews/' + id).then(r => r.json())
  expect(now.item.revision).toBe(revision + 2)
  expect(now.actions).toHaveLength(0)
  await note('revision-conflict', { item: id, original: revision, current: now.item.revision, status: response.status() })
  await expect(page).toHaveURL(new RegExp('revision=' + revision))
  await page.getByRole('button', { name: /Review current revision/ }).click()
  await expect(page).toHaveURL(new RegExp('revision=' + now.item.revision))
  await expect(page.locator('#review-question')).toBeFocused()
  await page.getByRole('button', { name: 'Route to development' }).click()
  await expect(page.getByLabel('Routing reason')).toHaveValue('')
})

test('P12 focuses the next authorized queue entry after confirmation', async ({ page }) => {
  const f = await fixture()
  await login(page, f.member)
  await page.goto(portal(f.project) + '/review?lang=en&item=' + f.historical)
  await opinion(page, 'Synthetic opinion with an available next entry')
  await page.getByRole('button', { name: 'Confirm and continue' }).click()
  await expect(page).toHaveURL(new RegExp('item=' + f.missing))
  await expect(page.locator('#quality-review-' + f.missing)).toHaveAttribute('aria-current', 'true')
  await expect(page.locator('#review-question')).toBeFocused()
})

test('P13 exact legacy history displays J1 evidence and the original diagnosis without a retest', async ({ page }) => {
  const f = await fixture()
  test.skip(!f.legacy, 'Requires isolated legacy pair')
  const l = f.legacy!
  await login(page, f.member)
  const prefix = portal(l.project) + '/retest?lang=en&issue='
  const path = root(l.project) + '/issues/' + l.issue + '/retests/'
  const first = await page.request.get(path + l.first)
  const second = await page.request.get(path + l.second)
  expect(first.status()).toBe(200)
  expect(second.status()).toBe(200)
  const j1 = (await first.json()).legacy
  const j2 = (await second.json()).legacy
  expect([j1.repair_version_id, j2.repair_version_id]).toEqual(['v3', 'v4'])
  expect(j1.results).not.toEqual(j2.results)
  const unavailable = await page.request.get(path.replace(l.issue, l.empty) + l.first)
  expect(unavailable.status()).toBe(404)
  await page.goto(prefix + l.issue + '&retest=' + l.first)
  await expect(page.getByText('Synthetic v3 historical decision')).toBeVisible()
  await note('legacy-selected-j1', { id: j1.id, latest: j2.id, original: l.experiment,
    firstRepair: j1.experiment_id, secondRepair: j2.experiment_id, wrongIssue: unavailable.status(),
    links: await page.locator('.quality-retest a').evaluateAll(links => links.map(link => link.getAttribute('href'))) })
  await expect.soft(page.getByText('120 万元', { exact: true })).toBeVisible()
  await expect.soft(page.getByText('210 万元', { exact: true }).first()).toBeVisible()
  await expect.soft(page.getByText('310 万元', { exact: true })).toHaveCount(0)
  await page.goto(prefix + l.empty)
  await expect(page.getByText('No visible retests.')).toBeVisible()
  await expect(page.getByText(l.emptyDiagnosis, { exact: true })).toBeVisible()
})

test('P09, P10 and P11 open only the registered source and restore the original control', async ({ page }, info) => {
  test.setTimeout(90_000)
  const f = await fixture()
  test.skip(!f.links, 'Requires exact report and multi-round comparison fixtures')
  const s = f.links!
  await login(page, f.member)
  for (const report of s.reports) {
    await page.goto(`${portal(s.project)}/reports/${report.kind}/${report.report}/${report.sha}?lang=en&view=questions&question=income`)
    await page.getByText('View individual checks', { exact: true }).click()
    const link = page.locator('#report-review-income-amount')
    await link.click()
    await expect(page.locator('#review-question')).toBeVisible()
    await expect(page.locator('#quality-review-' + report.item)).toHaveAttribute('aria-current', 'true')
    await expect(page.locator('.quality-original')).toContainText(report.kind === 'import' ? 'Original judgment' : 'Rejudgment')
    await page.getByRole('link', { name: 'Back to source' }).click()
    await expect(link).toBeFocused()
  }
  const comparison = `${portal(s.project)}/comparisons/${s.comparison}/rounds-new/${s.sha}?lang=en&view=questions`
  await page.goto(comparison)
  for (const [index, side] of ['baseline', 'candidate'].entries()) {
    for (const round of [1, 2]) {
      const origin = page.locator(`#compare-review-${side}-income-${round}`)
      await origin.click()
      await expect(page.locator('#quality-review-' + s.queue[index * 2 + round - 1])).toHaveAttribute('aria-current', 'true')
      await expect(page.locator('.quality-original')).toContainText(`Round ${round}`)
      await expect(page.locator('.quality-original')).toContainText(`Comparison ${side}`)
      await page.getByRole('link', { name: 'Back to source' }).click()
      await expect(origin).toBeFocused()
    }
  }
  const diagnosis = page.locator('#compare-diagnosis-candidate-income-1')
  await diagnosis.click()
  const trigger = page.locator('#diagnosis-review-trigger')
  await trigger.click()
  await page.getByRole('link', { name: 'Find reviews for this comparison round' }).click()
  await expect(page.locator('#quality-review-' + s.queue[2])).toHaveAttribute('aria-current', 'true')
  await page.getByRole('link', { name: 'Back to source' }).click()
  await expect(trigger).toBeFocused()
  await page.getByLabel('Attempt', { exact: true }).selectOption('1')
  await trigger.click()
  await expect(page.getByRole('dialog')).toContainText('No frozen review source can be verified for this attempt.')
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await info.attach('checked-sources', { body: JSON.stringify(s), contentType: 'application/json' })

  const report = s.reports[0]
  await page.goto(`${portal(s.project)}/reports/${report.kind}/${report.report}/${report.sha}?lang=en&view=questions&question=income&evidence_check=amount`)
  await expect(page.locator('#report-check-income-amount')).toBeFocused()
  const review = page.locator('#report-review-income-amount')
  const source = page.url()
  await review.click()
  await expect(page.locator('#quality-review-' + report.item)).toHaveAttribute('aria-current', 'true')
  await page.goBack()
  await expect(page).toHaveURL(source)
  await expect(review).toBeFocused()
})

test('P13 restores the exact saved comparison check and diagnostic finding', async ({ page }) => {
  const f = await fixture()
  test.skip(!f.links, 'Requires exact comparison and diagnostic issue fixtures')
  const s = f.links!
  await login(page, f.member)
  for (const [id, sha, target] of [[s.issue, s.issueSha, '#comparison-check-candidate-income-1'],
    [s.diagnostic, s.diagnosticSha, '#diagnosis-recorded-finding']]) {
    await page.goto(`${portal(s.issueProject)}/retest?lang=en&issue=${id}&issue_sha=${sha}`)
    const origin = page.locator('#retest-original-problem')
    await origin.click()
    await expect(page.locator(target)).toBeFocused()
    if (id === s.diagnostic) {
      const source = page.url()
      const run = page.locator('#diagnosis-run-source')
      const href = await run.getAttribute('href')
      expect(href).toBeTruthy()
      await run.click()
      await expect(page).toHaveURL(new URL(href!, source).href)
      await expect(page.locator('.project-run-evidence')).toBeVisible()
      await page.goBack()
      await expect(page).toHaveURL(source)
      await expect(run).toBeFocused()
    }
    await page.goBack()
    await expect(origin).toBeFocused()
  }
})

test('P12 lays out 1, 2, 4, 6 and 7 authorized records with working search and drafts', async ({ page }, info) => {
  test.setTimeout(90_000)
  const f = await fixture()
  test.skip(!f.links || !process.env.REVIEW02_LINK_SEED, 'Requires the seven-item review fixture')
  const s = f.links!
  await login(page, f.member)
  for (const count of [7, 6, 4, 2, 1]) {
    if (count !== 7) await promisify(execFile)(process.env.KEI_REVIEW_WORKSPACE_PYTHON!,
      ['-X', 'utf8', '-B', process.env.REVIEW02_LINK_SEED!, String(count)], { windowsHide: true })
    await page.goto(portal(s.project) + '/review?lang=en')
    const queue = page.locator('.quality-queue')
    await expect(queue.locator('.quality-queue-item')).toHaveCount(Math.min(count, 6))
    await expect(page.locator('.quality-review-grid')).toHaveAttribute('data-layout', count > 3 ? 'vertical' : 'horizontal')
    await expect(queue.getByRole('button', { name: 'Next', exact: true })).toHaveCount(count > 6 ? 1 : 0)
    expect(await queue.locator('.quality-queue-item > small').evaluateAll(labels => labels.every(label =>
      getComputedStyle(label).whiteSpace === 'nowrap' && label.scrollWidth <= label.clientWidth))).toBe(true)
    await page.screenshot({ path: info.outputPath(`p12-queue-${count}.png`), fullPage: true, animations: 'disabled' })
  }
  await page.getByRole('button', { name: 'Route to development', exact: true }).click()
  await page.getByLabel('Routing reason').fill('Synthetic shared reading draft')
  await page.getByRole('button', { name: 'Read source', exact: true }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'List', exact: true }).click()
  const search = page.getByLabel('Find a question ID')
  await search.fill('income')
  await search.press('Enter')
  await page.locator('#quality-review-' + s.queue[0]).click()
  await page.getByRole('button', { name: 'Route to development', exact: true }).click()
  await expect(page.getByLabel('Routing reason')).toHaveValue('Synthetic shared reading draft')
})


