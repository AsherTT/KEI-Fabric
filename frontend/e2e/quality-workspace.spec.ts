import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const fixturePath = process.env.KEI_REVIEW_WORKSPACE_FIXTURE
const secret = process.env.KEI_REVIEW_WORKSPACE_SECRET
test.skip(!fixturePath || !secret, 'Requires the isolated Review01 fixture')

type Fixture = {
  member: string; reader: string; project: string; routed: string; verdict: string; missing: string;
  issue: string; issueSha: string; held: string; heldSha: string; controlReport: string; repairReport: string;
  normalReport: string; caseId: string;
}

async function fixture(): Promise<Fixture> { return JSON.parse(await readFile(fixturePath!, 'utf8')) }

async function login(page: Page, email: string) {
  const response = await page.request.post('/api/v1/auth/login', { data: { email, password: secret } })
  expect(response.status()).toBe(200)
}

function review(f: Fixture, lang: string, item: string) {
  return `/portal/projects/${f.project}/review?${new URLSearchParams({ lang, item })}`
}

function retest(f: Fixture, lang: string) {
  return `/portal/projects/${f.project}/retest?${new URLSearchParams({ lang, issue: f.issue, issue_sha: f.issueSha,
    retest: f.held, retest_sha: f.heldSha })}`
}

async function picture(page: Page, info: TestInfo, name: string) {
  await page.evaluate(async () => { window.scrollTo(0, 0); await document.fonts.ready })
  await page.screenshot({ path: info.outputPath(name + '.png'), fullPage: true, animations: 'disabled' })
}

test('P12 keeps per-action drafts and recovers a committed request with a dropped response', async ({ page }, info) => {
  const f = await fixture()
  await login(page, f.member)
  await page.goto(review(f, 'en', f.routed))
  await expect(page.locator('#review-question')).toBeVisible()
  const challenge = page.getByRole('button', { name: 'Challenge score', exact: true })
  const development = page.getByRole('button', { name: 'Route to development', exact: true })
  await challenge.click()
  await page.getByLabel('Routing reason').fill('Synthetic scoring evidence')
  await development.click()
  await page.getByLabel('Routing reason').fill('Synthetic development note')
  const source = page.getByRole('button', { name: 'Read source', exact: true })
  await source.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Read source' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(source).toBeFocused()
  await page.getByRole('button', { name: 'List', exact: true }).click()
  await page.locator('#quality-review-' + f.routed).click()
  await challenge.click()
  await expect(page.getByLabel('Routing reason')).toHaveValue('Synthetic scoring evidence')
  await page.route(`**/api/v1/projects/${f.project}/quality/reviews/${f.routed}/actions`, route => route.fulfill({
    status: 409, json: { code: 'REVIEW_VERSION_CONFLICT', detail: 'Synthetic version conflict' },
  }), { times: 1 })
  await page.getByRole('button', { name: 'Confirm routing', exact: true }).click()
  await expect(challenge).toBeEnabled()
  await expect(page.getByRole('alert')).toContainText('The review changed.')
  await development.click()
  await expect(page.getByLabel('Routing reason')).toHaveValue('Synthetic development note')

  let firstId: string | undefined
  await page.route(`**/api/v1/projects/${f.project}/quality/reviews/${f.routed}/actions`, async route => {
    const reply = await route.fetch()
    expect(reply.status()).toBe(200)
    firstId = (await reply.json()).entry.event_id
    await route.abort('failed')
  }, { times: 1 })
  await page.getByRole('button', { name: 'Confirm routing', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('unknown')
  const replay = page.waitForResponse(response => response.url().endsWith('/actions') && response.status() === 200)
  await page.getByRole('button', { name: 'Recover this request' }).click()
  expect((await (await replay).json()).entry.event_id).toBe(firstId)
  await expect(page.locator('.quality-route-status')).toContainText('Routing recorded')
  await picture(page, info, 'p12-routed')
  await page.getByRole('button', { name: 'Withdraw routing', exact: true }).click()
  await page.getByLabel('Withdrawal reason').fill('Synthetic verification complete')
  await page.getByRole('button', { name: 'Confirm withdrawal' }).click()
  await expect(challenge).toBeEnabled()
  await page.getByRole('button', { name: 'History', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('Routing withdrawn')
  await expect(page.getByRole('dialog')).toContainText('Synthetic development note')
})

test('P12 saves a human conclusion while preserving the original evidence and P01 status', async ({ page }, info) => {
  const f = await fixture()
  await login(page, f.member)
  await page.goto(review(f, 'en', f.verdict))
  const url = `/api/v1/projects/${f.project}/quality/reviews/${f.verdict}`
  const before = await page.request.get(url).then(r => r.json())
  await page.getByRole('button', { name: 'Fail', exact: true }).click()
  await page.getByLabel('Review reason').fill('Synthetic frozen discrepancy')
  let firstRequest: unknown
  let eventId: string
  await page.route(url + '/actions', async route => {
    firstRequest = route.request().postDataJSON()
    const response = await route.fetch()
    expect(response.status()).toBe(200)
    eventId = (await response.json()).entry.event_id
    await route.abort('failed')
  }, { times: 1 })
  await page.getByRole('button', { name: 'Confirm and continue', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('unknown')
  const wrote = page.waitForResponse(response => response.url().endsWith('/actions') && response.status() === 200)
  await page.getByRole('button', { name: 'Recover this request' }).click()
  const replay = await wrote
  const receipt = await replay.json()
  expect(replay.request().postDataJSON()).toEqual(firstRequest)
  expect(receipt).toMatchObject({ replayed: true, entry: { event_id: eventId!, outcome: 'fail' } })
  await expect.poll(async () => (await page.request.get(url.replace('/quality/', '/overview/')).then(r => r.json())).item.state)
    .toBe('closed')
  await page.goto(review(f, 'en', f.verdict))
  await expect(page.locator('.quality-review-editor')).toContainText('Human review failed')
  const readback = await page.request.get(url).then(r => r.json())
  expect(readback.evidence).toEqual(before.evidence)
  expect(readback.actions.filter((action: { action: string }) => action.action === 'opinion')).toHaveLength(1)
  expect(readback.facts.filter((fact: { action: string }) => fact.action === 'close')).toHaveLength(1)
  await picture(page, info, 'p12-confirmed')
})

test('P01 continues through the authorized P12 record and restores the exact review entry', async ({ page }) => {
  const f = await fixture()
  await login(page, f.member)
  await page.goto(`/portal/projects/${f.project}/overview?lang=en`)
  await page.locator('#p01-review-resume').click()
  const origin = page.locator('#p01-formal-review')
  const target = new URL((await origin.getAttribute('href'))!, 'http://127.0.0.1').searchParams.get('item')
  expect(target).toBeTruthy()
  await origin.click()
  await expect(page.locator('#review-question')).toBeVisible()
  await expect(page).toHaveURL(new RegExp('item=' + target))
  await page.getByRole('link', { name: 'Back to source', exact: true }).click()
  await expect(origin).toBeVisible()
  await expect(origin).toBeFocused()
})

test('P13 saves an authorized local pair and reopens the historical hold by identity', async ({ page }, info) => {
  const f = await fixture()
  await login(page, f.member)
  await page.goto(retest(f, 'en'))
  await expect(page.locator('.quality-retest-metrics')).toContainText('Historical hold')
  await page.getByRole('button', { name: 'Save a local retest', exact: true }).click()
  await page.getByLabel('Original normal control', { exact: true }).selectOption(f.controlReport)
  await page.getByLabel('Repair of the original regression', { exact: true }).selectOption(f.repairReport)
  await page.getByLabel('Normal control on the repair build', { exact: true }).selectOption(f.normalReport)
  const endpoint = `/api/v1/projects/${f.project}/quality/issues/${f.issue}/retests`
  const capture = '**' + endpoint
  let firstRequest: unknown
  let stored: unknown
  await page.route(capture, async route => {
    if (route.request().method() !== 'POST') return route.fallback()
    firstRequest = route.request().postDataJSON()
    const response = await route.fetch()
    expect(response.status()).toBe(200)
    stored = await response.json()
    await route.abort('failed')
  })
  await page.getByRole('button', { name: 'Confirm local retest', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('unknown')
  await page.unroute(capture)
  const submitted = page.waitForResponse(response => response.url().endsWith('/retests') && response.request().method() === 'POST')
  await page.getByRole('button', { name: 'Recover this request' }).click()
  const reply = await submitted
  expect(reply.status()).toBe(200)
  expect(reply.request().postDataJSON()).toEqual(firstRequest)
  expect(await reply.json()).toEqual(stored)
  const data = (await reply.json()).scenario
  expect(data.decision).toBeNull()
  expect(data.snapshot.results.assessment).toBe('eligible')
  await expect(page).toHaveURL(new RegExp(data.snapshot.id))
  await expect(page.locator('.quality-retest-metrics')).toContainText('Hold recommended')
  const preview = page.getByRole('button', { name: 'Why hold?', exact: true })
  await preview.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toContainText('No decision has been recorded.')
  await page.keyboard.press('Escape')
  await expect(preview).toBeFocused()
  await picture(page, info, 'p13-eligible-preview')
  await page.getByRole('button', { name: 'Compare questions', exact: true }).first().click()
  await expect(page.locator('.quality-pair').first()).toContainText(f.caseId)
  await expect(page.locator('.quality-pair').first()).toContainText('120 万元')
  await picture(page, info, 'p13-paired')
  await page.getByText('Retest history', { exact: false }).first().click()
  await page.locator('#quality-retest-' + f.held).click()
  await expect(page).toHaveURL(new RegExp(f.held))
  await page.goBack()
  await expect(page).toHaveURL(new RegExp(data.snapshot.id))
  const origin = page.locator('#retest-original-report')
  await origin.click()
  const check = page.locator('#report-check-income-amount')
  await expect(check).toBeVisible()
  await expect(check).toBeFocused()
  await page.getByRole('link', { name: 'Back to source', exact: true }).click()
  await expect(origin).toBeFocused()
  const history = await page.request.get(endpoint).then(response => response.json())
  expect(history.items.filter((row: { id: string }) => row.id === data.snapshot.id)).toHaveLength(1)
})

test('P12 and P13 expose truthful states in both languages at the four approved widths', async ({ page }, info) => {
  test.setTimeout(120_000)
  const f = await fixture()
  await login(page, f.member)
  for (const language of ['zh', 'en']) {
    for (const [width, height] of [[1920, 1080], [1440, 900], [1366, 768], [360, 780]]) {
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ reducedMotion: width === 360 ? 'reduce' : 'no-preference' })
      await page.goto(review(f, language, f.missing))
      await expect(page.locator('.quality-warning')).toContainText(language === 'zh' ? '依据不完整' : 'Evidence is incomplete')
      await expect(page.getByRole('button', { name: language === 'zh' ? '补充证据' : 'Collect evidence', exact: true })).toBeEnabled()
      await picture(page, info, `p12-${language}-${width}`)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await page.goto(retest(f, language))
      await expect(page.locator('.quality-retest-metrics')).toContainText(language === 'zh' ? '已记录暂缓' : 'Historical hold')
      await picture(page, info, `p13-${language}-${width}`)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
  }
})

test('revocation retires late private responses on both quality pages', async ({ page }, info) => {
  const f = await fixture()
  const seed = process.env.KEI_REVIEW_WORKSPACE_SEED!
  const python = process.env.KEI_REVIEW_WORKSPACE_PYTHON!
  const role = (value: string) => promisify(execFile)(python, ['-X', 'utf8', '-B', seed, value], { windowsHide: true })
  const checks: unknown[] = []
  await login(page, f.member)
  for (const [href, path] of [[review(f, 'en', f.routed), '/quality/reviews'], [retest(f, 'en'), '/quality/issues']]) {
    let release!: () => void
    let captured!: () => void
    const held = new Promise<void>(resolve => { release = resolve })
    const received = new Promise<void>(resolve => { captured = resolve })
    await page.route(url => url.pathname.endsWith(path), async route => {
      const response = await route.fetch()
      expect(response.status()).toBe(200)
      captured()
      await held
      try { await route.fulfill({ response }) } catch { /* The retired request may have been aborted. */ }
    }, { times: 1 })
    await page.goto(href)
    await received
    try {
      await role('revoke')
      await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      await expect(page.getByText('Project not found or access denied.')).toBeVisible()
      release()
      const frame = await page.evaluate(() => ({ review: Boolean(document.querySelector('.quality-review-question')),
        retest: Boolean(document.querySelector('.quality-retest-metrics')), modal: Boolean(document.querySelector('[role=dialog]')) }))
      expect(frame).toEqual({ review: false, retest: false, modal: false })
      checks.push(frame)
    } finally { release(); await role('restore') }
  }
  await info.attach('revoked-frames', { body: JSON.stringify(checks), contentType: 'application/json' })
})

test('quality history restores an open dialog safely for revoked and unchanged browser sessions', async ({ page }, info) => {
  test.setTimeout(110_000)
  const f = await fixture()
  const seed = process.env.KEI_REVIEW_WORKSPACE_SEED!
  const python = process.env.KEI_REVIEW_WORKSPACE_PYTHON!
  const role = (value: string) => promisify(execFile)(python, ['-X', 'utf8', '-B', seed, value], { windowsHide: true })
  await page.addInitScript(() => {
    window.addEventListener('pageshow', event => requestAnimationFrame(() => {
      const privateLayers = document.querySelectorAll(
        '.quality-review-question, .quality-retest-metrics, .quality-dialog, .quality-overlay, [role=dialog]',
      )
      const visible = [...privateLayers].some(layer => layer.getClientRects().length > 0 && getComputedStyle(layer).visibility === 'visible')
      sessionStorage.setItem('review01-first-frame', JSON.stringify({ path: location.pathname, persisted: event.persisted, visible }))
    }))
  })
  await login(page, f.member)
  const frames = []
  for (const [address, marker, trigger] of [
    [review(f, 'en', f.routed), '.quality-review-question', 'Read source'],
    [retest(f, 'en'), '.quality-retest-metrics', 'View historical evidence'],
  ]) {
    for (const revoked of [true, false]) {
      await page.goto(address)
      await expect(page.locator(marker)).toBeVisible()
      await page.getByRole('button', { name: trigger, exact: true }).click()
      await expect(page.locator('.quality-dialog')).toBeVisible()
      await page.evaluate(() => sessionStorage.removeItem('review01-first-frame'))
      await page.goto('/?lang=en')
      try {
        if (revoked) await role('revoke')
        await page.goBack({ waitUntil: 'commit', timeout: 12_000 })
        await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem('review01-first-frame') ?? '{}').path))
          .toBe(address.split('?')[0])
        const frame = await page.evaluate(() => JSON.parse(sessionStorage.getItem('review01-first-frame') ?? '{}'))
        expect(frame.visible).toBe(false)
        if (revoked) {
          await expect(page.getByText('Project not found or access denied.')).toBeVisible()
          await expect(page.locator('.quality-dialog')).toHaveCount(0)
        } else {
          await expect(page.locator(marker)).toBeVisible()
          if (await page.locator('.quality-dialog').isVisible()) await page.keyboard.press('Escape')
          await page.getByRole('button', { name: trigger, exact: true }).click()
          await expect(page.locator('.quality-dialog')).toBeVisible()
          await page.keyboard.press('Escape')
          await expect(page.getByRole('button', { name: trigger, exact: true })).toBeFocused()
        }
        frames.push({ ...frame, revoked, openAtDeparture: true })
      } finally { if (revoked) await role('restore') }
    }
  }
  await info.attach('history-first-frames', { body: JSON.stringify(frames), contentType: 'application/json' })
  test.skip(frames.some(frame => !frame.persisted), 'A native BFCache restore was unavailable for at least one page')
})

test('quality suppresses committed responses after project revocation or a different browser login', async ({ page }, info) => {
  test.setTimeout(90_000)
  const f = await fixture()
  const root = `/api/v1/projects/${f.project}/quality`
  const role = (value: string) => promisify(execFile)(process.env.KEI_REVIEW_WORKSPACE_PYTHON!,
    ['-X', 'utf8', '-B', process.env.KEI_REVIEW_WORKSPACE_SEED!, value], { windowsHide: true })
  const checks = []
  for (const kind of ['review', 'retest'] as const) {
    await login(page, f.member)
    const address = kind === 'review' ? review(f, 'en', f.routed) : retest(f, 'en')
    const endpoint = kind === 'review' ? `${root}/reviews/${f.routed}/actions` : `${root}/issues/${f.issue}/retests`
    await page.goto(address)
    if (kind === 'review') {
      await page.getByRole('button', { name: 'Pass', exact: true }).click()
      await page.getByLabel('Review reason').fill('Synthetic late opinion')
    } else {
      await page.getByRole('button', { name: 'Save a local retest', exact: true }).click()
      await page.getByLabel('Original normal control', { exact: true }).selectOption(f.controlReport)
      await page.getByLabel('Repair of the original regression', { exact: true }).selectOption(f.repairReport)
      await page.getByLabel('Normal control on the repair build', { exact: true }).selectOption(f.normalReport)
    }
    let release!: () => void
    let committed!: (identity: string) => void
    const held = new Promise<void>(resolve => { release = resolve })
    const received = new Promise<string>(resolve => { committed = resolve })
    const capture = '**' + endpoint
    await page.route(capture, async route => {
      if (route.request().method() !== 'POST') return route.fallback()
      const response = await route.fetch()
      expect(response.status()).toBe(200)
      const stored = await response.json()
      committed(kind === 'review' ? stored.entry.event_id : stored.scenario.snapshot.id)
      await held
      try { await route.fulfill({ response }) } catch { /* A retired request can be aborted. */ }
    })
    const submit = kind === 'review' ? 'Confirm and continue' : 'Confirm local retest'
    await page.getByRole('button', { name: submit }).click()
    const id = await received
    try {
      if (kind === 'review') {
        await role('revoke')
        await page.evaluate(() => window.dispatchEvent(new Event('focus')))
        await expect(page.getByText('Project not found or access denied.')).toBeVisible()
      } else {
        await login(page, f.reader)
        await page.evaluate(() => window.dispatchEvent(new Event('focus')))
        await expect(page.getByRole('button', { name: 'Save a local retest' })).toHaveCount(0)
      }
      release()
      await expect(page.getByRole('button', { name: 'Recover this request' })).toHaveCount(0)
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await expect(page.getByText('Synthetic late opinion')).toHaveCount(0)
      expect(page.url()).not.toContain(id)
    } finally {
      release()
      await page.unroute(capture)
      if (kind === 'review') await role('restore')
    }
    await login(page, f.member)
    const readPath = kind === 'review' ? endpoint.replace('/actions', '') : endpoint + '/' + id
    const readback = await page.request.get(readPath).then(response => response.json())
    if (kind === 'review') {
      expect(readback.actions.filter((action: { event_id: string }) => action.event_id === id)).toHaveLength(1)
    } else {
      expect(readback.scenario.snapshot.id).toBe(id)
      expect(readback.scenario.decision).toBeNull()
    }
    checks.push({ kind, id, readback: true })
  }
  await info.attach('late-writes', { body: JSON.stringify(checks), contentType: 'application/json' })
})
