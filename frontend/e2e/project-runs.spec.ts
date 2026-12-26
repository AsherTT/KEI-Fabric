import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { promisify } from 'node:util'

const fixturePath = process.env.KEI_B07_RUNS_FIXTURE
const password = process.env.KEI_HUB_OPERATOR_PASSWORD
test.skip(!fixturePath || !password, 'Requires the isolated B07.07 fixture')

type Fixture = {
  project: string; owner: string; assessment: string; batch: string; record: string; queue: string;
  protected: { id: string; marker: string; reader: string };
  stopped: { project: string; plan: string; batch: string };
  industry: { run: string; answer: string; sha256: string; source: { page: number; version_id: string } }[];
}
async function fixture(): Promise<Fixture> {
  return JSON.parse(await readFile(fixturePath!, 'utf8'))
}

async function signIn(page: Page, data: Fixture) {
  const session = await page.request.post('/api/v1/auth/login', { data: { email: data.owner, password } })
  expect(session.status()).toBe(200)
}

async function picture(page: Page, info: TestInfo, name: string, fullPage = true) {
  await page.evaluate(async () => { await document.fonts.ready })
  await page.screenshot({ path: info.outputPath(name + '.png'), fullPage, animations: 'disabled' })
}

test('project navigation, board return, bound attempts and original pages', async ({ page }, info) => {
  const data = await fixture()
  await signIn(page, data)
  const invalid: string[] = []
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => {
    const location = new URL(request.url())
    if (location.pathname.startsWith('/api/v1/') && request.method() !== 'GET') invalid.push(location.pathname)
  })
  await page.goto(`/portal/projects/${data.project}/overview?lang=zh`)
  await page.getByRole('link', { name: '评测运行', exact: true }).click()
  await expect(page.getByRole('heading', { name: '评测运行', exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: '运行中', exact: true })).toContainText('运行中')
  await expect(page.getByRole('region', { name: '待处理', exact: true })).toContainText('排队中')
  await picture(page, info, 'p07-zh-1440')
  const card = page.locator(`[data-run-anchor="trial:${data.batch}"]`)
  await expect(card.getByText('缺少判定明细')).toBeVisible()
  await expect(card.getByText('通过 0', { exact: true })).toHaveCount(0)
  await card.click()
  await page.getByRole('link', { name: '查看运行详情 · ' + data.batch }).click()
  const second = page.getByRole('link', { name: '查看第2 次尝试' })
  await expect(second).toBeVisible()
  await second.click()
  await expect(page.getByRole('heading', { name: '单题试跑' })).toBeVisible()
  const url = page.url()
  await expect(page.getByText(/本轮最终交付.*120 万元/)).toBeVisible()
  await expect(page.getByRole('button', { name: /回答引用.*第2 页/ })).toBeVisible()
  await picture(page, info, 'p08-zh-1440')
  await page.getByRole('button', { name: '核对原文' }).click()
  await expect(page.getByRole('dialog', { name: '核对原文' })).toContainText('冻结参考原文')
  await picture(page, info, 'p08-original-zh-1440')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: '核对原文' })).toBeFocused()
  await page.getByRole('button', { name: '耗时与费用' }).click()
  await expect(page.getByRole('heading', { name: '本次尝试费用' })).toBeVisible()
  await expect(page.getByLabel('步骤时间轴')).toBeVisible()
  await picture(page, info, 'p08-timeline-zh-1440')
  await page.getByRole('combobox', { name: '选择尝试' }).selectOption('1')
  await expect(page.getByRole('heading', { name: '单题试跑' })).toBeVisible()
  await expect(page.getByText(/本轮最终交付/)).toHaveCount(0)
  const cold = await page.context().newPage()
  await cold.goto(url)
  await expect(cold.getByText(/本轮最终交付.*120 万元/)).toBeVisible()
  await cold.close()
  await page.getByRole('combobox', { name: '选择尝试' }).selectOption('2')
  await expect(page.getByText(/本轮最终交付.*120 万元/)).toBeVisible()
  await page.getByRole('link', { name: '返回批次' }).click()
  await expect(second).toBeFocused()
  await page.getByRole('link', { name: '返回评测运行' }).click()
  await expect(card).toBeFocused()
  await expect(card).toHaveAttribute('aria-expanded', 'true')
  await page.locator(`[data-run-anchor="record:${data.record}"]`).click()
  await page.getByRole('link', { name: '查看运行详情 · ' + data.record }).click()
  await expect(page.getByRole('heading', { name: '导入证据' })).toBeVisible()
  await expect(page.getByText('已确认空', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /回答引用.*第2 页/ })).toBeVisible()
  await page.getByRole('link', { name: '返回评测运行' }).click()
  await page.getByRole('button', { name: '查找单题试跑' }).click()
  await expect(page.getByRole('columnheader', { name: '费用估算' })).toBeVisible()
  await picture(page, info, 'p07-real-list-zh-1440')
  expect(invalid).toEqual([])
  expect(errors).toEqual([])
})

test('bilingual 360px evidence, original focus and retired private routes', async ({ page }, info) => {
  const data = await fixture()
  await signIn(page, data)
  await page.setViewportSize({ width: 360, height: 780 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const lang of ['zh', 'en']) {
    const zh = lang === 'zh'
    const root = `/portal/projects/${data.project}/runs`
    await page.goto(root + '?lang=' + lang)
    await expect(page.getByRole('heading', { name: zh ? '评测运行' : 'Evaluation runs' })).toBeVisible()
    await expect(page.locator(`[data-run-anchor="record:${data.record}"]`)).toBeVisible()
    await picture(page, info, 'p07-' + lang + '-360')
    await page.goto(root + '/trial/' + data.assessment + '/' + data.batch + '/rounds/1/attempts/2?lang=' + lang)
    const title = zh ? '单题试跑' : 'Single trial'
    await expect(page.getByRole('heading', { name: title })).toBeVisible()
    await picture(page, info, 'p08-' + lang + '-360')
    await page.getByRole('button', { name: zh ? '核对原文' : 'Compare excerpts' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await picture(page, info, 'p08-original-' + lang + '-360')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button', { name: zh ? '核对原文' : 'Compare excerpts' })).toBeFocused()
    await page.getByRole('button', { name: zh ? '耗时与费用' : 'Time and fees', exact: true }).click()
    await expect(page.getByLabel(zh ? '步骤时间轴' : 'Step timeline')).toBeVisible()
    await picture(page, info, 'p08-timeline-' + lang + '-360')
  }
  await page.goto(`/portal/finance/runs/${data.queue}?runProject=${data.project}&lang=en`)
  await expect(page.getByText(data.queue, { exact: false }).first()).toBeVisible()
  await expect(page.locator('.workspace-top[data-scrolled]')).toHaveCount(0)
  await page.goto(`/portal/projects/${data.project}/runs/unknown/${data.queue}?lang=en`)
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
})

test('industry examples reopen with their saved version and citation', async ({ page }, info) => {
  const data = await fixture()
  await signIn(page, data)
  const expected = [
    ['stock-v2-m01-scenario-1', '20 件', 'stock-ledger', 'v2', 2],
    ['stock-v2-m02-scenario-1', '15 件', 'stock-ledger', 'v2', 3],
    ['stock-v10-m02-scenario-2', '15 件', 'stock-ledger', 'v10', 9],
    ['stock-v10-m03-scenario-2', '0 件', 'stock-ledger', 'v10', 10],
    ['refund-v1-e01-scenario-1', '170 元', 'payment-log', 'v1', 21],
    ['refund-v1-e02-scenario-1', '99 元', 'payment-log', 'v1', 22],
    ['refund-v1-e03-scenario-1', '150 元', 'payment-log', 'v1', 23],
    ['stock-v2-m02-scenario-3', '15 件', 'stock-ledger', 'v2', 3],
  ] as const
  for (const [run, answer, source_id, version_id, number] of expected) {
    const example = data.industry.find(item => item.run === run)!
    const response = await page.request.get('/api/v1/projects/sets-alpha/overview/run-board/records/' + run)
    expect(response.ok()).toBe(true)
    const evidence = await response.json()
    expect(evidence).toMatchObject({
      origin: 'import_declaration', run_sha256: example.sha256, fees: null, steps: [],
      verdict: { result: 'pending', source: 'stored', rules_version: 'kei-scenario-score-v1' },
      answer: { text: answer, citation: { source_id, version_id, page: number } },
    })
    expect(example.sha256).toMatch(/^[a-f0-9]{64}$/)
    expect(evidence.excerpts).toEqual(expect.arrayContaining([expect.objectContaining({
      source_id, version_id, page: number, text: expect.stringMatching(/\S/), sha256: expect.stringMatching(/^[a-f0-9]{64}$/),
    })]))
    await page.goto(`/portal/projects/sets-alpha/runs/record/${example.run}?lang=en`)
    await expect(page.getByRole('heading', { name: 'Imported evidence' })).toBeVisible()
    await expect(page.getByText('Imported declaration', { exact: true })).toBeVisible()
    await expect(page.getByText(example.answer, { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: new RegExp(`Answer citation.*${example.source.version_id}.*p\\. ${example.source.page}`) })).toBeVisible()
    await page.getByRole('button', { name: 'Compare excerpts' }).click()
    await expect(page.getByRole('dialog')).toContainText(`p. ${example.source.page}`)
    await picture(page, info, example.run)
  }
})

test('seven-round stop reason, Chinese loading and stable language preserve the same object', async ({ page }, info) => {
  const data = await fixture()
  await signIn(page, data)
  const base = '/portal/projects/' + data.stopped.project + '/runs'
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route(/\/overview\/run-board\?/, async route => {
    await gate
    await route.continue()
  }, { times: 1 })
  await page.goto(base + '?lang=zh')
  await expect(page.getByText('正在读取运行记录…', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: '已结束' })).toHaveCount(0)
  release()
  for (const title of ['运行中', '待处理', '已结束']) await expect(page.getByRole('region', { name: title })).toBeVisible()
  await expect(page.getByRole('button', { name: '查找单题试跑' })).toBeVisible()
  const card = page.locator(`[data-run-anchor="trial:${data.stopped.batch}"]`)
  const panel = page.locator('.project-run-card').filter({ has: card })
  await card.click()
  await expect(panel.getByText('已执行轮次 4 / 7', { exact: true })).toBeVisible()
  await expect(panel).toContainText('调用次数达到预算')
  await picture(page, info, 'p07-stopped-expanded-zh')
  await page.getByRole('button', { name: '查找单题试跑' }).click()
  await expect(page.getByRole('row').filter({ hasText: data.stopped.batch })).toContainText('调用次数达到预算')
  await page.getByRole('button', { name: 'Switch to English' }).click()
  const row = page.getByRole('row').filter({ hasText: data.stopped.batch })
  await expect(row).toContainText('Call budget reached')
  await row.getByRole('link', { name: /View run details/ }).click()
  await expect(page.locator('.project-run-batch')).toContainText('Call budget reached')
  await expect(page.locator('.project-run-batch')).toContainText(data.stopped.batch)
})

test('anonymous legacy public sample keeps its language and scope', async ({ page }) => {
  const reads: string[] = []
  page.on('request', request => {
    if (/\/api\/v1\/projects(?:\/|\?|$)/.test(request.url())) reads.push(new URL(request.url()).pathname)
  })
  await page.goto('/portal/finance/runs?lang=en')
  await expect(page.getByRole('heading', { name: '运行历史' })).toBeVisible()
  await expect(page.getByText('最近三次示例运行')).toBeVisible()
  for (const id of ['RUN-1048', 'RUN-1047', 'RUN-1046']) await expect(page.getByText(id, { exact: true })).toBeVisible()
  await expect(page.locator('.workspace-top[data-scrolled]')).toHaveCount(0)
  expect(reads).toEqual([])
})

for (const [width, language] of [[360, 'zh'], [360, 'en'], [1440, 'en']] as const) {
  test(`T-01 stopped-list contents stay readable at ${width} ${language}`, async ({ page }, info) => {
    const data = await fixture()
    await signIn(page, data)
    await page.setViewportSize({ width, height: width === 360 ? 780 : 900 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(`/portal/projects/${data.stopped.project}/runs?lang=${language}`)
    const en = language === 'en'
    await page.getByRole('button', { name: en ? 'Find a single trial' : '查找单题试跑' }).click()
    const table = page.locator('.project-run-list table')
    const row = table.locator('tbody tr').filter({ hasText: data.stopped.batch })
    const link = row.getByRole('link')
    const cells = row.locator('td')
    await expect(row.getByRole('rowheader')).toContainText(data.stopped.batch)
    await expect(cells.nth(0)).toHaveText('4 / 7')
    await expect(cells.nth(1)).toContainText(en ? 'Call budget reached' : '调用次数达到预算')
    await expect(cells.nth(1).getByRole('group', { name: en ? 'Normal verdicts' : '普通判定' })).toBeVisible()
    await expect(cells.nth(1).getByRole('group', { name: en ? 'Controlled verdicts' : '受控判定' })).toBeVisible()
    await expect(cells.nth(2)).toHaveText(/^\d+(?:\.\d+)? (?:ms|s)$/)
    await expect(cells.nth(3)).toContainText('0.048')
    await expect(link).toBeVisible()
    await page.evaluate(() => scrollTo(0, 188))
    await picture(page, info, 'T01-held', false)
    const measure = () => row.evaluate(element => {
      const box = (rect: DOMRect) => ({ top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right })
      const cells = Array.from(element.children, cell => {
        const rect = cell.getBoundingClientRect()
        const children = Array.from(cell.querySelectorAll('*'), child => box(child.getBoundingClientRect()))
        const lines = []
        const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!node.textContent?.trim()) continue
          const range = document.createRange()
          range.selectNodeContents(node)
          lines.push(...Array.from(range.getClientRects(), box))
        }
        return { label: cell.getAttribute('data-label'), text: cell.textContent?.trim(), rect: box(rect), children, lines }
      })
      const attention = document.querySelector('.project-run-tools button:nth-child(3)')?.firstChild
      const word = document.createRange()
      if (attention?.nodeValue?.startsWith('Attention')) {
        word.setStart(attention, 0)
        word.setEnd(attention, 'Attention'.length)
      }
      const attentionLines = Array.from(word.getClientRects(), box)
      return { cells, attentionLines, y: scrollY, height: innerHeight,
        headerBottom: document.querySelector('.workspace-top')!.getBoundingClientRect().bottom,
        overflow: document.documentElement.scrollWidth > innerWidth }
    })
    const held = await measure()
    if (width === 360) {
      await page.evaluate(y => scrollTo(0, y), held.y + Math.max(0, held.cells[6].rect.bottom - held.height + 16))
    }
    await picture(page, info, 'T01-detail-end', false)
    const lower = await measure()
    await info.attach('T01-list-geometry', { contentType: 'application/json', body: JSON.stringify({ held, lower, width, language }) })
    expect(held.overflow || lower.overflow).toBe(false)
    expect(held.cells).toHaveLength(7)
    expect(held.cells.slice(1, 6).map(cell => cell.label)).toEqual(en
      ? ['Executed rounds', 'Status and verdict', 'Elapsed', 'Estimated cost', 'Recorded time']
      : ['已执行轮次', '状态与判定', '耗时', '费用估算', '记录时间'])
    if (width === 360) {
      for (const [i, cell] of held.cells.entries()) {
        expect(cell.lines.length).toBeGreaterThan(0)
        for (const child of [...cell.children, ...cell.lines]) {
          expect(child.top).toBeGreaterThanOrEqual(cell.rect.top - 1)
          expect(child.bottom).toBeLessThanOrEqual(cell.rect.bottom + 1)
          expect(child.left).toBeGreaterThanOrEqual(cell.rect.left - 1)
          expect(child.right).toBeLessThanOrEqual(cell.rect.right + 1)
        }
        if (i) expect(cell.rect.top).toBeGreaterThanOrEqual(held.cells[i - 1].rect.bottom - 1)
        expect([held, lower].some(frame => frame.cells[i].rect.top >= frame.headerBottom &&
          frame.cells[i].rect.bottom <= frame.height)).toBe(true)
      }
      expect(held.cells[2].lines.length).toBeGreaterThan(3)
      if (en) expect(held.attentionLines).toHaveLength(1)
    } else {
      for (const [i, cell] of held.cells.entries()) {
        expect(cell.rect.top).toBeCloseTo(held.cells[0].rect.top)
        if (i) expect(cell.rect.left).toBeGreaterThanOrEqual(held.cells[i - 1].rect.right - 1)
      }
    }
  })
}

test('project P07 and P08 headers stick, return and expose focused controls', async ({ page }, info) => {
  const data = await fixture()
  await signIn(page, data)
  const captures = []
  for (const width of [1440, 360]) {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 780 })
    await page.emulateMedia({ reducedMotion: width === 360 ? 'reduce' : 'no-preference' })
    for (const view of ['p07', 'p08']) {
      if (view === 'p07') {
        await page.goto(`/portal/projects/${data.stopped.project}/runs?lang=en`)
        await page.getByRole('button', { name: 'Find a single trial' }).click()
        await expect(page.getByRole('table')).toBeVisible()
      } else {
        await page.goto(`/portal/projects/${data.project}/runs/trial/${data.assessment}/${data.batch}/rounds/1/attempts/2?lang=en`)
        await page.getByRole('button', { name: 'Time and fees' }).click()
        await page.getByText('View attempt fee details', { exact: true }).click()
      }
      const header = page.locator('.workspace-top')
      const max = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)
      expect(max).toBeGreaterThan(100)
      for (const [point, offset] of [['initial', 0], ['out', 72], ['held', Math.min(188, max)], ['reverse', 40], ['top', 0]] as const) {
        await page.evaluate(y => scrollTo({ top: y, behavior: 'instant' }), offset)
        await expect(header).toHaveAttribute('data-scrolled', String(offset > 8))
        const frame = await header.evaluate(node => ({
          y: scrollY, top: node.getBoundingClientRect().top, bottom: node.getBoundingClientRect().bottom,
          position: getComputedStyle(node).position, transition: getComputedStyle(node).transitionDuration,
          overflow: document.documentElement.scrollWidth > innerWidth,
        }))
        expect(frame.position).toBe('sticky')
        expect(frame.overflow).toBe(false)
        if (offset > 8) expect(Math.abs(frame.top)).toBeLessThan(2)
        if (width === 360) expect(frame.transition).toBe('0s')
        captures.push({ view, width, point, ...frame })
        await picture(page, info, `${view}-${width}-${point}`, false)
      }
      await page.evaluate(() => scrollTo(0, 160))
      const menu = page.getByRole('button', { name: /Account menu/ })
      await menu.click()
      await expect(page.getByRole('menu')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(menu).toBeFocused()
      await page.keyboard.press('Tab')
      const unobscured = await page.evaluate(() => {
        const target = document.activeElement
        if (!(target instanceof HTMLElement) || target === document.body) return false
        const rect = target.getBoundingClientRect()
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
        return target.contains(hit)
      })
      expect(unobscured).toBe(true)
      if (view === 'p08') {
        const source = page.getByRole('button', { name: 'Compare excerpts' })
        await page.evaluate(() => scrollTo({ top: 48, behavior: 'instant' }))
        await expect(header).toHaveAttribute('data-scrolled', 'true')
        const beforeOpen = await source.evaluate(node => {
          const rect = node.getBoundingClientRect()
          return { y: scrollY, clickable: node.contains(document.elementFromPoint(
            rect.left + rect.width / 2, rect.top + rect.height / 2)) }
        })
        expect(beforeOpen.clickable).toBe(true)
        await source.click()
        await expect(page.getByRole('dialog')).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(source).toBeFocused()
        const focus = await source.evaluate(node => {
          const { top, right, bottom, left, width, height } = node.getBoundingClientRect()
          const header = document.querySelector('.workspace-top')!
          return { top, right, bottom, left, y: scrollY, headerBottom: header.getBoundingClientRect().bottom,
            sticky: header.getAttribute('data-scrolled'),
            withinViewport: left >= 0 && right <= innerWidth && bottom <= innerHeight,
            hit: node.contains(document.elementFromPoint(left + width / 2, top + height / 2)) }
        })
        await info.attach(`P08-excerpt-return-focus-${width}`, { body: JSON.stringify({ beforeOpen, ...focus }), contentType: 'application/json' })
        expect(focus.sticky).toBe('true')
        expect(focus.top).toBeGreaterThanOrEqual(focus.headerBottom)
        expect(focus.withinViewport).toBe(true)
        expect(focus.hit).toBe(true)
        await picture(page, info, `p08-${width}-excerpt-return-focus`, false)
        await page.getByRole('button', { name: '切换中文' }).click()
        await expect(page.getByRole('combobox', { name: '选择尝试' })).toHaveValue('2')
      } else {
        const anchor = page.getByRole('row').filter({ hasText: data.stopped.batch })
          .getByRole('link', { name: /View run details/ })
        await anchor.click()
        await expect(page.locator('.project-run-batch')).toContainText(data.stopped.batch)
        await page.getByRole('link', { name: 'Back to evaluation runs' }).click()
        await expect(anchor).toBeFocused()
        expect(await anchor.evaluate(element => {
          const box = element.getBoundingClientRect()
          return box.top >= (document.querySelector('.workspace-top')?.getBoundingClientRect().bottom ?? 0)
        })).toBe(true)
      }
    }
  }
  await info.attach('sticky-geometry', { body: JSON.stringify(captures, null, 2), contentType: 'application/json' })
})

test('page failure retains the last page and a delivered late reply cannot replace current results', async ({ page }, info) => {
  const data = await fixture()
  await signIn(page, data)
  await page.addInitScript(() => {
    const original = window.fetch.bind(window)
    window.fetch = async (url, options) => {
      if (String(url).includes('/overview/run-board?') && String(url).includes('search=stock-v2')) {
        const response = await original(url, { ...options, signal: undefined })
        document.documentElement.dataset.runReplyReady = String(response.status)
        if (document.documentElement.dataset.releaseRunReply !== 'true') {
          await new Promise<void>(resolve => {
            window.addEventListener('release-run-reply', () => resolve(), { once: true })
          })
        }
        document.documentElement.dataset.runReplyDelivered = 'true'
        return response
      }
      return original(url, options)
    }
  })
  await page.goto('/portal/projects/sets-alpha/runs?lang=en')
  await expect(page.getByRole('heading', { name: 'Evaluation runs' })).toBeVisible()
  await page.getByRole('button', { name: 'Find a single trial' }).click()
  const current = page.getByRole('navigation', { name: 'All', exact: true })
  await expect(current.getByText('1 / 2')).toBeVisible()
  await page.context().setOffline(true)
  await current.getByRole('button', { name: 'Next page' }).click()
  await expect(page.getByRole('button', { name: 'Retry read' })).toBeVisible()
  await expect(current.getByText('1 / 2')).toBeVisible()
  await picture(page, info, 'p07-offline-retains-current-page')
  await page.context().setOffline(false)
  await page.getByRole('button', { name: 'Retry read' }).click()
  await expect(current.getByText('2 / 2')).toBeVisible()
  await picture(page, info, 'p07-recovered-en-1440')

  const filter = page.getByRole('searchbox', { name: 'Search run names or IDs' })
  await filter.fill('stock-v2')
  await expect(page.locator('html')).toHaveAttribute('data-run-reply-ready', '200')
  await filter.fill('refund-v1')
  const rows = page.getByRole('table').locator('tbody tr')
  await expect(rows).toHaveCount(3)
  await expect(rows.first()).toContainText('refund-v1')
  await page.evaluate(() => {
    document.documentElement.dataset.releaseRunReply = 'true'
    window.dispatchEvent(new Event('release-run-reply'))
  })
  await expect(page.locator('html')).toHaveAttribute('data-run-reply-delivered', 'true')
  await expect(rows).toHaveCount(3)
  await expect(rows.first()).toContainText('refund-v1')
  await page.route(/\/overview\/run-board\?/, route => route.fulfill({
    status: 503, json: { detail: 'Synthetic controlled unavailable response' },
  }), { times: 1 })
  await page.getByRole('button', { name: 'Refresh' }).click()
  await expect(page.getByRole('button', { name: 'Retry read' })).toBeVisible()
  await expect(rows).toHaveCount(3)
  await page.getByRole('button', { name: 'Retry read' }).click()
  await expect(page.getByRole('button', { name: 'Retry read' })).toHaveCount(0)
  await expect(rows).toHaveCount(3)
})

test('a same-project read-only member cannot see a private run on the first frame or from the board', async ({ page }) => {
  const data = await fixture()
  await signIn(page, data)
  const { id, marker, reader } = data.protected
  const board = `/portal/projects/${data.project}/runs`
  const evidence = board + '/record/' + id
  await page.goto(evidence + '?lang=en')
  await expect(page.getByText(marker, { exact: false })).toBeVisible()
  const exchange = await page.request.post('/api/v1/auth/login', { data: {
    email: reader, password: process.env.KEI_TEST_SETS_SECRET,
  } })
  expect(exchange.status()).toBe(200)
  await page.addInitScript(({ markerText }) => {
    const records: boolean[] = []
    const inspect = () => { records.push(Boolean(document.body?.textContent?.includes(markerText))) }
    new MutationObserver(inspect).observe(document, { childList: true, subtree: true })
    window.addEventListener('pageshow', inspect)
    window.addEventListener('assert-run-first-frame', () => {
      document.documentElement.dataset.privateRunEverRendered = String(records.includes(true))
    })
  }, { markerText: marker })
  await page.goto(evidence + '?lang=en')
  await expect(page.getByText('The record is unavailable or access is denied.')).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('assert-run-first-frame')))
  await expect(page.locator('html')).toHaveAttribute('data-private-run-ever-rendered', 'false')
  await page.getByRole('link', { name: 'Back to evaluation runs' }).click()
  await expect(page.getByRole('heading', { name: 'Evaluation runs' })).toBeVisible()
  await page.getByRole('searchbox').fill('screen-protected')
  await expect(page.getByRole('region', { name: 'Attention' })).toContainText('No runs in this column.')
  await expect(page.getByText(marker, { exact: false })).toHaveCount(0)
})

test('browser font and viewport evidence across the approved sizes', async ({ page }, info) => {
  const data = await fixture()
  await signIn(page, data)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('DOM.enable')
  await cdp.send('CSS.enable')
  const metrics = []
  for (const [width, height] of [[1920, 1080], [1440, 900], [1366, 768], [360, 780]]) {
    await page.setViewportSize({ width, height })
    for (const lang of ['zh', 'en']) {
      const paths = [
        '',
        `/trial/${data.assessment}/${data.batch}/rounds/1/attempts/2`,
      ]
      for (const [index, address] of paths.entries()) {
        await page.goto(`/portal/projects/${data.project}/runs${address}?lang=${lang}`)
        const heading = page.locator('.project-runs h1')
        await expect(heading).toBeVisible()
        const measured = await heading.evaluate(async element => {
          await document.fonts.ready
          const css = getComputedStyle(element)
          return {
            size: css.fontSize, line: css.lineHeight, spacing: css.letterSpacing, weight: css.fontWeight,
            scrollWidth: document.documentElement.scrollWidth,
          }
        })
        const { root } = await cdp.send('DOM.getDocument')
        const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '.project-runs h1' })
        const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId })
        expect(measured.scrollWidth).toBeLessThanOrEqual(width)
        expect(fonts.some(font => font.isCustomFont && font.glyphCount > 0)).toBe(true)
        metrics.push({ width, height, lang, screen: index === 0 ? 'P07' : 'P08', measured, fonts })
        if ([1920, 1366].includes(width)) await picture(page, info, `p0${7 + index}-${lang}-${width}`)
      }
    }
  }
  await info.attach('fonts-and-viewports', { body: JSON.stringify(metrics, null, 2), contentType: 'application/json' })
  await cdp.detach()
})

test('controlled verdict display keeps normal and controlled results separate, with one list progress', async ({ page }, info) => {
  const data = await fixture()
  await signIn(page, data)
  const empty = { passed: 0, failed: 0, pending: 0, missing: 0, not_applicable: 0 }
  const mixed = {
    planned: 7, completed: 4,
    normal: { ...empty, passed: 2, missing: 1 },
    controlled: { ...empty, failed: 1 },
  }
  await page.route(/\/overview\/run-board\?/, async route => {
    const original = await route.fetch()
    const board = await original.json()
    for (const group of board.pages) for (const run of group.items) {
      if (run.id === data.batch) run.progress = mixed
    }
    await route.fulfill({ response: original, json: board })
  })
  await page.goto(`/portal/projects/${data.project}/runs?lang=en`)
  const card = page.locator('.project-run-card').filter({ has: page.locator(`[data-run-anchor="trial:${data.batch}"]`) })
  await expect(card.getByRole('group', { name: 'Normal verdicts' })).toContainText('Passed 2')
  await expect(card.getByRole('group', { name: 'Normal verdicts' })).toContainText('Failed 0')
  await expect(card.getByText('1 controlled round · Expand to view verdicts')).toBeVisible()
  await card.locator('[data-run-anchor]').click()
  await expect(card.getByRole('group', { name: 'Controlled verdicts' })).toContainText('Failed 1')
  await picture(page, info, 'controlled-p07-expanded-en-1440')
  await page.getByRole('group', { name: 'Run status' }).getByRole('button', { name: /^Finished/ }).click()
  const row = page.getByRole('row').filter({ hasText: data.batch })
  await expect(row.getByText('4 / 7', { exact: true })).toHaveCount(1)
  await expect(row.getByRole('group', { name: 'Normal verdicts' })).toContainText('Passed 2')
  await expect(row.getByRole('group', { name: 'Controlled verdicts' })).toContainText('Failed 1')
  await expect(page.getByRole('columnheader', { name: 'Elapsed' })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Estimated cost' })).toBeVisible()
  await picture(page, info, 'controlled-p07-list-en-1440')
})

test('different saved pages, unknown and empty remain distinct on the real timeline and in excerpts', async ({ page }, info) => {
  const data = await fixture()
  await signIn(page, data)
  const base = '/portal/projects/repair-pages/runs/record/'
  await page.goto(base + 'repair-distinct-pages?lang=en')
  await expect(page.getByRole('heading', { name: 'Imported evidence' })).toBeVisible()
  const strip = page.locator('.project-run-page-strip')
  await expect(strip.getByRole('button', { name: 'stock-ledger · v2 · p. 2' })).toHaveCount(2)
  await expect(strip.getByRole('button', { name: 'stock-ledger · v2 · p. 3' })).toHaveCount(2)
  await strip.getByRole('button', { name: 'neighbor-ledger · v2 · p. 3' }).click()
  await expect(page.getByRole('dialog')).toContainText('neighbor-ledger · v2 · p. 3 · Excerpt digest mismatch')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /Answer citation.*p\. 3/ }).click()
  await expect(page.getByRole('dialog')).toContainText('R3 frozen accessible excerpt')
  await expect(page.getByRole('dialog')).toContainText('V10 frozen case reference')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Time and fees', exact: true }).click()
  const timeline = page.locator('.project-run-timeline')
  await expect(timeline.getByRole('button', { name: /Retrieval/ })).toContainText('1 s')
  await expect(timeline.getByRole('button', { name: /Retrieval/ }).locator('.project-run-time-track > span'))
    .toHaveAttribute('style', /12\.5%.*25%/)
  await timeline.getByRole('button', { name: /Rerank/ }).click()
  await expect(timeline.getByRole('button', { name: /Rerank/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(timeline.getByRole('button', { name: /Rerank/ }).locator('.project-run-time-track > span')).toHaveCount(0)
  await expect(timeline.getByRole('button', { name: /Rerank/ })).toContainText('Not captured')
  await picture(page, info, 'p08-timeline-different-pages-en-1440')
  await page.getByRole('button', { name: 'Material flow', exact: true }).click()
  await expect(page.locator('.project-run-step-track').getByRole('button', { name: /Rerank/ })).toHaveAttribute('aria-pressed', 'true')
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto(base + 'repair-missing-pages?lang=zh')
  await expect(strip).toContainText('已确认空')
  await expect(strip).toContainText('未采集')
  await page.getByRole('button', { name: /回答引用.*88 页/ }).click()
  await expect(page.getByRole('dialog')).toContainText('第88 页 · 原文缺失')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '耗时与费用', exact: true }).click()
  await picture(page, info, 'p08-timeline-missing-pages-zh-360')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

async function holdPrivateReply(page: Page, id: string, marker: string) {
  await page.addInitScript(({ id, marker }) => {
    const original = window.fetch.bind(window)
    const dom = () => document.documentElement
    let sawRetiredBody = false
    function inspect() {
      if (dom().dataset.permissionChanged && document.body?.textContent?.includes(marker)) sawRetiredBody = true
    }
    new MutationObserver(inspect).observe(document, { childList: true, subtree: true, characterData: true })
    window.addEventListener('run-permission-changed', () => {
      dom().dataset.permissionChanged = String(Date.now())
      inspect()
    })
    window.addEventListener('inspect-run-retirement', () => {
      inspect()
      dom().dataset.privateRunEverRendered = String(sawRetiredBody)
    })
    window.fetch = async (url, options) => {
      if (String(url).endsWith('/overview/run-board/records/' + id) && !dom().dataset.authorizedReply) {
        const response = await original(url, { ...options, signal: undefined })
        const raw = await response.clone().json()
        if (response.status !== 200 || raw.title !== marker) return response
        dom().dataset.authorizedReply = String(Date.now())
        const parse = response.json.bind(response)
        Object.defineProperty(response, 'json', { value: async () => {
          const body = await parse()
          dom().dataset.replyDelivered = String(Date.now())
          dom().dataset.deliveredRun = body.id
          return body
        } })
        await new Promise<void>(done => window.addEventListener('release-authorized-run', () => done(), { once: true }))
        return response
      }
      return original(url, options)
    }
  }, { id, marker })
}

async function assertHeldReplyDiscarded(page: Page, marker: string, expectedRun: string, info: TestInfo) {
  await expect(page.getByText(marker, { exact: false })).toHaveCount(0)
  await page.evaluate(() => {
    window.dispatchEvent(new Event('run-permission-changed'))
    window.dispatchEvent(new Event('release-authorized-run'))
  })
  const root = page.locator('html')
  await expect(root).toHaveAttribute('data-delivered-run', expectedRun)
  await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => {
    window.dispatchEvent(new Event('inspect-run-retirement'))
    done()
  })))
  await expect(root).toHaveAttribute('data-private-run-ever-rendered', 'false')
  await expect(page.getByText(marker, { exact: false })).toHaveCount(0)
  await expect(page.locator('.project-run-evidence, .project-run-dialog')).toHaveCount(0)
  await expect(page.locator(`main a[href*="${expectedRun}"]`)).toHaveCount(0)
  const witness = await root.evaluate(node => ({
    authorizationTime: Number(node.getAttribute('data-authorized-reply')),
    newAccessObserved: Number(node.getAttribute('data-permission-changed')),
    oldBodyDelivered: Number(node.getAttribute('data-reply-delivered')),
    oldRun: node.getAttribute('data-delivered-run'),
    active: document.activeElement?.textContent?.trim().slice(0, 48),
  }))
  expect(witness.authorizationTime).toBeLessThanOrEqual(witness.newAccessObserved)
  expect(witness.oldBodyDelivered).toBeGreaterThanOrEqual(witness.newAccessObserved)
  await info.attach('late-authorized-response', { body: JSON.stringify(witness, null, 2), contentType: 'application/json' })
}

for (const action of ['switch account', 'revoke membership']) {
  test(`an authorized 200 delivered after ${action} is discarded`, async ({ page }, info) => {
    const data = await fixture()
    await signIn(page, data)
    const { id, marker, reader } = data.protected
    const other = await page.context().newPage()
    await other.goto('/?lang=en')
    await holdPrivateReply(page, id, marker)
    await page.goto(`/portal/projects/${data.project}/runs?lang=en`)
    await expect(page.getByRole('heading', { name: 'Evaluation runs' })).toBeVisible()
    await page.goto(`/portal/projects/${data.project}/runs/record/${id}?lang=en`)
    await expect(page.locator('html')).toHaveAttribute('data-authorized-reply', /^\d+$/)
    const mutateMembership = (argument: string) => promisify(execFile)(process.env.KEI_P01_PYTHON!, [
      '-X', 'utf8', '-B', resolve(dirname(fixturePath!), '../seed-runs.py'), argument,
    ], { env: process.env, windowsHide: true })
    let revoked = false
    try {
      if (action === 'switch account') {
        const exchange = await other.request.post('/api/v1/auth/login', { data: {
          email: reader, password: process.env.KEI_TEST_SETS_SECRET,
        } })
        expect(exchange.status()).toBe(200)
        await other.evaluate(() => {
          const event = new BroadcastChannel('kei-session')
          event.postMessage('changed')
          event.close()
        })
        await expect(page.getByRole('button', { name: /Account menu.*Sets reader/ })).toBeVisible()
        await expect(page.getByText('The record is unavailable or access is denied.')).toBeVisible()
      } else {
        await mutateMembership('revoke-running-viewer')
        revoked = true
        await page.evaluate(() => window.dispatchEvent(new Event('focus')))
        await expect(page.getByText('Project not found or access denied.')).toBeVisible()
      }
      await picture(page, info, 'retired-before-delivery')
      await assertHeldReplyDiscarded(page, marker, id, info)
      await picture(page, info, 'retired-evidence')
      await page.goBack({ waitUntil: 'commit' })
      if (action === 'switch account') {
        await expect(page.getByRole('heading', { name: 'Evaluation runs' })).toBeVisible()
      } else {
        await expect(page.getByText('Project not found or access denied.')).toBeVisible()
      }
      await expect(page.getByText(marker, { exact: false })).toHaveCount(0)
    } finally {
      if (revoked) await mutateMembership('restore-running-viewer')
      await other.close()
    }
  })
}
