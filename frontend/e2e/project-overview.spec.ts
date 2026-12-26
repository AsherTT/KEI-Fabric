import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { promisify } from 'node:util'

const owner = 'p01-browser@example.test'
const secret = process.env.KEI_P01_SECRET!
const out = process.env.KEI_P01_RUN!
const project = 'p01-finance'
const empty = 'p01-empty'
const overview = (id: string, lang: string) => '/portal/projects/' + id + '/overview?lang=' + lang
const resultsPath = '/api/v1/projects/' + project + '/overview/results'

test.skip(!out || !secret, 'Requires isolated P01 database and accounts')

async function signIn(page: Page) {
  const session = await page.request.post('/api/v1/auth/login', { data: { email: owner, password: secret } })
  expect(session.status()).toBe(200)
}

async function picture(page: Page, info: TestInfo, name: string) {
  await page.evaluate(async () => { await document.fonts.ready })
  await page.screenshot({ path: info.outputPath(name + '.png'), fullPage: true, animations: 'disabled' })
}

function fixtureMembership(action: 'readonly' | 'revoke' | 'restore') {
  return promisify(execFile)(process.env.KEI_P01_PYTHON!, [
    '-X', 'utf8', '-B', resolve(out, '../seed-p01.py'), action,
  ], { env: process.env, windowsHide: true })
}

async function switchProject(page: Page, projectId: string) {
  await page.getByRole('button', { name: /Switch project/ }).click()
  await page.getByRole('menuitem').filter({ has: page.getByText(projectId, { exact: true }) }).click()
  await expect(page).toHaveURL(new RegExp('/portal/projects/' + projectId + '/overview'))
}

async function holdRead(page: Page, match: (url: URL) => boolean) {
  let release!: () => void
  let capture!: (event: { url: string; status: number; body: Record<string, unknown> }) => void
  let finish!: (delivered: boolean) => void
  const waiting = new Promise<void>(done => { release = done })
  const received = new Promise<Parameters<typeof capture>[0]>(done => { capture = done })
  const delivery = new Promise<boolean>(done => { finish = done })
  await page.route(match, async route => {
    const result = await route.fetch()
    const body = await result.json()
    capture({ url: new URL(result.url()).pathname + new URL(result.url()).search, status: result.status(), body })
    await waiting
    try {
      await route.fulfill({ status: result.status(), json: body })
      finish(true)
    } catch {
      finish(false)
    }
  }, { times: 1 })
  return { received, release, delivery }
}

async function inspectFrames(page: Page) {
  return await page.evaluate(() => new Promise<Array<{
    score: string | null; dialog: string | null; ghost: boolean; focus: string; route: string
  }>>(resolve => {
    const frames: Array<{ score: string | null; dialog: string | null; ghost: boolean; focus: string; route: string }> = []
    function track() {
      frames.push({
        score: document.querySelector('.p01-score strong')?.textContent ?? null,
        dialog: document.querySelector('.p01-popup')?.textContent ?? null,
        ghost: !!document.querySelector('.turn-stage[data-travel]'),
        focus: document.activeElement?.id ?? '',
        route: location.pathname,
      })
      if (frames.length === 6) resolve(frames)
      else requestAnimationFrame(track)
    }
    requestAnimationFrame(track)
  }))
}

test('P01 restores the verified overview after browser Back from New evaluation', async ({ page }, info) => {
  await page.setViewportSize({ width: 800, height: 560 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await signIn(page)
  await page.goto(overview(project, 'en'))
  const six = page.getByRole('radio', { name: 'Last 6', exact: true })
  const score = page.locator('.p01-score strong')
  await expect(score).toHaveText('50.0%')
  await six.click()
  await page.locator('#p01-basis').click()
  await page.getByRole('button', { name: /Judged questions/ }).click()
  await page.keyboard.press('Escape')
  const point = page.locator('.p01-chart-point').nth(2)
  await point.click()
  const pointId = await point.getAttribute('id')
  const link = page.getByRole('link', { name: 'New evaluation', exact: true })
  await page.evaluate(() => window.scrollTo(0, 120))
  const scroll = await page.evaluate(() => window.scrollY)
  expect(scroll).toBeGreaterThan(0)
  await link.evaluate(element => (element as HTMLElement).focus({ preventScroll: true }))
  await picture(page, info, 'before-leaving')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/evaluations\/new/)
  await page.goBack()
  await expect(page).toHaveURL(/\/overview/)
  await expect(score).toBeVisible()
  await picture(page, info, 'after-back')
  await expect.soft(score).toHaveText('66.7%', { timeout: 2500 })
  await expect.soft(six).toHaveAttribute('aria-checked', 'true', { timeout: 2500 })
  await expect.soft(page.locator('#' + pointId)).toHaveAttribute('aria-expanded', 'true', { timeout: 2500 })
  await expect.soft(link).toBeFocused({ timeout: 2500 })
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scroll)
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('P01 narrow approved layout follows reading and keyboard order through 920 CSS px', async ({ page }, info) => {
  await page.setViewportSize({ width: 440, height: 780 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await signIn(page)
  await page.goto(overview(reviewProject, 'en'))
  const resume = page.getByRole('button', { name: /Resume review/ })
  const viewRuns = page.getByRole('button', { name: 'View runs', exact: true })
  await expect(resume).toBeVisible()
  for (const width of [440, 920]) {
    await page.setViewportSize({ width, height: 780 })
    await picture(page, info, 'product-narrow-' + width)
    const cards = await page.locator('.p01-dashboard .p01-card').evaluateAll(items => items.map(item => ({
      heading: item.querySelector('h2')?.textContent, top: item.getBoundingClientRect().top,
    })))
    expect.soft(cards.map(card => card.heading)).toEqual(['Latest evaluation', 'Action items', 'Recent runs'])
    expect.soft(cards[0].top).toBeLessThan(cards[1].top)
    expect.soft(cards[1].top).toBeLessThan(cards[2].top)
    await resume.focus()
    await page.keyboard.press('Tab')
    await expect.soft(viewRuns).toBeFocused({ timeout: 2000 })
  }
})

test('P01 app return uses the verified visit once and Back and Forward retire old controls', async ({ page }, info) => {
  await signIn(page)
  await page.goto(overview(project, 'en'))
  const create = page.getByRole('link', { name: 'New evaluation', exact: true })
  await page.getByRole('radio', { name: 'Last 6', exact: true }).click()
  await page.locator('#p01-basis').click()
  await page.getByRole('button', { name: /Judged questions/ }).click()
  await page.keyboard.press('Escape')
  await expect(page.locator('.p01-score strong')).toHaveText('66.7%')
  await create.click()
  await page.getByRole('button', { name: '切换中文', exact: true }).click()
  await expect(page).toHaveURL(/lang=zh/)
  await expect(page.getByRole('link', { name: '返回项目总览', exact: true })).toBeVisible()
  await page.locator('.workspace-locale').click()
  await expect(page).toHaveURL(/lang=en/)
  const pending = await holdRead(page, url => url.pathname === resultsPath && url.searchParams.has('pinned'))
  await page.getByRole('link', { name: 'Back to overview', exact: true }).click()
  try {
    const read = await pending.received
    expect(read.status).toBe(200)
    await expect(page.locator('.p01-score strong')).toHaveCount(0)
    await expect(page.locator('.p01-chart-point')).toHaveCount(0)
    await expect(create).not.toBeFocused()
    expect(await inspectFrames(page)).toEqual(expect.arrayContaining([
      expect.objectContaining({ score: null, dialog: null, ghost: false }),
    ]))
  } finally { pending.release() }
  expect(await pending.delivery).toBe(true)
  await expect(page.locator('.p01-score strong')).toHaveText('66.7%')
  await expect(create).toBeFocused()
  await page.goForward()
  await expect(page).toHaveURL(/\/evaluations\/new/)
  await expect(page.getByRole('link', { name: 'Back to overview', exact: true })).toHaveCount(0)
  await page.goBack()
  await expect(page.locator('.p01-score strong')).toHaveText('50.0%')
  await expect(page.getByRole('radio', { name: 'Last 12', exact: true })).toHaveAttribute('aria-checked', 'true')
  await expect(create).not.toBeFocused()
  await picture(page, info, 'return-entry-already-consumed')
})

test('P01 revoked project cannot restore the saved overview behind Back', async ({ page }, info) => {
  await signIn(page)
  await page.goto(overview(project, 'en'))
  await page.getByRole('radio', { name: 'Last 6', exact: true }).click()
  await page.locator('.p01-chart-point').last().click()
  await page.getByRole('link', { name: 'New evaluation', exact: true }).click()
  await expect(page.getByRole('link', { name: 'Back to overview', exact: true })).toBeVisible()
  await fixtureMembership('revoke')
  try {
    await page.goBack()
    const frames = await inspectFrames(page)
    expect(frames.every(frame => !frame.score && !frame.dialog && !frame.ghost && frame.focus !== 'p01-new-evaluation')).toBe(true)
    await expect(page.locator('.p01-chart-point')).toHaveCount(0)
    await expect(page.getByRole('status').filter({ hasText: 'Project not found or access denied.' })).toBeVisible()
    await picture(page, info, 'revoked-on-back')
    await info.attach('return-frames', { body: JSON.stringify(frames), contentType: 'application/json' })
  } finally { await fixtureMembership('restore') }
})

test('P01 layout follows the approved grid in both languages across breakpoints', async ({ page, context }, info) => {
  test.setTimeout(120_000)
  const prototype = process.env.P01_PROTOTYPE
  expect(prototype).toBeTruthy()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await signIn(page)
  const approved = await context.newPage()
  await approved.emulateMedia({ reducedMotion: 'reduce' })
  const measurements = []
  const geometry = (surface: Page, selectors: string[]) => surface.evaluate(parts => parts.map(selector => {
    const element = document.querySelector(selector)!
    const rect = element.getBoundingClientRect()
    return { top: rect.top + scrollY, left: rect.left, right: rect.right, width: rect.width, bottom: rect.bottom + scrollY }
  }), selectors)
  try {
    for (const language of ['zh', 'en']) {
      const en = language === 'en'
      await page.goto(overview(reviewProject, language))
      await approved.goto(prototype + '?lang=' + language + '#overview')
      const resume = page.locator('#p01-review-resume')
      await expect(resume).toBeVisible()
      await expect(approved.locator('.dashboard .summary')).toBeVisible()
      for (const width of [360, 440, 441, 820, 821, 920, 921, 1440]) {
        const label = `${language}-${width}`
        await page.setViewportSize({ width, height: 760 })
        await approved.setViewportSize({ width, height: 760 })
        const product = await geometry(page, ['.p01-summary', '.p01-tasks', '.p01-recent', '.p01-hero h1', '.p01-actions'])
        const reference = await geometry(approved, ['.dashboard .summary', '.dashboard .tasks', '.dashboard .recent', '.hero h1', '.hero .actions'])
        measurements.push({ label, product, reference })
        for (const [summary, tasks, recent, title, actions] of [product, reference]) {
          if (width <= 920) {
            expect.soft(summary.top, label).toBeLessThan(tasks.top)
            expect.soft(tasks.top, label).toBeLessThan(recent.top)
            expect.soft(summary.left, label).toBe(tasks.left)
          } else {
            expect.soft(summary.top, label).toBe(tasks.top)
            expect.soft(summary.right, label).toBeLessThan(tasks.left)
            expect.soft(summary.left, label).toBe(recent.left)
          }
          expect.soft(title.bottom, label).toBeLessThan(actions.top)
          expect.soft(actions.right, label).toBeLessThanOrEqual(width)
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
        await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); scrollTo(0, 0) })
        await picture(page, info, `product-${label}`)
        await picture(approved, info, `approved-${label}`)
        await resume.focus()
        await page.keyboard.press('Tab')
        await expect(page.locator('#p01-all-runs')).toBeFocused()
      }
      await page.setViewportSize({ width: 920, height: 550 })
      await page.getByRole('radio', { name: en ? 'Last 6' : '近 6 次', exact: true }).click()
      const point = page.locator('.p01-chart-point').first()
      await point.click()
      await page.evaluate(() => scrollTo(0, 72))
      for (const width of [921, 920]) {
        await page.setViewportSize({ width, height: 550 })
        await expect(point).toBeFocused()
        await expect(point).toHaveAttribute('aria-expanded', 'true')
        expect(await page.evaluate(() => scrollY)).toBe(72)
      }
      await resume.focus()
      await page.keyboard.press('Enter')
      await expect(page.getByRole('dialog')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(resume).toBeFocused()
    }
    await info.attach('viewport-geometry', { body: JSON.stringify(measurements, null, 2), contentType: 'application/json' })
  } finally { await approved.close() }
})

const sameProjectReader = 'p01-same-project@example.test'
const mePath = '/api/v1/auth/me'

async function leaveWithOverviewSelection(page: Page, id = project) {
  await page.setViewportSize({ width: 800, height: 560 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await signIn(page)
  await page.goto(overview(id, 'en'))
  await page.getByRole('radio', { name: 'Last 6', exact: true }).click()
  await page.locator('#p01-basis').click()
  await page.getByRole('button', { name: /Judged questions/ }).click()
  await page.keyboard.press('Escape')
  await expect(page.locator('.p01-score strong')).toHaveText('66.7%')
  const point = page.locator('.p01-chart-point').nth(id === project ? 2 : 0)
  await point.click()
  const pointId = await point.getAttribute('id')
  await page.evaluate(() => scrollTo(0, 120))
  const scroll = await page.evaluate(() => scrollY)
  expect(scroll).toBeGreaterThan(0)
  const historyIndex = await page.evaluate(() => history.state.idx as number)
  await page.locator('#p01-new-evaluation').evaluate(element => (element as HTMLElement).focus({ preventScroll: true }))
  await page.keyboard.press('Enter')
  await expect(page.getByRole('link', { name: 'Back to overview', exact: true })).toBeVisible()
  return { point: page.locator('#' + pointId), scroll, historyIndex }
}

async function browserLogin(page: Page, email: string) {
  const status = await page.evaluate(async ({ email, password }) => (await fetch('/api/v1/auth/login', {
    method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })).status, { email, password: secret })
  expect(status).toBe(200)
  const me = await page.request.get(mePath)
  expect(me.status()).toBe(200)
  const session = await me.json()
  expect(session.authenticated && session.user.email).toBe(email)
  return { login: status, me: me.status(), email: session.user.email }
}

function refuseCookieReads() {
  Object.defineProperty(document, 'cookie', {
    configurable: true, get() { throw new DOMException('Cookie read refused', 'SecurityError') },
  })
}

function returnRequests(page: Page) {
  const requests: string[] = []
  page.on('request', request => {
    const url = new URL(request.url())
    if (url.pathname === mePath || url.pathname === '/api/v1/projects' || url.pathname === resultsPath) {
      requests.push(url.pathname + url.search)
    }
  })
  return requests
}

async function expectDefaultOverview(page: Page, info: TestInfo, requests: string[]) {
  await expect(page.locator('.p01-score strong')).toBeVisible()
  await info.attach('return-state', { body: JSON.stringify({ requests, frames: await inspectFrames(page),
    scroll: await page.evaluate(() => scrollY) }), contentType: 'application/json' })
  await page.screenshot({ path: info.outputPath('return-overview.png'), animations: 'disabled' })
  await expect.soft(page.locator('.p01-score strong')).toHaveText('50.0%', { timeout: 2000 })
  await expect.soft(page.getByRole('radio', { name: 'Last 12', exact: true })).toHaveAttribute('aria-checked', 'true', { timeout: 2000 })
  await expect.soft(page.locator('.p01-chart-point[aria-expanded="true"]')).toHaveCount(0, { timeout: 2000 })
  await expect.soft(page.locator('#p01-new-evaluation')).not.toBeFocused({ timeout: 2000 })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect.soft(await page.evaluate(() => scrollY)).toBe(0)
  expect(requests.some(path => path.includes('pinned='))).toBe(false)
}

test('P01 waits for renewed authorization before reissuing a saved overview request', async ({ page, context }, info) => {
  const sibling = await context.newPage()
  await sibling.goto('/api/v1/health')
  await page.bringToFront()
  await leaveWithOverviewSelection(page)
  const visibility = (state: DocumentVisibilityState) => page.evaluate(value => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value })
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
  }, state)
  const requests = returnRequests(page)
  const pinned = await holdRead(page, url => url.pathname === resultsPath && url.searchParams.has('pinned'))
  await page.goBack()
  let reactivated: number
  try {
    expect((await pinned.received).status).toBe(200)
    expect(requests[0]).toBe(mePath)
    await visibility('hidden')
    await browserLogin(sibling, sameProjectReader)
    reactivated = requests.length
  } finally {
    pinned.release()
  }
  expect(await pinned.delivery).toBe(true)
  const identity = await holdRead(page, url => url.pathname === mePath)
  const projects = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/projects' && response.ok())
  const accountChecks = await page.evaluateHandle(() => {
    const samples: Array<string | null> = []
    const observer = new MutationObserver(() => {
      if (document.visibilityState !== 'visible' ||
          document.querySelector('#content [role="status"]')?.textContent !== 'Checking project access…') return
      samples.push(document.querySelector('.workspace-avatar, .workspace-account-name')?.textContent ?? null)
    })
    observer.observe(document.body, { subtree: true, childList: true, characterData: true })
    return { samples, observer }
  })
  await visibility('visible')
  try {
    expect(await identity.received).toMatchObject({ status: 200, body: { user: { email: sameProjectReader } } })
    await projects
    expect((await inspectFrames(page)).every(frame => !frame.score && !frame.dialog)).toBe(true)
    expect(requests.slice(reactivated).some(path => path.startsWith(resultsPath))).toBe(false)
    const confirmingAccounts = await accountChecks.evaluate(({ samples, observer }) => {
      observer.disconnect()
      return samples
    })
    expect(confirmingAccounts.length).toBeGreaterThan(0)
    expect(confirmingAccounts.every(account => account === null)).toBe(true)
  } finally {
    identity.release()
  }
  expect(await identity.delivery).toBe(true)
  await expectDefaultOverview(page, info, requests.slice(reactivated))
  await expect(page.getByRole('button', { name: 'Account menu · Other reader' })).toBeVisible()
  await info.attach('renewed-authorization-requests', {
    body: JSON.stringify({ beforeActivation: requests.slice(0, reactivated), afterActivation: requests.slice(reactivated) }),
    contentType: 'application/json',
  })
})

test('B-1 E account switch in New evaluation survives focus and browser Back', async ({ page }, info) => {
  await leaveWithOverviewSelection(page)
  const switched = await browserLogin(page, sameProjectReader)
  const focused = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/projects' && response.ok())
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await focused
  const requests = returnRequests(page)
  await page.goBack()
  await expect(page).toHaveURL(/\/overview/)
  await info.attach('switch-receipt', { body: JSON.stringify(switched), contentType: 'application/json' })
  await expectDefaultOverview(page, info, requests)
  expect(requests[0]).toBe(mePath)
})

test('B-1 waits for real account identity on Back without a notification', async ({ page }, info) => {
  await leaveWithOverviewSelection(page)
  await browserLogin(page, sameProjectReader)
  const pending = await holdRead(page, url => url.pathname === mePath)
  const requests = returnRequests(page)
  await page.goBack()
  try {
    const read = await pending.received
    expect(read.status).toBe(200)
    expect(read.body.user).toMatchObject({ email: sameProjectReader })
    expect(requests).toEqual([mePath])
    const frames = await inspectFrames(page)
    expect(frames.every(frame => !frame.score && !frame.dialog && !frame.ghost && frame.focus !== 'p01-new-evaluation')).toBe(true)
    await expect(page.locator('.workspace-overview, .p01-chart-point')).toHaveCount(0)
    await page.screenshot({ path: info.outputPath('identity-held.png'), animations: 'disabled' })
  } finally { pending.release() }
  expect(await pending.delivery).toBe(true)
  await expectDefaultOverview(page, info, requests)
  expect(requests.filter(path => path === mePath)).toHaveLength(1)
  expect(requests.findIndex(path => path.startsWith('/api/v1/projects') && !path.startsWith(resultsPath))).toBeGreaterThan(0)
})

for (const { label, switches } of [
  { label: 'discards a late identity on Back after a silent two-tab switch', switches: [sameProjectReader] },
  { label: 'keeps the return concealed when the last identity retry is stale', switches: [sameProjectReader, owner, sameProjectReader] },
]) {
  test('D-1 ' + label, async ({ page, context }, info) => {
    const sibling = await context.newPage()
    await sibling.goto('/api/v1/health')
    await leaveWithOverviewSelection(page)
    const requests = returnRequests(page)
    const deliveries = []
    let held = await holdRead(page, url => url.pathname === mePath)
    await page.goBack()
    let previous = owner
    for (const [index, email] of switches.entries()) {
      let next: typeof held | undefined
      try {
        const read = await held.received
        expect(read).toMatchObject({ status: 200, body: { authenticated: true, user: { email: previous } } })
        await expect(page.getByRole('status')).toHaveText('Checking your session…')
        await expect(page.locator('.workspace-avatar, .p01-chart-point, .p01-popup')).toHaveCount(0)
        expect(await page.evaluate(() => document.activeElement?.id)).not.toBe('p01-new-evaluation')
        expect(requests).toEqual(Array(index + 1).fill(mePath))
        const switched = await browserLogin(sibling, email)
        deliveries.push({ received: read.status, previous, switched })
        if (index + 1 < switches.length) next = await holdRead(page, url => url.pathname === mePath)
      } finally {
        held.release()
      }
      expect(await held.delivery).toBe(true)
      previous = email
      if (next) held = next
    }
    await info.attach('identity-deliveries', { body: JSON.stringify(deliveries), contentType: 'application/json' })
    if (switches.length > 1) {
      await expect(page.getByRole('status')).toHaveText('Unable to check your session.')
      expect(requests).toEqual(switches.map(() => mePath))
      await expect(page.locator('.workspace-avatar, .workspace-overview, .p01-popup')).toHaveCount(0)
      await page.screenshot({ path: info.outputPath('identity-retries-exhausted.png'), animations: 'disabled' })
      await page.getByRole('button', { name: 'Retry', exact: true }).click()
    }
    await expectDefaultOverview(page, info, requests)
    await expect(page.getByRole('button', { name: 'Account menu · Other reader' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Account menu · Fabric' })).toHaveCount(0)
  })
}

test('B-1 app return clears old state after a silent account switch', async ({ page }, info) => {
  await leaveWithOverviewSelection(page)
  await browserLogin(page, sameProjectReader)
  const requests = returnRequests(page)
  await page.getByRole('link', { name: 'Back to overview', exact: true }).click()
  await expectDefaultOverview(page, info, requests)
  expect(requests[0]).toBe(mePath)
})

for (const { label, target, becomesUnreadable } of [
  { label: 'same-project switch', target: sameProjectReader, becomesUnreadable: false },
  { label: 'switch to an account without access', target: 'p01-alternate@example.test', becomesUnreadable: true },
  { label: 'silent sign-out', target: null, becomesUnreadable: false },
  { label: 'same account', target: owner, becomesUnreadable: false },
]) {
  test('P01 unreadable return identity keeps the view concealed after ' + label, async ({ page, context }, info) => {
    const sibling = await context.newPage()
    await sibling.goto('/api/v1/health')
    const { point, scroll } = await leaveWithOverviewSelection(page)
    if (!becomesUnreadable) await page.evaluate(refuseCookieReads)
    const requests = returnRequests(page)
    const held = await holdRead(page, url => url.pathname === mePath)
    await page.goBack()
    try {
      const read = await held.received
      expect(read).toMatchObject({ status: 200, body: { authenticated: true, user: { email: owner } } })
      if (becomesUnreadable) await page.evaluate(refuseCookieReads)
      if (target) {
        await browserLogin(sibling, target)
      } else {
        const status = await sibling.evaluate(async () => (await fetch('/api/v1/auth/logout', { method: 'POST' })).status)
        expect(status).toBe(204)
        const me = await sibling.request.get(mePath)
        expect(me.status()).toBe(200)
        expect(await me.json()).toEqual({ authenticated: false, user: null })
      }
    } finally {
      held.release()
    }
    expect(await held.delivery).toBe(true)
    const failed = page.getByRole('status').filter({ hasText: 'Unable to check your session.' })
    await expect(failed).toBeVisible()
    await expect(page.locator('.workspace-avatar, .workspace-overview, .p01-popup')).toHaveCount(0)
    expect(requests).toEqual(becomesUnreadable ? [mePath, mePath] : [mePath])
    const retry = page.getByRole('button', { name: 'Retry', exact: true })
    if (target === owner) {
      const reconfirmation = page.waitForResponse(response => new URL(response.url()).pathname === mePath)
      await retry.click()
      expect((await reconfirmation).status()).toBe(200)
      await expect(failed).toBeVisible()
      expect(requests).toEqual([mePath, mePath])
    }
    await page.evaluate(() => { Reflect.deleteProperty(document, 'cookie') })
    await retry.click()
    if (target === sameProjectReader) {
      await expectDefaultOverview(page, info, requests)
      await expect(page.getByRole('button', { name: 'Account menu · Other reader' })).toBeVisible()
    } else if (target === owner) {
      await expect(page.locator('.p01-score strong')).toHaveText('66.7%')
      await expect(point).toHaveAttribute('aria-expanded', 'true')
      await expect(page.locator('#p01-new-evaluation')).toBeFocused()
      await expect.poll(() => page.evaluate(() => scrollY)).toBe(scroll)
    } else {
      await expect(page.getByRole('status').filter({ hasText: target
        ? 'Project not found or access denied.' : 'Sign in to view your accessible projects.' })).toBeVisible()
      expect(requests.some(path => path.startsWith(resultsPath))).toBe(false)
    }
  })
}

test('P01 ordinary sign-in remains available when the revision is unreadable', async ({ page }) => {
  await page.addInitScript(refuseCookieReads)
  await page.goto('/login?lang=en&next=' + encodeURIComponent(overview(project, 'en')))
  await page.getByLabel('Work email or local username', { exact: true }).fill(owner)
  await page.getByLabel('Password', { exact: true }).fill(secret)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL(/\/overview\?lang=en$/)
  await expect(page.getByRole('button', { name: 'Account menu · Fabric' })).toBeVisible()
  await expect(page.locator('.p01-score strong')).toHaveText('50.0%')
})

test('P01 a readable legacy session without a revision restores the same view', async ({ page, context }) => {
  const { point, scroll } = await leaveWithOverviewSelection(page)
  await context.clearCookies({ name: 'kei_auth_revision' })
  expect(await page.evaluate(() => document.cookie.includes('kei_auth_revision='))).toBe(false)
  const requests = returnRequests(page)
  await page.goBack()
  await expect(page.locator('.p01-score strong')).toHaveText('66.7%')
  await expect(point).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator('#p01-new-evaluation')).toBeFocused()
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(scroll)
  expect(requests.filter(path => path === mePath)).toEqual([mePath])
})

test('P01 an unavailable pinned result retires the saved position and range', async ({ page }, info) => {
  await leaveWithOverviewSelection(page)
  await page.route(url => url.pathname === resultsPath && url.searchParams.has('pinned'), async route => {
    const response = await route.fetch()
    expect(response.status()).toBe(200)
    const result = await response.json()
    await route.fulfill({ response, json: { ...result, latest: null, trend: [], scope_unavailable: true } })
  }, { times: 1 })
  const requests = returnRequests(page)
  await page.goBack()
  await expect(page.locator('.p01-score strong')).toHaveText('50.0%')
  await expect(page.getByRole('radio', { name: 'Last 12', exact: true })).toHaveAttribute('aria-checked', 'true')
  await expect(page.locator('.p01-chart-point[aria-expanded="true"]')).toHaveCount(0)
  await expect(page.locator('#p01-new-evaluation')).not.toBeFocused()
  expect(await page.evaluate(() => scrollY)).toBe(0)
  const reads = requests.filter(path => path.startsWith(resultsPath))
  expect(reads.filter(path => path.includes('pinned='))).toHaveLength(1)
  expect(reads[0]).toContain('pinned=')
  expect(reads[1]).not.toContain('pinned=')
  await info.attach('invalidated-window-requests', { body: JSON.stringify(reads), contentType: 'application/json' })
})

test('B-1 rejects the former scope after switching to an account without project access', async ({ page }) => {
  await leaveWithOverviewSelection(page)
  await browserLogin(page, 'p01-alternate@example.test')
  const requests = returnRequests(page)
  await page.goBack()
  await expect(page.getByRole('status').filter({ hasText: 'Project not found or access denied.' })).toBeVisible()
  await expect(page.locator('.workspace-overview, .p01-chart-point, .p01-popup')).toHaveCount(0)
  expect(requests[0]).toBe(mePath)
  expect(requests.some(path => path.startsWith(resultsPath))).toBe(false)
})

test('B-1 failed identity read hides return state and Retry can restore the same account', async ({ page }, info) => {
  const { point, scroll } = await leaveWithOverviewSelection(page)
  const requests = returnRequests(page)
  await page.route(url => url.pathname === mePath, route => route.fulfill({ status: 503, json: {} }), { times: 1 })
  await page.goBack()
  await expect(page.getByRole('status').filter({ hasText: 'Unable to check your session.' })).toBeVisible()
  expect(requests).toEqual([mePath])
  await expect(page.locator('.workspace-overview, .p01-chart-point, .p01-popup')).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('identity-error.png'), animations: 'disabled' })
  await page.getByRole('button', { name: 'Retry', exact: true }).click()
  await expect(page.locator('.p01-score strong')).toHaveText('66.7%')
  await expect(point).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator('#p01-new-evaluation')).toBeFocused()
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(scroll)
  expect(requests.filter(path => path === mePath)).toHaveLength(2)
})

test('B-1 E2 real logout and new login never restore the former account', async ({ page }, info) => {
  const { historyIndex } = await leaveWithOverviewSelection(page)
  await page.getByRole('button', { name: /Account menu/ }).click()
  const logout = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/auth/logout' &&
    response.request().method() === 'POST')
  await page.getByRole('menuitem', { name: 'Sign out', exact: true }).click()
  const logoutResponse = await logout
  expect(logoutResponse.ok()).toBe(true)
  const visitor = page.getByRole('link', { name: 'Sign in to workspace', exact: true })
  await expect(visitor).toBeVisible()
  const guest = await page.request.get(mePath)
  expect(guest.status()).toBe(200)
  expect(await guest.json()).toMatchObject({ authenticated: false })
  await expect(page.locator('.workspace-overview, .p01-popup')).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('visitor-after-logout.png'), animations: 'disabled' })

  await visitor.click()
  await page.getByLabel('Work email or local username', { exact: true }).fill(sameProjectReader)
  await page.getByLabel('Password', { exact: true }).fill(secret)
  const login = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/auth/login' &&
    response.request().method() === 'POST')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  const loginResponse = await login
  expect(loginResponse.status()).toBe(200)
  await expect(page.getByRole('button', { name: /Account menu.*Other reader/ })).toBeVisible()
  const alternate = await page.request.get(mePath)
  expect(alternate.status()).toBe(200)
  expect(await alternate.json()).toMatchObject({ authenticated: true, user: { email: sameProjectReader } })
  const delta = await page.evaluate(origin => origin - history.state.idx, historyIndex)
  expect(delta).toBeLessThan(0)
  const requests = returnRequests(page)
  await page.evaluate(steps => history.go(steps), delta)
  await expect(page).toHaveURL(/\/overview/)
  await expectDefaultOverview(page, info, requests)
  await info.attach('actual-auth-responses', { body: JSON.stringify({ logout: logoutResponse.status(),
    guest: guest.status(), login: loginResponse.status(), alternate: alternate.status() }), contentType: 'application/json' })
})

type LateOverviewRead = { status?: number; aborted?: boolean; delivered?: boolean; release?: () => void }

test('B-1 ignores a real old overview response released after a verified switch', async ({ page }, info) => {
  await leaveWithOverviewSelection(page)
  await page.evaluate(resultsPath => {
    const testWindow = window as Window & { lateOverview?: LateOverviewRead }
    const held: LateOverviewRead = {}
    testWindow.lateOverview = held
    const fetch = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.origin)
      const response = await fetch(input, init)
      if (held.status || url.pathname !== resultsPath || !url.searchParams.has('pinned')) return response
      held.status = response.status
      init?.signal?.addEventListener('abort', () => { held.aborted = true }, { once: true })
      await new Promise<void>(done => { held.release = done })
      held.delivered = true
      return response
    }
  }, resultsPath)
  await page.goBack()
  await page.waitForFunction(() => (window as Window & { lateOverview?: LateOverviewRead }).lateOverview?.status === 200)
  await page.goForward()
  await expect(page).toHaveURL(/\/evaluations\/new/)
  await browserLogin(page, sameProjectReader)
  const requests = returnRequests(page)
  await page.goBack()
  await expectDefaultOverview(page, info, requests)
  const late = await page.evaluate(async () => {
    const held = (window as Window & { lateOverview?: LateOverviewRead }).lateOverview
    if (!held) throw new Error('Old overview response was never held')
    held.release?.()
    await new Promise<void>(done => requestAnimationFrame(() => done()))
    return { status: held.status, aborted: held.aborted, delivered: held.delivered }
  })
  expect(late).toEqual({ status: 200, aborted: true, delivered: true })
  const frames = await inspectFrames(page)
  expect(frames.every(frame => frame.score === '50.0%' && !frame.dialog && !frame.ghost && frame.focus !== 'p01-new-evaluation')).toBe(true)
  await info.attach('late-200-released', { body: JSON.stringify({ late, frames }), contentType: 'application/json' })
})

test('B-1 cancels the pending identity read when Back is abandoned for Forward', async ({ page }, info) => {
  await leaveWithOverviewSelection(page)
  const pending = await holdRead(page, url => url.pathname === mePath)
  await page.goBack()
  const response = await pending.received
  expect(response.status).toBe(200)
  const canceled = page.waitForEvent('requestfailed', request => new URL(request.url()).pathname === mePath)
  try {
    await page.goForward()
    await expect(page).toHaveURL(/\/evaluations\/new/)
    const request = await canceled
    expect(request.failure()?.errorText).toContain('ERR_ABORTED')
    await info.attach('identity-request-canceled', { body: JSON.stringify({ path: response.url,
      upstreamStatus: response.status, error: request.failure()?.errorText }), contentType: 'application/json' })
  } finally { pending.release() }
  await expect(page.locator('.p01-chart-point, .p01-popup')).toHaveCount(0)
})

test('B-1 same-account Back restores the pinned window and updates recent results', async ({ page }, info) => {
  const id = 'p01-return-window'
  const { point, scroll } = await leaveWithOverviewSelection(page, id)
  const seeded = await promisify(execFile)(process.env.KEI_P01_PYTHON!, [
    '-X', 'utf8', '-B', resolve(out, '../seed-p01.py'), 'advance-return',
  ], { env: process.env, windowsHide: true })
  const freshId = seeded.stdout.trim()
  const pinned = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname === `/api/v1/projects/${id}/overview/results` && url.searchParams.has('pinned') && response.ok()
  })
  await page.goBack()
  const result = await (await pinned).json()
  expect(result.trend).toHaveLength(1)
  expect(result.latest.id).not.toBe(freshId)
  expect(result.recent[0].id).toBe(freshId)
  await expect(page.locator('.p01-score strong')).toHaveText('66.7%')
  await expect(point).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator('#p01-new-evaluation')).toBeFocused()
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(scroll)
  await expect(page.locator('#p01-score-result-' + freshId)).toBeVisible()
  await info.attach('fixed-window-current-recent', { body: JSON.stringify(result), contentType: 'application/json' })
})

for (const { width, height } of [{ width: 1440, height: 900 }, { width: 360, height: 780 }]) {
  for (const language of ['zh', 'en']) {
    test(`P01 frozen result, drill-down and empty ${language} ${width}`, async ({ page }, info) => {
      const en = language === 'en'
      await page.setViewportSize({ width, height })
      if (width === 360) await page.emulateMedia({ reducedMotion: 'reduce' })
      await signIn(page)
      const requests: Array<{ url: string; method: string; status: number }> = []
      page.on('response', response => {
        const url = new URL(response.url())
        if (url.pathname.startsWith('/api/')) requests.push({
          url: url.pathname + url.search, method: response.request().method(), status: response.status(),
        })
      })
      const response = page.waitForResponse(row => new URL(row.url()).pathname === resultsPath && row.ok())
      await page.goto(overview(project, language))
      const frozen = await (await response).json()
      expect(frozen.latest.counts).toEqual({ total: 4, passed: 2, failed: 1, pending: 1 })
      expect(frozen.trend).toHaveLength(12)
      expect(frozen.recent).toHaveLength(3)
      await expect(page.locator('.p01-metrics strong')).toHaveText(['4', '2', '1', '1'])
      await expect(page.locator('.p01-score strong')).toHaveText('50.0%')
      await expect(page.locator('.p01-latest small')).toContainText('年度财报问答')
      const recent = page.getByRole('table', { name: en ? 'Recent evaluation results' : '最近评测成绩' })
      await expect(recent.locator('tbody tr')).toHaveCount(3)
      await expect(recent.locator('tbody tr').first().locator('td')).toHaveText(['v2', '2', '1', '—', '50.0%'])
      await expect(recent.locator('tbody td:first-child')).toHaveText(['v2', 'v3', 'v2'])
      await expect(recent.locator('progress').first()).toHaveAttribute('value', '50')
      await expect(page.locator('.workspace-footer')).toHaveCount(0)
      await expect(page.locator('.p01-chart-point')).toHaveCount(12)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await picture(page, info, 'normal')

      const firstResult = recent.getByRole('button').first()
      await firstResult.focus()
      await page.keyboard.press('Enter')
      await expect(page.getByRole('dialog', { name: en ? 'Evaluation report' : '评测报告' })
        .getByText(frozen.recent[0].id + ' · current')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(firstResult).toBeFocused()
      const comparison = page.locator('#p01-compare')
      await comparison.click()
      const compareDialog = page.getByRole('dialog', { name: en ? 'Compare versions' : '版本比较' })
      await expect(compareDialog.locator('.p01-paired-comparison')).toBeVisible()
      await expect(compareDialog.locator('.p01-detail-rows > details')).toHaveCount(4)
      await compareDialog.locator('.p01-detail-rows > details > summary').first().click()
      await expect(compareDialog.getByRole('region', { name: en ? 'Baseline evidence' : '基线原证据' })).toBeVisible()
      await expect(compareDialog.getByRole('region', { name: en ? 'Candidate evidence' : '候选原证据' })).toBeVisible()
      await picture(page, info, 'comparison')
      if (width === 360) {
        const conditions = compareDialog.getByRole('heading', { name: en ? 'Comparison conditions' : '比较条件' }).first()
        await conditions.scrollIntoViewIfNeeded()
        await expect(conditions).toBeInViewport()
        expect(await compareDialog.evaluate(node => node.scrollTop)).toBeGreaterThan(0)
        expect(await compareDialog.evaluate(node => node.scrollWidth)).toBeLessThanOrEqual(width)
        await picture(page, info, 'comparison-scrolled')
      }
      await page.keyboard.press('Escape')
      await expect(comparison).toBeFocused()

      const basis = page.getByRole('button', { name: en ? 'Check calculation' : '核对口径' })
      await basis.click()
      let dialog = page.getByRole('dialog')
      await expect(dialog.getByText('50.0%')).toBeVisible()
      await expect(dialog.getByText('66.7%')).toBeVisible()
      await dialog.getByRole('button', { name: en ? /Judged questions/ : /已判题目/ }).click()
      await picture(page, info, 'basis')
      await page.keyboard.press('Escape')
      await expect(basis).toBeFocused()
      await expect(page.locator('.p01-score strong')).toHaveText('66.7%')

      await page.getByRole('radio', { name: en ? 'Last 6' : '近 6 次' }).click()
      await expect(page.locator('.p01-chart-point')).toHaveCount(6)
      await expect(page.locator('.p01-chart-point[data-missing="true"]')).toHaveCount(1)
      const point = page.locator('.p01-chart-point').last()
      for (let index = 0; index < 6; index++) await page.keyboard.press('Tab')
      await expect(point).toBeFocused()
      await page.keyboard.press('Enter')
      const drill = page.getByRole('button', { name: en ? 'View result' : '查看当次明细' })
      if (width === 360) await page.evaluate(() => window.scrollTo(0, 150))
      await drill.scrollIntoViewIfNeeded()
      const sourceScroll = await page.evaluate(() => window.scrollY)
      if (width === 360) expect(sourceScroll).toBeGreaterThan(0)
      await drill.click()
      dialog = page.getByRole('dialog')
      await expect(dialog.getByText(frozen.latest.id + ' · current')).toBeVisible()
      await expect(dialog.locator('.p01-detail-rows > details')).toHaveCount(4)
      const first = dialog.locator('.p01-detail-rows > details').first()
      await first.locator('summary').first().click()
      await first.getByText(en ? 'View recorded answer and source' : '查看原答和运行来源').click()
      await expect(first.locator('.p01-answer')).toHaveText('120 万元')
      await picture(page, info, 'result-source')
      await dialog.getByRole('button', { name: /subset/ }).click()
      await expect(dialog.getByText(frozen.latest.id + ' · subset')).toBeVisible()
      await expect(dialog.locator('.p01-detail-rows [data-verdict="pending"]')).toHaveCount(3)
      await page.goBack({ waitUntil: 'commit' })
      await expect(dialog).toHaveCount(0)
      await expect(point).toBeFocused()
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(sourceScroll)
      const returnedPoint = await point.getAttribute('id')
      await expect(page.locator('.p01-chart-point')).toHaveCount(6)

      await page.getByRole('link', { name: en ? 'Open test set' : '打开评测集' }).click()
      await expect(page).toHaveURL(new RegExp('/portal/projects/' + project + '/sets'))
      await page.getByRole('link', { name: /年度财报问答/ }).click()
      await expect(page.getByText(en ? 'Full version 4' : '整版题目 4', { exact: true })).toBeVisible()
      await page.goBack()
      await page.goBack()
      await expect(page).toHaveURL(overview(project, language))
      dialog = page.getByRole('dialog')
      await page.getByRole('button', { name: en ? 'View runs' : '全部运行', exact: true }).click()
      await expect(dialog.locator('.p01-run-row')).toHaveCount(30)
      await dialog.getByRole('button', { name: en ? 'Next page' : '后一页' }).click()
      await expect(dialog.getByRole('button', { name: en ? 'Previous page' : '前一页' })).toBeVisible()
      await dialog.locator('.p01-run-row').first().click()
      await expect(dialog.locator('.p01-answer')).toBeVisible()
      await page.keyboard.press('Escape')
      await picture(page, info, 'returned')
      await page.getByRole('link', { name: en ? 'New evaluation' : '新建评测' }).click()
      await expect(page).toHaveURL(new RegExp('/portal/projects/' + project + '/evaluations/new'))
      await page.goto(overview(empty, language))
      await expect(page.getByText(en ? 'No traceable frozen evaluation results yet.' : '暂无可回查的冻结评测结果。')).toBeVisible()
      await expect(page.locator('.p01-metrics strong')).toHaveText(['—', '—', '—', '—'])
      await picture(page, info, 'empty')
      expect(requests.filter(request => request.method !== 'GET')).toEqual([])
      await info.attach('requests', { body: JSON.stringify(requests, null, 2), contentType: 'application/json' })
      await info.attach('results', { body: JSON.stringify(frozen, null, 2), contentType: 'application/json' })
      await info.attach('scroll-return', { body: JSON.stringify({
        sourceScroll, point: returnedPoint,
      }), contentType: 'application/json' })
    })

    test(`P01 loading and independent failure recovery ${language} ${width}`, async ({ page }, info) => {
      const en = language === 'en'
      await page.setViewportSize({ width, height })
      await signIn(page)
      let finish!: () => void
      const held = new Promise<void>(done => { finish = done })
      await page.route('**' + resultsPath, async route => {
        await held
        await route.fulfill({ status: 503, json: { detail: 'P01 controlled failure' } })
      }, { times: 1 })
      await page.goto(overview(project, language))
      try {
        await expect(page.locator('.p01-summary').getByRole('status')).toHaveText(en ? 'Loading…' : '正在读取…')
        await expect(page.locator('.p01-recent .p01-activity-row')).toHaveCount(3)
        await picture(page, info, 'loading')
      } finally { finish() }
      await expect(page.locator('.p01-summary').getByRole('status')).toContainText(en ? 'Unable to load' : '暂时无法读取')
      await expect(page.locator('.p01-metrics')).toHaveCount(0)
      await picture(page, info, 'failure')
      await page.locator('.p01-summary').getByRole('button', { name: en ? 'Retry' : '重试读取' }).click()
      await expect(page.locator('.p01-score strong')).toHaveText('50.0%')
      await expect(page.locator('.p01-score-table tbody tr')).toHaveCount(3)
    })
  }
}

const reviewProject = 'p01-review'
const reviewPath = '/api/v1/projects/' + reviewProject + '/overview/reviews'

function reviewFixture(action: string) {
  return promisify(execFile)(process.env.KEI_P01_PYTHON!, [
    '-X', 'utf8', '-B', resolve(out, '../seed-review.py'), action,
  ], { env: process.env, windowsHide: true })
}

for (const { width, height } of [{ width: 1440, height: 900 }, { width: 360, height: 780 }]) {
  for (const language of ['zh', 'en']) {
    test(`P01 review queue, original evidence and focus return ${language} ${width}`, async ({ page }, info) => {
      const en = language === 'en'
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await signIn(page)
      const fixture = JSON.parse(await readFile(resolve(out, 'review-fixture.json'), 'utf8')) as { open: string }
      const requests: Array<{ url: string; method: string; status: number }> = []
      page.on('response', response => {
        const url = new URL(response.url())
        if (url.pathname.includes('/api/v1/projects/')) requests.push({
          url: url.pathname + url.search, method: response.request().method(), status: response.status(),
        })
      })
      const records = (await reviewFixture('count')).stdout.trim()
      await page.goto(overview(reviewProject, language))
      const queue = page.locator('#p01-review-all')
      const assigned = page.locator('#p01-review-' + fixture.open)
      const resume = page.locator('#p01-review-resume')
      await expect(queue).toHaveText(en ? 'All 2' : '全部 2 项')
      await expect(page.locator('#p01-metric-pending')).toContainText(en ? 'In review' : '待复核')
      await expect(page.locator('.p01-score strong')).toHaveText('50.0%')
      await expect(page.locator('.p01-score-table th').first()).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
      if (width === 1440) await expect(page.locator('#workspace-review-sidebar small')).toHaveText('2')
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await picture(page, info, 'review-overview')
      const dialog = page.getByRole('dialog')
      const metric = page.locator('#p01-metric-pending')
      await metric.click()
      await expect(dialog.locator('.p01-review-row')).toHaveCount(1)
      await expect(dialog.locator('#p01-review-detail-' + fixture.open)).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(metric).toBeFocused()
      await queue.click()
      await expect(dialog.locator('.p01-review-row')).toHaveCount(2)
      const listRow = dialog.locator('#p01-review-detail-' + fixture.open)
      await listRow.click()
      await expect(dialog.locator('.p01-answer')).toHaveText('120 万元')
      await expect(dialog.locator('.p01-source')).toContainText('citation-page')
      await picture(page, info, 'review-evidence')
      await dialog.getByRole('button', { name: en ? 'Back to reviews' : '返回复核列表' }).click()
      await expect(listRow).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(queue).toBeFocused()
      await assigned.click()
      await expect(dialog.locator('.p01-answer')).toHaveText('120 万元')
      await page.keyboard.press('Escape')
      await expect(assigned).toBeFocused()
      const continueRead = page.waitForResponse(row => row.url().includes(fixture.open + '?continuation=true&revision=1'))
      await resume.click()
      expect((await continueRead).status()).toBe(200)
      await expect(dialog.locator('.p01-answer')).toHaveText('120 万元')
      await picture(page, info, 'review-continue')
      await page.keyboard.press('Escape')
      await expect(resume).toBeFocused()
      await picture(page, info, 'review-return')
      await page.locator('#p01-basis').click()
      await dialog.getByRole('button', { name: /已判题目|Judged questions/ }).click()
      await expect(dialog).toContainText('66.7%')
      await expect(dialog).toContainText('2 / 3')
      await page.keyboard.press('Escape')
      await expect(page.locator('.p01-score strong')).toHaveText('66.7%')
      expect((await reviewFixture('count')).stdout.trim()).toBe(records)
      expect(requests.every(row => row.method === 'GET')).toBe(true)
      await info.attach('review-readbacks', { body: JSON.stringify(requests), contentType: 'application/json' })
    })
  }
}

test('P01 review read failure, permission, close and reopen', async ({ page, context }, info) => {
  await signIn(page)
  const fixture = JSON.parse(await readFile(resolve(out, 'review-fixture.json'), 'utf8')) as { open: string }
  const isQueue = (url: URL) => url.pathname === reviewPath && url.search === ''
  await page.route(isQueue, route => route.fulfill({ status: 503, json: { detail: 'synthetic review read failure' } }), { times: 1 })
  await page.goto(overview(reviewProject, 'en'))
  await expect(page.locator('.p01-score strong')).toHaveText('50.0%')
  const aside = page.locator('.p01-tasks')
  await expect(aside.getByRole('status').filter({ hasText: 'Unable to load' })).toBeVisible()
  await expect(page.locator('#p01-review-resume')).toHaveCount(0)
  await picture(page, info, 'review-error')
  await aside.getByRole('button', { name: 'Retry' }).click()
  const resume = page.locator('#p01-review-resume')
  await expect(resume).toBeVisible()
  await resume.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator('.p01-answer')).toHaveText('120 万元')
  await reviewFixture('close')
  await page.keyboard.press('Escape')
  await expect(resume).toHaveCount(0)
  await expect(page.locator('#p01-review-all')).toHaveText('All 1')
  await page.evaluate(() => history.forward())
  await expect(dialog).toContainText('unavailable or access is required')
  await expect(dialog.locator('.p01-answer')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.locator('#p01-review-all').click()
  await dialog.getByRole('button', { name: 'Closed and revoked' }).click()
  await dialog.locator('#p01-review-detail-' + fixture.open).click()
  await expect(dialog.locator('.p01-answer')).toHaveText('120 万元')
  await expect(dialog.locator('.p01-row').first()).toContainText('Closed')
  await reviewFixture('reopen')
  await page.keyboard.press('Escape')
  await expect(resume).toBeVisible()
  await expect(page.locator('#p01-review-all')).toHaveText('All 2')

  await context.clearCookies()
  const reader = await page.request.post('/api/v1/auth/login', {
    data: { email: 'p01-alternate@example.test', password: secret },
  })
  expect(reader.status()).toBe(200)
  await page.goto(overview(reviewProject, 'en'))
  await expect(page.locator('#p01-review-all')).toHaveText('All 1')
  await expect(resume).toHaveCount(0)
  await expect(page.locator('#p01-review-' + fixture.open)).toHaveCount(0)
  expect((await page.request.get(reviewPath + '/' + fixture.open)).status()).toBe(404)
  await page.locator('.p01-review-row').first().click()
  await expect(dialog.locator('.p01-answer')).toBeVisible()
  await expect(dialog.locator('.p01-row').first()).toContainText('Unassigned')
})

test('P01 missing detail is independent of project access and valid summary', async ({ page }, info) => {
  await signIn(page)
  await page.goto(overview(project, 'en'))
  await expect(page.locator('.p01-score strong')).toHaveText('50.0%')
  const detail = (url: URL) => url.pathname.startsWith(resultsPath + '/comparison/')
  const denied = page.waitForResponse(response => detail(new URL(response.url())) && response.status() === 404)
  let reads = 0
  await page.route(detail, route => {
    reads++
    return route.fulfill({ status: 404, json: { detail: 'Fixture source no longer available' } })
  })
  await page.getByRole('button', { name: 'Report', exact: true }).click()
  await denied
  await expect(page.getByRole('dialog').getByRole('status')).toHaveText(
    'This record is unavailable or access is required.')
  expect(reads).toBe(1)
  await picture(page, info, 'missing-detail')
  await page.keyboard.press('Escape')
  await expect(page.locator('.p01-score strong')).toHaveText('50.0%')
  await expect(page.getByRole('button', { name: 'Report', exact: true })).toBeFocused()
})

for (const { width, height, font } of [{ width: 1920, height: 1080, font: 52 }, { width: 1366, height: 768, font: 32 }]) {
  for (const language of ['zh', 'en']) {
    test(`P01 hero typography and single point ${language} ${width}`, async ({ page }, info) => {
      await page.setViewportSize({ width, height })
      await signIn(page)
      await page.goto(overview(project, language))
      await expect(page.locator('.p01-hero h1')).toHaveCSS('font-size', font + 'px')
      await expect(page.locator('.p01-chart-point')).toHaveCount(12)
      await picture(page, info, 'desktop')
      await page.goto(overview(reviewProject, language))
      await expect(page.locator('#p01-review-resume')).toBeVisible()
      await expect(page.locator('#p01-review-all')).toContainText('2')
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await picture(page, info, 'desktop-review')
      await page.goto(overview('p01-single', language))
      await expect(page.locator('.p01-chart-point')).toHaveCount(1)
      await expect(page.locator('.p01-score strong')).toHaveText('50.0%')
      await expect(page.locator('.p01-trend-line')).toHaveCount(0)
      await picture(page, info, 'single')
    })
  }
}

test('P01 revocation closes stored detail and clears private chart', async ({ page }, info) => {
  await signIn(page)
  const downgraded = await fixtureMembership('readonly')
  try {
    await page.goto(overview(project, 'en'))
    await expect(page.locator('.p01-score strong')).toHaveText('50.0%')
    await page.getByRole('button', { name: 'Report', exact: true }).click()
    await expect(page.getByRole('dialog').locator('.p01-detail-rows > details')).toHaveCount(4)
    await fixtureMembership('revoke')
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.getByText('Project not found or access denied.')).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.locator('.p01-chart-point')).toHaveCount(0)
    await expect(page.locator('.turn-ghost')).not.toBeVisible()
    await picture(page, info, 'revoked')
    await info.attach('membership-role', { body: downgraded.stdout.trim(), contentType: 'text/plain' })
  } finally { await fixtureMembership('restore') }
})

test('P01 comparable regression reaches the executed question evidence', async ({ page }, info) => {
  await signIn(page)
  await page.goto(overview('p01-regression', 'en'))
  await expect(page.locator('.p01-metrics strong')).toHaveText(['1', '0', '1', '0'])
  await expect(page.locator('.p01-score strong')).toHaveText('0.0%')
  await expect(page.getByText('Baseline 100.0%')).toBeVisible()
  const action = page.getByRole('button', { name: /1 regressed question\b/ })
  await expect(action).toBeVisible()
  await picture(page, info, 'regression')
  await action.click()
  const dialog = page.getByRole('dialog', { name: 'Regressed questions' })
  const question = dialog.locator('.p01-detail-rows > details')
  await expect(question).toHaveCount(1)
  await question.locator('summary').first().click()
  const baseline = question.getByRole('region', { name: 'Baseline evidence' })
  const candidate = question.getByRole('region', { name: 'Candidate evidence' })
  await expect(candidate.getByText('Execution outcome · first_success')).toBeVisible()
  await baseline.getByText('View recorded answer and source').click()
  await expect(baseline.locator('.p01-answer')).toContainText('120 万元')
  await candidate.getByText('View recorded answer and source').click()
  await expect(candidate.locator('.p01-answer')).toContainText('30 万元')
  await picture(page, info, 'regression-source')
  await page.keyboard.press('Escape')
  await expect(action).toBeFocused()
})

test('P01 persisted BFCache return conceals the overview and external dialog after revocation', async ({ page }, info) => {
  await signIn(page)
  await page.goto(overview(project, 'en'))
  await page.getByRole('button', { name: 'Check calculation' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.evaluate(() => {
    const capture = (phase: string, persisted: boolean) => {
      const canPaint = (selector: string) => {
        const node = document.querySelector(selector)
        return node !== null && getComputedStyle(node).visibility === 'visible' && node.getClientRects().length > 0
      }
      const logs = JSON.parse(sessionStorage.getItem('p01-evidence-frames') ?? '[]')
      logs.push({ phase, persisted, score: canPaint('.p01-score'), dialog: canPaint('[data-overview-layer]') })
      sessionStorage.setItem('p01-evidence-frames', JSON.stringify(logs))
    }
    window.addEventListener('pagehide', event => capture('pagehide', event.persisted))
    window.addEventListener('pageshow', event => {
      capture('pageshow', event.persisted)
      requestAnimationFrame(() => capture('first-frame', event.persisted))
    })
  })
  await page.goto('/?lang=en')
  await fixtureMembership('revoke')
  try {
    await page.goBack({ waitUntil: 'commit' })
    await expect(page.getByText('Project not found or access denied.')).toBeVisible()
    const logs = await page.evaluate(() => JSON.parse(sessionStorage.getItem('p01-evidence-frames') ?? '[]'))
    await info.attach('bfcache-frames', { body: JSON.stringify(logs, null, 2), contentType: 'application/json' })
    expect(logs).toEqual([
      { phase: 'pagehide', persisted: true, score: false, dialog: false },
      { phase: 'pageshow', persisted: true, score: false, dialog: false },
      { phase: 'first-frame', persisted: true, score: false, dialog: false },
    ])
  } finally { await fixtureMembership('restore') }
})

test('P01 status denominator reads cancelled trial, missing evidence and zero judged scope', async ({ page }, info) => {
  await signIn(page)
  await page.goto(overview('p01-states', 'en'))
  await expect(page.locator('.p01-metrics strong')).toHaveText(['6', '0', '1', '5'])
  await expect(page.locator('.p01-score strong')).toHaveText('0.0%')
  await page.getByRole('button', { name: 'Report', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('0/6 · 0.0%')).toBeVisible()
  await expect(dialog.getByText('0/1 · 0.0%')).toBeVisible()
  const skipped = dialog.locator('.p01-detail-rows > details').filter({ hasText: 'income' })
  await skipped.locator('summary').first().click()
  await skipped.getByText('View trial batch').click()
  await expect(skipped.getByText('Cancelled', { exact: true })).toBeVisible()
  await expect(skipped.getByText('Attempts · 0')).toBeVisible()
  const unknown = dialog.locator('.p01-detail-rows > details').filter({ hasText: 'unknown-execution' })
  await unknown.locator('summary').first().click()
  await unknown.getByText('View recorded answer and source').click()
  await expect(unknown.getByText('Execution status unknown')).toBeVisible()
  await dialog.getByRole('button', { name: /no-judged/ }).click()
  await expect(dialog.getByText('0/0 · —')).toBeVisible()
  await expect(dialog.locator('.p01-detail-rows > details')).toHaveCount(6)
  await expect(dialog.getByText('out-of-scope')).toHaveCount(0)
  await picture(page, info, 'state-denominator')
})

test('P01 late summary, activity and detail remain scoped through A B A', async ({ page }, info) => {
  test.setTimeout(90_000)
  const a = 'p01-race'
  const root = '/api/v1/projects/' + a + '/overview'
  await signIn(page)
  await page.goto(overview(a, 'en'))
  await expect(page.locator('.p01-score strong')).toHaveText('50.0%')
  const detail = await holdRead(page, url => url.pathname.startsWith(root + '/results/comparison/'))
  await page.getByRole('button', { name: 'Report', exact: true }).click()
  const oldDetail = await detail.received
  await page.keyboard.press('Escape')
  await switchProject(page, empty)
  const results = await holdRead(page, url => url.pathname === root + '/results')
  const runs = await holdRead(page, url => url.pathname === root + '/runs')
  try {
    await switchProject(page, a)
    const [oldResult, oldRuns] = await Promise.all([results.received, runs.received])
    expect([oldResult.status, oldRuns.status, oldDetail.status]).toEqual([200, 200, 200])
    await switchProject(page, empty)
    await expect(page.locator('.p01-metrics strong')).toHaveText(['—', '—', '—', '—'])
    const update = await promisify(execFile)(process.env.KEI_P01_PYTHON!, [
      '-X', 'utf8', '-B', resolve(out, '../seed-p01.py'), 'advance-race',
    ], { env: process.env, windowsHide: true })
    const freshId = update.stdout.trim()
    expect(freshId).toMatch(/^[a-f0-9-]{36}$/)
    await switchProject(page, a)
    await expect(page.locator('.p01-score strong')).toHaveText('100.0%')
    await page.getByRole('button', { name: 'View runs', exact: true }).click()
    const first = page.getByRole('dialog').locator('.p01-run-row').first()
    await expect(first).toHaveAttribute('id', /race-new-v2-/)
    results.release()
    runs.release()
    const resultDelivery = await results.delivery
    const runDelivery = await runs.delivery
    await expect(first).toHaveAttribute('id', /race-new-v2-/)
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Report', exact: true }).click()
    const fresh = page.getByRole('dialog').getByText(freshId + ' · current')
    await expect(fresh).toBeVisible()
    detail.release()
    const detailDelivery = await detail.delivery
    const frames = await inspectFrames(page)
    for (const frame of frames) {
      expect(frame.score).toBe('100.0%')
      expect(frame.dialog).toContain(freshId)
      expect(frame.dialog).not.toContain(oldDetail.url.split('?')[0].split('/').at(-1))
      expect(frame.ghost).toBe(false)
    }
    await info.attach('project-delay', { body: JSON.stringify({
      freshId, oldDetail, oldResult, oldRuns, resultDelivery, runDelivery, detailDelivery, frames,
    }), contentType: 'application/json' })
  } finally {
    results.release()
    runs.release()
    detail.release()
  }
})

test('P01 late result, activity and detail stay hidden after a real two-tab account switch', async ({ page, context }, info) => {
  test.setTimeout(90_000)
  await signIn(page)
  await page.goto(overview(project, 'en'))
  const before = await (await page.request.get('/api/v1/auth/me')).json()
  await expect(page.locator('.p01-score strong')).toHaveText('50.0%')
  const detail = await holdRead(page, url => url.pathname.startsWith(resultsPath + '/comparison/'))
  await page.getByRole('button', { name: 'Report', exact: true }).click()
  const oldDetail = await detail.received
  const peer = await context.newPage()
  const results = await holdRead(peer, url => url.pathname === resultsPath)
  const runs = await holdRead(peer, url => url.pathname === resultsPath.replace(/results$/, 'runs'))
  try {
    await peer.goto(overview(project, 'en'))
    const [oldResult, oldRuns] = await Promise.all([results.received, runs.received])
    expect([oldDetail.status, oldResult.status, oldRuns.status]).toEqual([200, 200, 200])
    await peer.getByRole('button', { name: /Account menu/ }).click()
    await peer.getByRole('menuitem', { name: 'Sign out' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await peer.goto('/login?lang=en')
    await peer.getByLabel(/Work email or local username/).fill('p01-alternate@example.test')
    await peer.getByLabel('Password', { exact: true }).fill(secret)
    await peer.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(peer.getByRole('button', { name: /Account menu · Second principal/ })).toBeVisible()
    await peer.goto(overview(empty, 'en'))
    await expect(peer.getByText('No traceable frozen evaluation results yet.')).toBeVisible()
    await expect(page.getByText('Project not found or access denied.')).toBeVisible()
    const after = await (await peer.request.get('/api/v1/auth/me')).json()
    expect(after.user.id).not.toBe(before.user.id)
    const denied = await peer.request.get(resultsPath)
    expect(denied.status()).toBe(404)
    results.release()
    runs.release()
    detail.release()
    const delivered = await Promise.all([results.delivery, runs.delivery, detail.delivery])
    const [originalFrames, peerFrames] = await Promise.all([inspectFrames(page), inspectFrames(peer)])
    for (const frame of [...originalFrames, ...peerFrames]) {
      expect(frame.score).toBeNull()
      expect(frame.dialog).toBeNull()
      expect(frame.ghost).toBe(false)
      expect(frame.focus).not.toMatch(/^p01-(metric|point|score|run)/)
    }
    await info.attach('account-delay', { body: JSON.stringify({
      before: before.user.id, after: after.user.id, denied: denied.status(), delivered,
      oldDetail, oldResult, oldRuns, originalFrames, peerFrames,
    }), contentType: 'application/json' })
  } finally {
    results.release()
    runs.release()
    detail.release()
    await peer.close()
  }
})

test('P01 approved prototype comparison screenshots', async ({ page }, info) => {
  const prototype = process.env.P01_PROTOTYPE
  test.skip(!prototype, 'Requires the isolated static prototype server')
  test.setTimeout(90_000)
  for (const { width, height } of [{ width: 1440, height: 900 }, { width: 360, height: 780 }]) {
    for (const language of ['zh', 'en']) {
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ reducedMotion: 'reduce' })
      const name = `${language}-${width}`
      for (const [source, state] of [['', 'normal'], ['&source=empty', 'missing'], ['&source=error', 'failure']]) {
        await page.goto(prototype + '?lang=' + language + source + '#overview')
        await expect(page.locator('.hero h1')).toBeVisible()
        await picture(page, info, name + '-' + state)
        if (state !== 'normal') continue
        await page.getByRole('button', { name: language === 'en' ? 'Rate details' : '核对口径' }).click()
        await picture(page, info, name + '-basis')
        await page.keyboard.press('Escape')
        await page.locator('.metrics .metric').first().click()
        const back = page.getByRole('button', { name: language === 'en' ? /Back to overview/ : /返回项目总览/ })
        await expect(back).toBeVisible()
        await picture(page, info, name + '-detail')
        await back.click()
        await expect(page.locator('.hero h1')).toBeVisible()
        await picture(page, info, name + '-returned')
      }
    }
  }
})

const recoveryProject = 'p01-review-retry'
const emptyRecoveryProject = 'p01-review-zero'
type ReviewPart = 'queue' | 'counts'

function reviewGate() {
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  return { pending, release }
}

async function controlReviewReads(page: Page, target: string,
  unavailable: (part: ReviewPart, attempt: number) => boolean | Promise<boolean>,
  holdResponse?: (part: ReviewPart, attempt: number) => Promise<void> | undefined) {
  const root = '/api/v1/projects/' + target + '/overview/'
  const reads: Array<{ part: ReviewPart; attempt: number; url: string; method: string; started: number;
    status?: number; settled?: number }> = []
  await page.route(url => url.pathname === root + 'review-counts' ||
    (url.pathname === root + 'reviews' && !url.search), async route => {
    const url = new URL(route.request().url())
    const part: ReviewPart = url.pathname.endsWith('review-counts') ? 'counts' : 'queue'
    const read: typeof reads[number] = { part, attempt: reads.filter(item => item.part === part).length + 1,
      url: url.pathname + url.search, method: route.request().method(), started: Date.now() }
    reads.push(read)
    if (await unavailable(part, read.attempt)) {
      read.status = 503
      await route.fulfill({ status: 503, json: { detail: 'Isolated review read unavailable' } }).catch(() => {})
    } else {
      const upstream = await route.fetch().catch(() => null)
      if (upstream) {
        read.status = upstream.status()
        await holdResponse?.(part, read.attempt)
        await route.fulfill({ response: upstream }).catch(() => {})
      }
    }
    read.settled = Date.now()
  })
  return reads
}

const recentReviewCells = (page: Page) => page.locator('.p01-score-table tbody td:nth-child(4)')
const pendingMetric = (page: Page) => page.locator('#p01-metric-pending')
const financeScore = (page: Page) => page.locator('.p01-score strong')
const queueRetry = (page: Page) => page.locator('.p01-tasks').getByRole('button', { name: /^(重试读取|Retry)$/ })
const countsRetry = (page: Page) => page.locator('.p01-recent').getByRole('button', { name: /^(重试读取|Retry)$/ })

async function reviewFrame(page: Page) {
  return page.evaluate(() => {
    const text = (selector: string) => document.querySelector(selector)?.textContent ?? null
    return {
      at: Date.now(), focus: document.activeElement?.id || document.activeElement?.textContent?.trim().slice(0, 40),
      focusEvents: (window as Window & { p01FocusEvents?: number }).p01FocusEvents,
      path: location.pathname, score: text('.p01-score strong'),
      metricLabel: text('#p01-metric-pending span'), metricValue: text('#p01-metric-pending strong'),
      reviewColumn: [...document.querySelectorAll('.p01-score-table tbody td:nth-child(4)')].map(node => node.textContent),
      sideCount: text('#workspace-review-sidebar small'), queue: text('#p01-review-all'),
      resume: text('#p01-review-resume'),
    }
  })
}

for (const first of ['queue', 'counts'] as const) {
  test(`F2 joint review recovery after one click with ${first} returning first`, async ({ page }, info) => {
    await page.addInitScript(() => {
      const frame = window as Window & { p01FocusEvents?: number }
      frame.p01FocusEvents = 0
      window.addEventListener('focus', () => { frame.p01FocusEvents = (frame.p01FocusEvents ?? 0) + 1 })
    })
    await signIn(page)
    const initial = reviewGate()
    const firstRetry = reviewGate()
    const laterRetry = reviewGate()
    const reads = await controlReviewReads(page, recoveryProject, async (part, attempt) => {
      if (attempt === 1) {
        if (part !== first) await initial.pending
        return true
      }
      await (part === first ? firstRetry.pending : laterRetry.pending)
      return false
    })
    const frames: Awaited<ReturnType<typeof reviewFrame>>[] = []
    const writes: string[] = []
    page.on('request', req => {
      if (new URL(req.url()).pathname.startsWith('/api/v1/projects') && req.method() !== 'GET') writes.push(req.method())
    })
    try {
      await page.goto(overview(recoveryProject, 'zh'))
      await expect.poll(() => reads.some(read => read.part === first && read.status === 503)).toBe(true)
      initial.release()
      await expect.poll(() => reads.filter(read => read.status === 503)).toHaveLength(2)
      await expect(queueRetry(page)).toBeVisible()
      await expect(pendingMetric(page)).toHaveText('1待判')
      await expect(recentReviewCells(page)).toHaveText(['—', '—'])
      await expect(financeScore(page)).toHaveText('50.0%')
      frames.push(await reviewFrame(page))
      await picture(page, info, 'review-failed')
      await queueRetry(page).click()
      await expect.poll(() => reads.filter(read => read.attempt === 2).map(read => read.part).sort(), { timeout: 4_000 })
        .toEqual(['counts', 'queue'])
      frames.push(await reviewFrame(page))
      await picture(page, info, 'review-retry-in-flight')
      firstRetry.release()
      if (first === 'queue') {
        await expect(page.locator('#p01-review-all')).toHaveText('全部 2 项')
        await expect(pendingMetric(page)).toHaveText('1待判')
      } else {
        await expect(pendingMetric(page)).toHaveText('0待复核')
        await expect(page.locator('#p01-review-all')).toHaveCount(0)
      }
      laterRetry.release()
      await expect(recentReviewCells(page)).toHaveText(['0', '2'])
      await expect(pendingMetric(page)).toHaveText('0待复核')
      await expect(page.locator('#p01-review-all')).toHaveText('全部 2 项')
      await expect(page.locator('#p01-review-resume')).toBeVisible()
      await expect(page.locator('#workspace-review-sidebar small')).toHaveText('2')
      await expect(financeScore(page)).toHaveText('50.0%')
      frames.push(await reviewFrame(page))
      expect(frames[1].focusEvents).toBe(frames[0].focusEvents)
      expect(frames[2].focusEvents).toBe(frames[0].focusEvents)
      expect(reads).toHaveLength(4)
      expect(writes).toEqual([])
      await picture(page, info, 'review-recovered-without-focus')
      await pendingMetric(page).click()
      const dialog = page.getByRole('dialog', { name: '人工复核' })
      await expect(dialog).toContainText('当前无可见的开放复核项。')
      await page.keyboard.press('Escape')
      await expect(pendingMetric(page)).toBeFocused()
    } finally {
      initial.release()
      firstRetry.release()
      laterRetry.release()
      await info.attach('review-retry-timeline', {
        body: JSON.stringify({ frames, reads, writes }, null, 2), contentType: 'application/json',
      })
    }
  })
}

for (const failed of ['counts', 'queue'] as const) {
  test(`F2 ${failed} retry preserves the other projection after a second 503`, async ({ page }, info) => {
    await signIn(page)
    const reads = await controlReviewReads(page, recoveryProject, (part, attempt) => part === failed && attempt < 3)
    try {
      await page.goto(overview(recoveryProject, 'en'))
      const retry = failed === 'counts' ? countsRetry(page) : queueRetry(page)
      if (failed === 'counts') {
        await expect(page.locator('.p01-recent')).toContainText('Unable to load review counts.')
        await expect(page.locator('#p01-review-all')).toHaveText('All 2')
        await expect(page.locator('#workspace-review-sidebar small')).toHaveText('2')
      } else {
        await expect(recentReviewCells(page)).toHaveText(['0', '2'])
        await expect(pendingMetric(page)).toHaveText('0In review')
      }
      await expect(financeScore(page)).toHaveText('50.0%')
      await retry.click()
      await expect.poll(() => reads.some(read => read.part === failed && read.attempt === 2 && read.status === 503)).toBe(true)
      await expect(retry).toBeVisible()
      if (failed === 'counts') await expect(page.locator('#p01-review-all')).toHaveText('All 2')
      else await expect(recentReviewCells(page)).toHaveText(['0', '2'])
      expect(reads.filter(read => read.part !== failed)).toHaveLength(1)
      await retry.click()
      await expect(page.locator('#p01-review-all')).toHaveText('All 2')
      await expect(recentReviewCells(page)).toHaveText(['0', '2'])
      await expect(pendingMetric(page)).toHaveText('0In review')
      expect(reads).toHaveLength(4)
    } finally {
      await info.attach('independent-review-reads', { body: JSON.stringify(reads), contentType: 'application/json' })
    }
  })
}

test('F2 one click includes a sibling failure that was already in flight', async ({ page }, info) => {
  await signIn(page)
  const initialCounts = reviewGate()
  const reads = await controlReviewReads(page, recoveryProject, async (part, attempt) => {
    if (part === 'counts' && attempt === 1) await initialCounts.pending
    return attempt === 1
  })
  try {
    await page.goto(overview(recoveryProject, 'en'))
    await expect(queueRetry(page)).toBeVisible()
    await expect.poll(() => reads.some(read => read.part === 'counts' && read.status === undefined)).toBe(true)
    await queueRetry(page).click()
    await expect(page.locator('#p01-review-all')).toHaveText('All 2')
    initialCounts.release()
    await expect(pendingMetric(page)).toHaveText('0In review')
    await expect(recentReviewCells(page)).toHaveText(['0', '2'])
    expect(reads).toHaveLength(4)
  } finally {
    initialCounts.release()
    await info.attach('late-sibling-reads', { body: JSON.stringify(reads), contentType: 'application/json' })
  }
})

test('F2 unavailable source and a confirmed empty queue keep distinct states', async ({ page }, info) => {
  await signIn(page)
  await page.goto(overview(project, 'en'))
  await expect(page.locator('.p01-tasks')).toContainText('The local review source has not been confirmed.')
  await expect(pendingMetric(page)).toHaveText('1Unjudged')
  await expect(recentReviewCells(page).first()).toHaveText('—')
  await expect(countsRetry(page)).toHaveCount(0)
  const reads = await controlReviewReads(page, emptyRecoveryProject, (part, attempt) => part === 'queue' && attempt === 1)
  await page.goto(overview(emptyRecoveryProject, 'en'))
  await expect(queueRetry(page)).toBeVisible()
  await queueRetry(page).click()
  await expect(page.locator('#p01-review-all')).toHaveText('All 0')
  await expect(page.locator('.p01-tasks')).toContainText('No visible open reviews.')
  await expect(page.locator('#p01-review-resume')).toHaveCount(0)
  await expect(financeScore(page)).toHaveCount(0)
  expect(reads.map(read => [read.part, read.status])).toEqual([['queue', 503], ['queue', 200]])
  await info.attach('empty-project-review-reads', { body: JSON.stringify(reads), contentType: 'application/json' })
})

for (const change of ['project', 'account'] as const) {
  test(`F2 late retry stays scoped after a ${change} switch`, async ({ page }, info) => {
    await signIn(page)
    const held = reviewGate()
    const reads = await controlReviewReads(page, recoveryProject, async (part, attempt) => {
      if (part === 'counts' && attempt === 1) await held.pending
      return part === 'counts' || attempt === 1
    }, (part, attempt) => part === 'queue' && attempt === 2 ? held.pending : undefined)
    try {
      await page.goto(overview(recoveryProject, 'en'))
      await expect(queueRetry(page)).toBeVisible()
      await expect.poll(() => reads.some(read => read.part === 'counts')).toBe(true)
      await queueRetry(page).click()
      await expect.poll(() => reads.some(read => read.part === 'queue' && read.attempt === 2 && read.status === 200)).toBe(true)
      if (change === 'project') {
        await switchProject(page, reviewProject)
        await expect(page.locator('#p01-review-all')).toHaveText('All 2')
        await expect(pendingMetric(page)).toHaveText('1In review')
      } else {
        await page.getByRole('button', { name: /Account menu/ }).click()
        await page.getByRole('menuitem', { name: 'Sign out' }).click()
        await expect(page.getByRole('link', { name: 'Sign in' }).first()).toBeVisible()
        const login = await page.request.post('/api/v1/auth/login', {
          data: { email: 'p01-alternate@example.test', password: secret },
        })
        expect(login.ok()).toBe(true)
        await page.goto(overview(recoveryProject, 'en'))
        await expect(page.getByText('Project not found or access denied.')).toBeVisible()
      }
      held.release()
      await expect.poll(() => reads.every(read => read.settled !== undefined)).toBe(true)
      if (change === 'project') await expect(pendingMetric(page)).toHaveText('1In review')
      else await expect(pendingMetric(page)).toHaveCount(0)
      expect(reads.filter(read => read.part === 'counts')).toHaveLength(1)
    } finally {
      held.release()
      await info.attach('scoped-review-retry', { body: JSON.stringify({ reads, frame: await reviewFrame(page) }),
        contentType: 'application/json' })
    }
  })
}

test('F1 typography matches the approved title rhythm at desktop, mobile and the breakpoint', async ({ page }, info) => {
  const prototype = process.env.P01_PROTOTYPE
  test.skip(!prototype, 'Requires the isolated static prototype server')
  test.setTimeout(90_000)
  await signIn(page)
  const measured = async (selector: string) => page.locator(selector).evaluate(element => {
    const style = getComputedStyle(element)
    const box = element.getBoundingClientRect()
    const font = parseFloat(style.fontSize)
    const line = parseFloat(style.lineHeight)
    return {
      font, line, ratio: line / font, spacing: parseFloat(style.letterSpacing) / font,
      family: style.fontFamily, weight: style.fontWeight, height: box.height,
      cssWidth: innerWidth, clientWidth: document.documentElement.clientWidth,
      narrow: matchMedia('(max-width: 440px)').matches,
    }
  })
  const marks = []
  for (const language of ['zh', 'en']) {
    for (const [width, height] of [[1920, 1080], [1440, 900], [1366, 768], [360, 780], [440, 780], [441, 780]]) {
      const name = language + '-' + width
      await page.setViewportSize({ width, height })
      await page.goto(overview(project, language))
      const productTitle = await measured('.p01-hero h1')
      if (width < 400 || width > 1000) await picture(page, info, 'product-' + name)
      await page.goto(prototype + '?lang=' + language + '#overview')
      const approvedTitle = await measured('.hero h1')
      if (width < 400 || width > 1000) await picture(page, info, 'prototype-' + name)
      marks.push({ name, productTitle, approvedTitle })
      expect.soft(productTitle.cssWidth, name).toBe(approvedTitle.cssWidth)
      expect.soft(productTitle.narrow, name).toBe(width <= 440)
      expect.soft(productTitle.ratio, name).toBeCloseTo(width <= 440 ? 1.12 : 1.25, 3)
      expect.soft(productTitle.ratio, name).toBeCloseTo(approvedTitle.ratio, 3)
      expect.soft(productTitle.weight, name).toBe(approvedTitle.weight)
      expect.soft(productTitle.family, name).toBe(approvedTitle.family)
      expect.soft(productTitle.spacing, name).toBeCloseTo(-0.04, 3)
      if (width === 1440) {
        const scrollbarDifference = Math.abs(productTitle.clientWidth - approvedTitle.clientWidth)
        expect.soft(Math.abs(productTitle.font - approvedTitle.font), name).toBeLessThanOrEqual(scrollbarDifference * .031 + .02)
      } else if (width === 1920 || width === 1366 || width === 360) {
        expect.soft(productTitle.font, name).toBe(approvedTitle.font)
      }
    }
    await page.setViewportSize({ width: 360, height: 780 })
    await page.goto(overview('p01-title-' + language, language))
    const wrapped = await measured('.p01-hero h1')
    const layout = await page.locator('.p01-hero').evaluate(hero => {
      const bounds = hero.getBoundingClientRect()
      const title = hero.querySelector('h1')!.getBoundingClientRect()
      const actions = hero.querySelector('.p01-actions')!.getBoundingClientRect()
      return {
        titleBottom: title.bottom, actionsTop: actions.top, actionsBottom: actions.bottom,
        heroBottom: bounds.bottom, scrollWidth: document.documentElement.scrollWidth,
        illustration: getComputedStyle(hero, '::before').backgroundImage.includes('workspace-art'),
      }
    })
    expect.soft(wrapped.height).toBeGreaterThan(wrapped.line * 1.9)
    expect.soft(layout.actionsTop).toBeGreaterThan(layout.titleBottom)
    expect.soft(layout.actionsBottom).toBeLessThanOrEqual(layout.heroBottom)
    expect.soft(layout.scrollWidth).toBeLessThanOrEqual(360)
    expect.soft(layout.illustration).toBe(true)
    marks.push({ name: 'wrapped-' + language, wrapped, layout })
    await picture(page, info, 'product-wrapped-' + language)
  }
  await info.attach('hero-title-layout', { body: JSON.stringify(marks, null, 2), contentType: 'application/json' })
})
