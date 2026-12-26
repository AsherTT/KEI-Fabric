import { expect, test, type Page, type Response } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'

const anchorId = 'saved-check-citation-page'
const password = process.env.KEI_REVIEW_WORKSPACE_SECRET
const fixturePath = process.env.KEI_REVIEW_O01_FIXTURE
test.skip(!password || !fixturePath, 'Requires the isolated comparison and diagnosis fixtures')
const sourceCriterion = 'amount'
const alternateCriterion = 'citation-page'

async function installObserver(page: Page) {
  await page.addInitScript(() => {
    const elements = new WeakMap<Element, number>()
    const entries: Record<string, unknown>[] = []
    let next = 0
    const record = (event: string, values: Record<string, unknown> = {}) => {
      entries.push({ event, at: performance.now(), url: location.pathname + location.search,
        key: history.state?.key ?? 'default', ...values })
    }
    Object.defineProperty(window, 'o01Log', { value: entries })
    document.addEventListener('focusin', event => record('focusin', {
      id: (event.target as Element).id, tag: (event.target as Element).tagName,
    }))
    window.addEventListener('popstate', () => record('popstate', { id: document.activeElement?.id }))
    const observe = new MutationObserver(() => {
      const workspace = document.querySelector('.analysis-workspace')
      if (!workspace || elements.has(workspace)) return
      elements.set(workspace, ++next)
      record('workspace-mounted', { workspace: next })
    })
    observe.observe(document, { childList: true, subtree: true })
  })
}

function matches(url: URL, api: string, criterion: string) {
  return url.pathname === api && url.searchParams.get('criterion') === criterion
}

async function confirmRead(response: Response, criterion: string, expected: string) {
  expect(response.status()).toBe(200)
  const body = await response.json()
  expect(body.report.sha256).toBe(expected)
  expect(body.saved_check.check.criterion_id).toBe(criterion)
  return { status: response.status(), criterion: body.saved_check.check.criterion_id, report: body.report.sha256 }
}

function samples(page: Page) {
  return page.evaluate(async ({ anchorId }) => {
    const frame = () => new Promise<void>(done => requestAnimationFrame(() => done()))
    const read = (stage: string) => {
      const anchor = document.getElementById(anchorId)!
      const bounds = anchor.getBoundingClientRect()
      const centre = document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
      return { stage, at: performance.now(), active: document.activeElement?.id, tag: document.activeElement?.tagName,
        scroll: scrollY, bounds: { top: bounds.top, bottom: bounds.bottom }, visibleHit: anchor === centre || anchor.contains(centre),
        viewport: innerHeight, key: history.state?.key ?? 'default' }
    }
    const sequence = [read('after A data')]
    await document.fonts.ready
    await frame()
    sequence.push(read('fonts ready'))
    await frame()
    sequence.push(read('second frame'))
    await new Promise<void>(done => setTimeout(done, 180))
    await frame()
    sequence.push(read('settled'))
    await frame()
    sequence.push(read('later'))
    return sequence
  }, { anchorId })
}

for (const mode of ['continuous-success', 'read-503', 'back-while-pending'] as const) {
  test('O-01 ' + mode, async ({ page }, info) => {
    const fixture = JSON.parse(await readFile(fixturePath!, 'utf8'))
    const auth = await page.request.post('/api/v1/auth/login', { data: { email: fixture.email, password } })
    expect(auth.status()).toBe(200)
    const who = (await (await page.request.get('/api/v1/auth/me')).json()).user
    expect(who.email).toBe(fixture.email)
    await installObserver(page)
    const requests: { path: string; status: number | null; at: number }[] = []
    const monitor = (url: string) => ['/api/v1/auth/me', '/api/v1/projects', '/api/v1/projects/' + fixture.project]
      .includes(new URL(url).pathname)
    page.on('request', request => {
      if (monitor(request.url())) requests.push({ path: new URL(request.url()).pathname, status: null, at: Date.now() })
    })
    page.on('response', response => {
      if (monitor(response.url())) requests.push({ path: new URL(response.url()).pathname, status: response.status(), at: Date.now() })
    })
    const expectedReport = fixture.identity.report_digest
    const read = (criterion: string) => page.waitForResponse(r => matches(new URL(r.url()), fixture.api, criterion))
    const original = read(sourceCriterion)
    await page.goto(fixture.address)
    const initialRead = await confirmRead(await original, sourceCriterion, expectedReport)
    const anchor = page.locator('#' + anchorId)
    await expect(anchor).toBeVisible()
    const source = page.url()
    const destination = new URL((await anchor.getAttribute('href'))!, source).href
    expect(new URL(source).pathname).toBe(new URL(destination).pathname)
    expect(new URL(destination).searchParams.get('criterion')).toBe(alternateCriterion)
    const sourceKey = await page.evaluate(() => (history.state?.key ?? 'default') as string)
    const originAt = Date.now()

    const firstB = read(alternateCriterion)
    await anchor.click()
    await expect(page).toHaveURL(destination)
    const baselineB = await confirmRead(await firstB, alternateCriterion, expectedReport)
    await expect(page.locator('#saved-check-amount')).toBeVisible()
    const firstA = read(sourceCriterion)
    await page.goBack()
    const baselineA = await confirmRead(await firstA, sourceCriterion, expectedReport)
    await expect(page).toHaveURL(source)
    await expect(anchor).toBeFocused()
    const first = await samples(page)
    expect(first.every(frame => frame.active === anchorId && frame.visibleHit && frame.key === sourceKey)).toBe(true)

    let release!: () => void
    const gate = new Promise<void>(done => { release = done })
    const delayed: { status?: number; criterion?: string; fulfilled?: boolean; released?: number } = {}
    let arrived!: () => void
    let done!: () => void
    const arrivedB = new Promise<void>(resolve => { arrived = resolve })
    const doneB = new Promise<void>(resolve => { done = resolve })
    if (mode !== 'continuous-success') {
      await page.route(url => matches(url, fixture.api, alternateCriterion), async route => {
        expect(route.request().method()).toBe('GET')
        if (mode === 'read-503') {
          await route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE', detail: 'Synthetic read failure' } })
          return
        }
        const actual = await route.fetch()
        const payload = await actual.json()
        delayed.status = actual.status()
        delayed.criterion = payload.saved_check.check.criterion_id
        expect(delayed.status).toBe(200)
        expect(delayed.criterion).toBe(alternateCriterion)
        expect(payload.report.sha256).toBe(expectedReport)
        arrived()
        await gate
        delayed.released = Date.now()
        try { await route.fulfill({ response: actual }); delayed.fulfilled = true }
        catch { delayed.fulfilled = false }
        finally { done() }
      }, { times: 1 })
    }
    const secondB = mode === 'back-while-pending' ? null : read(alternateCriterion)
    let secondRead: unknown
    let secondBackAt = 0
    let restoredRead: unknown
    let second: Awaited<ReturnType<typeof samples>> = []
    let beforeRelease: Awaited<ReturnType<typeof samples>> | undefined
    try {
      await anchor.click()
      await expect(page).toHaveURL(destination)
      if (mode === 'read-503') {
        const received = await secondB!
        expect(received.status()).toBe(503)
        secondRead = { status: received.status() }
        await expect(page.getByText('Unable to read right now.')).toBeVisible()
      } else if (mode === 'back-while-pending') {
        await arrivedB
        await expect(page.getByText('Reading evaluation records…')).toBeVisible()
        await expect(page.locator('#saved-check-amount')).toHaveCount(0)
      } else {
        secondRead = await confirmRead(await secondB!, alternateCriterion, expectedReport)
        await expect(page.locator('#saved-check-amount')).toBeVisible()
      }
      secondBackAt = await page.evaluate(() => performance.now())
      const secondA = read(sourceCriterion)
      await page.goBack()
      restoredRead = await confirmRead(await secondA, sourceCriterion, expectedReport)
      await expect(page).toHaveURL(source)
      await expect(anchor).toBeVisible()
      if (mode === 'back-while-pending') {
        beforeRelease = await samples(page)
        release()
        await doneB
      }
      second = await samples(page)
      await expect(page.locator('#saved-check-amount')).toHaveCount(0)
    } finally {
      release()
    }

    const trace = await page.evaluate(() => (window as unknown as { o01Log: Record<string, unknown>[] }).o01Log)
    const mounts = trace.filter(row => row.event === 'workspace-mounted')
    const rechecks = requests.filter(row => row.at >= originAt)
    const exits = trace.filter(row => row.event === 'focusin' && row.id === anchorId && row.url === new URL(source).pathname + new URL(source).search &&
      Number(row.at) >= secondBackAt)
    const raw = { mode, source, destination, sourceKey, who: who.email, initialRead, baselineB, baselineA, first,
      secondRead, restoredRead, secondBackAt, beforeRelease, delayed, second, exits, mounts, rechecks, trace }
    await writeFile(info.outputPath('focus-trace.json'), JSON.stringify(raw, null, 2))
    await page.screenshot({ path: info.outputPath('return-frame.png'), fullPage: false, animations: 'disabled' })
    expect(mounts).toHaveLength(1)
    expect(rechecks).toEqual([])
    expect(second.every(frame => frame.key === sourceKey)).toBe(true)
    expect.soft(exits.length, 'second Back produces focusin on the exact origin').toBe(1)
    if (beforeRelease) expect.soft(beforeRelease.map(frame => frame.active)).toEqual(beforeRelease.map(() => anchorId))
    const after = await page.request.get('/api/v1/auth/me')
    expect((await after.json()).user.email).toBe(who.email)
    expect.soft(second.map(frame => frame.active), 'second Back keeps origin focus over five later frames').toEqual(
      second.map(() => anchorId),
    )
    expect.soft(second.every(frame => frame.visibleHit), 'the focused origin is visible inside the viewport').toBe(true)
  })
}
