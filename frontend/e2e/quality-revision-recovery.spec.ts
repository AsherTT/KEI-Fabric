import { expect, test, type Page } from '@playwright/test'
import { execFile } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'

const fixturePath = process.env.KEI_REVIEW_WORKSPACE_FIXTURE
const password = process.env.KEI_REVIEW_WORKSPACE_SECRET
const output = process.env.KEI_REVIEW_WORKSPACE_OUT
test.skip(!fixturePath || !password || !output, 'Requires the isolated review fixture')

type Fixture = {
  project: string; member: string; reader: string; verdict: string; routed: string; denial: string; switchAccount: string;
  paged?: { project: string; issue: string; issueSha: string; comparison: string; sha: string; cases: string[] }
}

async function fixture(): Promise<Fixture> { return JSON.parse(await readFile(fixturePath!, 'utf8')) }
async function login(page: Page, email: string) {
  expect((await page.request.post('/api/v1/auth/login', { data: { email, password } })).status()).toBe(200)
}
const portal = (id: string) => '/portal/projects/' + id
const api = (id: string) => '/api/v1/projects/' + id
const seed = (action: string, ...items: string[]) => promisify(execFile)(process.env.KEI_REVIEW_WORKSPACE_PYTHON!,
  ['-X', 'utf8', '-B', process.env.KEI_REVIEW_WORKSPACE_SEED!, action, ...items], { windowsHide: true })

async function loseOpinionReply(page: Page, path: string) {
  let received: { entry: { event_id: string }; current: { revision: number } }
  await page.route('**' + path + '/actions', async route => {
    const response = await route.fetch()
    expect(response.status()).toBe(200)
    received = await response.json()
    await route.abort('failed')
  }, { times: 1 })
  await page.getByRole('button', { name: 'Fail', exact: true }).click()
  await page.getByLabel('Review reason').fill('Synthetic pending opinion with a protected identity')
  await page.getByRole('button', { name: 'Confirm and continue', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('unknown')
  return received!
}

test('P01 pinned revision recovers one committed opinion after switching P12 views', async ({ page }, info) => {
  const f = await fixture()
  await login(page, f.member)
  await page.goto(portal(f.project) + '/overview?lang=en')
  await page.locator('#p01-review-resume').click()
  const origin = page.locator('#p01-formal-review')
  const link = new URL((await origin.getAttribute('href'))!, 'http://127.0.0.1')
  const id = link.searchParams.get('item')!
  const revision = Number(link.searchParams.get('revision'))
  expect(revision).toBeGreaterThan(0)
  const path = api(f.project) + '/quality/reviews/' + id
  const before = await page.request.get(path).then(response => response.json())
  await origin.click()
  await page.getByRole('button', { name: 'Pass', exact: true }).click()
  const reason = 'Synthetic original request after switching views'
  await page.getByLabel('Review reason').fill(reason)
  let first: unknown
  let committed: { entry: { event_id: string; close_revision: number } }
  await page.route('**' + path + '/actions', async route => {
    first = route.request().postDataJSON()
    const response = await route.fetch()
    expect(response.status()).toBe(200)
    committed = await response.json()
    await route.abort('failed')
  }, { times: 1 })
  await page.getByRole('button', { name: 'Confirm and continue', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('unknown')
  await page.getByRole('button', { name: 'List', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Review list' })).toBeVisible()
  await page.getByRole('button', { name: 'Questions', exact: true }).click()
  const saved = await page.request.get(path).then(response => response.json())
  const action = saved.actions.filter((row: { action: string }) => row.action === 'opinion')
  const close = saved.facts.filter((row: { revision: number }) => row.revision === revision + 1)
  expect(action).toHaveLength(1)
  expect(close).toMatchObject([{ action: 'close' }])
  expect(saved.evidence).toEqual(before.evidence)
  expect(saved.item.revision).toBe(revision + 1)
  await writeFile(join(output!, 'pinned-red-or-green.json'), JSON.stringify({
    item: id, originalRevision: revision, savedRevision: saved.item.revision, request: first, receipt: committed!.entry,
    route: page.url(), opinions: action.length, newCloseFacts: close.length,
  }, null, 2))
  await expect(page).toHaveURL(new RegExp('revision=' + revision + '(?:&|$)'))
  await expect(page.getByText(reason, { exact: false })).toHaveCount(0)
  const recover = page.getByRole('button', { name: 'Recover this request' })
  await expect(recover).toBeVisible()
  await page.screenshot({ path: info.outputPath('p12-pinned-receipt-pending.png'), fullPage: true, animations: 'disabled' })
  const repeated = page.waitForResponse(r => r.url().endsWith(path + '/actions') && r.request().method() === 'POST')
  await recover.click()
  const reply = await repeated
  expect(reply.request().postDataJSON()).toEqual(first)
  expect(reply.status()).toBe(200)
  expect(await reply.json()).toMatchObject({ replayed: true, entry: { event_id: committed!.entry.event_id } })
  await expect(page).toHaveURL(new RegExp('item=' + id))
  await expect(page.locator('#review-question')).toBeFocused()
  await expect(page.locator('.quality-review-editor')).toContainText('Human review passed')
  await expect(recover).toHaveCount(0)
  expect(await page.request.get(path).then(response => response.json())).toEqual(saved)
  await page.screenshot({ path: info.outputPath('p12-pinned-receipt-confirmed.png'), fullPage: true, animations: 'disabled' })
  await info.attach('pinned-replay', { body: JSON.stringify({ request: first, event: committed!.entry.event_id,
    close: committed!.entry.close_revision, focused: 'review-question', occurrences: 1 }), contentType: 'application/json' })
})

test('P13 lands on the exact candidate check when eight similar IDs precede the target', async ({ page }, info) => {
  const f = await fixture()
  test.skip(!f.paged, 'Requires exact page-two fixture')
  const data = f.paged!
  await login(page, f.member)
  await page.goto(portal(data.project) + '/retest?lang=en&issue=' + data.issue + '&issue_sha=' + data.issueSha)
  const origin = page.locator('#retest-original-problem')
  await expect(origin).toBeVisible()
  const response = await page.request.get(api(data.project) +
    '/overview/analysis/comparisons/' + data.comparison + '/selected?digest=' + data.sha)
  expect(response.status()).toBe(200)
  const projection = await response.json()
  expect(projection.pairs.map((pair: { case_id: string }) => pair.case_id)).toEqual(data.cases)
  expect(data.cases.filter(name => name.includes('income')).at(8)).toBe('income')
  await origin.click()
  await expect(page).toHaveURL(new RegExp(data.comparison + '/selected/' + data.sha))
  await writeFile(join(output!, 'comparison-address.json'), JSON.stringify({
    route: page.url(), comparison: data.comparison, projected: data.cases, pageOne: data.cases.slice(0, 8),
  }, null, 2))
  await expect(page.locator('#comparison-check-candidate-income-1')).toBeFocused()
  await expect(page.locator('#comparison-check-candidate-income-1')).toContainText('result:amount')
  await expect(page.getByText('The recorded comparison check could not be located.')).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('p13-comparison-precise-origin.png'), fullPage: true, animations: 'disabled' })
  await page.goBack()
  await expect(origin).toBeFocused()
  const ordinary = portal(data.project) + '/comparisons/' + data.comparison + '/selected/' + data.sha + '?lang=en&view=questions&q=income'
  await page.goto(ordinary)
  await expect(page.locator('.analysis-compare-question h3')).toHaveText(data.cases.slice(0, 8))
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(page.locator('.analysis-compare-question h3')).toHaveText(['income'])
  await page.goto(ordinary + '&evidence_case=income&evidence_round=2&evidence_check=result%3Aamount')
  await expect(page.getByText('The recorded comparison check could not be located.')).toBeVisible()
  await expect(page.locator('[id^="comparison-check-"]')).toHaveCount(0)
  await expect(page.locator('.analysis-compare-question h3')).toHaveText(data.cases.slice(0, 8))
})

test('P12 a wrong frozen anchor cannot recover an opinion that really committed', async ({ page }) => {
  const f = await fixture()
  await login(page, f.member)
  const address = portal(f.project) + '/review?lang=en&item=' + f.verdict + '&revision=1'
  const path = api(f.project) + '/quality/reviews/' + f.verdict
  await page.goto(address)
  let attempts = 0
  page.on('request', r => { if (r.method() === 'POST' && r.url().endsWith(path + '/actions')) attempts++ })
  const receipt = await loseOpinionReply(page, path)
  await page.evaluate(href => {
    window.history.pushState(window.history.state, '', href)
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }))
  }, address + '&criterion=wrong-anchor')
  await expect(page.getByText('The frozen reference does not match the evidence.', { exact: false })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Recover this request' })).toHaveCount(0)
  await expect(page.getByText('Synthetic pending opinion with a protected identity', { exact: false })).toHaveCount(0)
  expect(attempts).toBe(1)
  const saved = await page.request.get(path).then(response => response.json())
  expect(saved.actions.map((row: { event_id: string }) => row.event_id)).toEqual([receipt.entry.event_id])
})

test('P12 reopening and reassigning a closed item retires its pending opinion', async ({ page }) => {
  const f = await fixture()
  await login(page, f.member)
  const address = portal(f.project) + '/review?lang=en&item=' + f.routed + '&revision=1'
  const path = api(f.project) + '/quality/reviews/' + f.routed
  await page.goto(address)
  let attempted = 0
  page.on('request', r => { if (r.method() === 'POST' && r.url().endsWith(path + '/actions')) attempted++ })
  const receipt = await loseOpinionReply(page, path)
  await page.getByRole('button', { name: 'List', exact: true }).click()
  await seed('reopen-opinion', f.routed)
  const reopened = await page.request.get(path).then(r => r.json())
  expect(reopened.item.revision).toBe(receipt.current.revision + 1)
  expect(reopened.actions).toHaveLength(1)
  await page.getByRole('button', { name: 'Questions', exact: true }).click()
  await expect(page.getByText('The frozen reference does not match the evidence.', { exact: false })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Recover this request' })).toHaveCount(0)
  await page.getByRole('button', { name: 'List', exact: true }).click()
  await seed('assign-next', f.routed)
  await page.getByRole('button', { name: 'Questions', exact: true }).click()
  await expect(page.getByText('The record is unavailable or access is denied.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Recover this request' })).toHaveCount(0)
  expect((await page.request.get(path)).status()).toBe(404)
  expect(attempted).toBe(1)
})

test('P12 membership loss clears the pending opinion before the same user returns', async ({ page }) => {
  const f = await fixture()
  await login(page, f.member)
  const path = api(f.project) + '/quality/reviews/' + f.denial
  const address = portal(f.project) + '/review?lang=en&item=' + f.denial + '&revision=1'
  await page.goto(address)
  const receipt = await loseOpinionReply(page, path)
  try {
    await seed('revoke')
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.getByText('Project not found or access denied.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Recover this request' })).toHaveCount(0)
    expect((await page.request.get(path)).status()).toBe(404)
  } finally { await seed('restore') }
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByText('The frozen reference does not match the evidence.', { exact: false })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Recover this request' })).toHaveCount(0)
  const after = await page.request.get(path).then(response => response.json())
  expect(after.actions.filter((row: { event_id: string }) => row.event_id === receipt.entry.event_id)).toHaveLength(1)
})

test('P12 a different browser login cannot recover the prior user’s opinion', async ({ page }) => {
  const f = await fixture()
  await login(page, f.member)
  const path = api(f.project) + '/quality/reviews/' + f.switchAccount
  await page.goto(portal(f.project) + '/review?lang=en&item=' + f.switchAccount + '&revision=1')
  const receipt = await loseOpinionReply(page, path)
  await login(page, f.reader)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByText('The record is unavailable or access is denied.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Recover this request' })).toHaveCount(0)
  await expect(page.getByText('Synthetic pending opinion with a protected identity', { exact: false })).toHaveCount(0)
  expect((await page.request.get(path)).status()).toBe(404)
  await login(page, f.member)
  const saved = await page.request.get(path).then(response => response.json())
  expect(saved.actions.filter((row: { event_id: string }) => row.event_id === receipt.entry.event_id)).toHaveLength(1)
})

