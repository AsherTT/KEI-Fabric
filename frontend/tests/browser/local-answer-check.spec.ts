import { expect, test, type Page } from '@playwright/test'

const OPAQUE_CHECK_PATH =
  /^\/portal\/check\/local-(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{32})$/
const OPAQUE_CHECK_URL =
  /\/portal\/check\/local-(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{32})(?:\?.*)?$/

type FrameHeadingSample = {
  scrollY: number
  title: string
  top: number
  bottom: number
  left: number
  right: number
  textTop: number
  textBottom: number
  textLeft: number
  textRight: number
  topbarBottom: number
  viewportWidth: number
  viewportHeight: number
  liveClip: string | null
  turning: string | null
  focused: boolean
  textHitOK: boolean
  boxHitOK: boolean
  inViewport: boolean
  ancestors: Array<{ node: string; transform: string; clipPath: string; opacity: string; visibility: string }>
}

type ObservedTransition = {
  submitScrollY: number
  firstFrame: FrameHeadingSample
  stable: FrameHeadingSample
}

function assertLocalCheckUrlStructure(rawUrl: string, expectedSearch = '') {
  const parsed = new URL(rawUrl)
  expect(parsed.pathname).toMatch(OPAQUE_CHECK_PATH)
  expect(parsed.search).toBe(expectedSearch)
  expect(parsed.hash).toBe('')
  expect(parsed.username).toBe('')
  expect(parsed.password).toBe('')
}

function assertHeadingVisibleAndUnclipped(sample: FrameHeadingSample, expectedTitle: string) {
  expect(sample.title).toBe(expectedTitle)
  expect(sample.focused).toBe(true)
  expect(sample.inViewport).toBe(true)
  expect(sample.top).toBeGreaterThanOrEqual(sample.topbarBottom)
  expect(sample.bottom).toBeLessThanOrEqual(sample.viewportHeight)
  expect(sample.left).toBeGreaterThanOrEqual(0)
  expect(sample.right).toBeLessThanOrEqual(sample.viewportWidth)
  expect(sample.textTop).toBeGreaterThanOrEqual(sample.topbarBottom)
  expect(sample.textBottom).toBeLessThanOrEqual(sample.viewportHeight)
  expect(sample.textLeft).toBeGreaterThanOrEqual(0)
  expect(sample.textRight).toBeLessThanOrEqual(sample.viewportWidth)
  expect(sample.liveClip).toBe('none')
  expect(sample.turning).toBeNull()
  expect(sample.ancestors).toEqual([])
  expect(sample.textHitOK).toBe(true)
  expect(sample.boxHitOK).toBe(true)
}

async function settleAnimations(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready
    const running = document
      .getAnimations()
      .filter(
        (animation) =>
          animation.playState === 'running' &&
          Number.isFinite(animation.effect?.getComputedTiming().endTime),
      )
    await Promise.allSettled(running.map((animation) => animation.finished))
  })
}

async function installFirstFrameObserver(page: Page) {
  await page.evaluate(() => {
    const win = window as unknown as {
      __b02Obs?: { submitScrollY: number; frames: FrameHeadingSample[]; done: boolean }
      __b02Measure?: () => FrameHeadingSample | null
    }
    win.__b02Obs = { submitScrollY: -1, frames: [], done: false }
    function measure(): FrameHeadingSample | null {
      const h1 = document.querySelector<HTMLElement>('.local-result-page h1')
      const topbar = document.querySelector<HTMLElement>('.portal-page .topbar')
      if (!h1) return null
      const rect = h1.getBoundingClientRect()
      const range = document.createRange()
      range.selectNodeContents(h1)
      const textRect = range.getBoundingClientRect()
      const live = h1.closest<HTMLElement>('.turn-live')
      const topbarBottom = topbar ? topbar.getBoundingClientRect().bottom : 0
      const textHit = document.elementFromPoint(
        (textRect.left + textRect.right) / 2,
        (textRect.top + textRect.bottom) / 2,
      )
      const boxHit = document.elementFromPoint(
        (rect.left + rect.right) / 2,
        (rect.top + rect.bottom) / 2,
      )
      const ancestors: FrameHeadingSample['ancestors'] = []
      for (let el: HTMLElement | null = h1; el; el = el.parentElement) {
        const s = getComputedStyle(el)
        if (
          s.opacity !== '1' ||
          s.transform !== 'none' ||
          s.visibility !== 'visible' ||
          s.clipPath !== 'none'
        ) {
          ancestors.push({
            node: el.tagName + (el.classList.length ? '.' + [...el.classList].join('.') : ''),
            transform: s.transform,
            clipPath: s.clipPath,
            opacity: s.opacity,
            visibility: s.visibility,
          })
        }
      }
      const inViewport =
        rect.width > 0 &&
        rect.height > 0 &&
        rect.top >= topbarBottom &&
        rect.bottom <= window.innerHeight &&
        rect.left >= 0 &&
        rect.right <= window.innerWidth &&
        textRect.top >= topbarBottom &&
        textRect.bottom <= window.innerHeight &&
        textRect.left >= 0 &&
        textRect.right <= window.innerWidth
      return {
        scrollY: window.scrollY,
        title: (h1.textContent ?? '').trim(),
        top: rect.top,
        bottom: rect.bottom,
        left: rect.left,
        right: rect.right,
        textTop: textRect.top,
        textBottom: textRect.bottom,
        textLeft: textRect.left,
        textRight: textRect.right,
        topbarBottom,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        liveClip: live ? getComputedStyle(live).clipPath : null,
        turning: live?.parentElement?.dataset?.travel ?? null,
        focused: document.activeElement === h1,
        textHitOK: textHit === h1 || (textHit ? h1.contains(textHit) : false),
        boxHitOK: boxHit === h1 || (boxHit ? h1.contains(boxHit) : false),
        inViewport,
        ancestors,
      }
    }
    win.__b02Measure = measure
    document.addEventListener(
      'submit',
      () => {
        if (win.__b02Obs) win.__b02Obs.submitScrollY = window.scrollY
      },
      { capture: true, once: true },
    )
    const observer = new MutationObserver(() => {
      if (!win.__b02Obs || win.__b02Obs.submitScrollY < 0 || !document.querySelector('.local-result-page h1')) return
      observer.disconnect()
      const sampleFrame = () => {
        const snap = measure()
        if (snap && win.__b02Obs) win.__b02Obs.frames.push(snap)
        if (win.__b02Obs && win.__b02Obs.frames.length < 2) {
          requestAnimationFrame(sampleFrame)
        } else if (win.__b02Obs) {
          win.__b02Obs.done = true
        }
      }
      requestAnimationFrame(sampleFrame)
    })
    observer.observe(document.documentElement, { childList: true, subtree: true })
  })
}

async function collectObservedTransition(page: Page): Promise<ObservedTransition> {
  await page.waitForFunction(() => Boolean((window as unknown as { __b02Obs?: { done: boolean } }).__b02Obs?.done))
  await settleAnimations(page)
  return page.evaluate(async () => {
    const win = window as unknown as {
      __b02Obs: { submitScrollY: number; frames: FrameHeadingSample[] }
      __b02Measure: () => FrameHeadingSample | null
    }
    const stable = await new Promise<FrameHeadingSample | null>((resolve) =>
      requestAnimationFrame(() => resolve(win.__b02Measure())),
    )
    return {
      submitScrollY: win.__b02Obs.submitScrollY,
      firstFrame: win.__b02Obs.frames[0],
      stable: stable!,
    }
  })
}

test('免登录从工作台目录直达本地财报单题检查，覆盖失败、通过、待核、唯一路由键、重查与刷新失效不复用', async ({
  page,
}, info) => {
  const apiRequests: { path: string; method: string }[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname.startsWith('/api/')) {
      apiRequests.push({ path: url.pathname, method: request.method() })
    }
  })

  await page.goto('/portal/catalog')
  await expect(page.getByRole('heading', { level: 1, name: '资产目录' })).toBeVisible()
  await expect(page.getByRole('heading', { name: '公开只读示例' })).toBeVisible()

  const entrySection = page.locator('section.local-check-entry')
  await expect(entrySection).toBeVisible()
  const entryLink = entrySection.getByRole('link', { name: '检查已有回答' })
  await expect(entryLink).toBeVisible()

  const requestsBeforeCheck = apiRequests.length

  await entryLink.click()
  await expect(page).toHaveURL(/\/portal\/check$/)
  await expect(page.getByRole('heading', { level: 1, name: '检查已有回答' })).toBeFocused()
  await expect(page.locator('.local-check-page select')).toHaveCount(0)
  await expect(page.locator('dialog.drawer[open]')).toHaveCount(0)

  const sourcesBtn = page.getByRole('button', { name: '查看来源' })
  await sourcesBtn.click()
  await expect(page.getByRole('button', { name: '收起' })).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByText('模拟财报 · 第 2–3 页（收入在第 2 页）')).toBeVisible()
  await settleAnimations(page)
  await page.screenshot({ path: info.outputPath('b02-form-1440.png') })

  const seenUrls: string[] = []

  // 1. Default 120 万元 + 第 3 页 -> amount passed, position failed, support failed.
  await page.getByRole('button', { name: '检查这一题' }).click()
  await expect(page).toHaveURL(OPAQUE_CHECK_URL)
  const firstUrl = page.url()
  seenUrls.push(firstUrl)
  assertLocalCheckUrlStructure(firstUrl)
  expect(firstUrl).not.toMatch(/\/local-1$/)
  await expect(page.locator('.local-result-kicker')).toContainText('LOCAL-01')
  await expect(page.getByRole('heading', { level: 1, name: '金额正确，引用页有误' })).toBeFocused()
  await expect(page.locator('.local-result-card .local-pill.red')).toHaveText('未通过')
  const findings = page.locator('.local-findings li')
  await expect(findings.nth(0)).toContainText('通过')
  await expect(findings.nth(1)).toContainText('未通过')
  await expect(findings.nth(2)).toContainText('未通过')
  await expect(page.locator('.local-sheet').nth(0)).toContainText('本期收入为 120 万元。')
  await expect(page.locator('.local-sheet').nth(0)).toContainText('参考位置')
  await expect(page.locator('.local-sheet').nth(1)).toContainText('本期支出为 30 万元。')
  await expect(page.locator('.local-sheet').nth(1)).toContainText('本次引用')
  await settleAnimations(page)
  await page.screenshot({ path: info.outputPath('b02-result-fail-1440.png') })

  // 2. Edit and recheck -> switch to 第 2 页 via P02 liquid-switch RadioGroup -> passed.
  await page.getByRole('button', { name: '修改后重查' }).click()
  await expect(page).toHaveURL(/\/portal\/check$/)
  await page.getByRole('radio', { name: '第 2 页' }).click()
  await expect(page.getByRole('radio', { name: '第 2 页' })).toBeChecked()
  await page.getByRole('button', { name: '检查这一题' }).click()
  await expect(page).toHaveURL(OPAQUE_CHECK_URL)
  const secondUrl = page.url()
  seenUrls.push(secondUrl)
  assertLocalCheckUrlStructure(secondUrl)
  await expect(page.locator('.local-result-kicker')).toContainText('LOCAL-02')
  await expect(page.getByRole('heading', { level: 1, name: '金额和出处均正确' })).toBeFocused()
  await expect(page.locator('.local-result-card .local-pill.green')).toHaveText('通过')
  await expect(findings.nth(0)).toContainText('通过')
  await expect(findings.nth(1)).toContainText('通过')
  await expect(findings.nth(2)).toContainText('通过')
  await settleAnimations(page)
  await page.screenshot({ path: info.outputPath('b02-result-pass-1440.png') })

  // 3. Edit -> CNY unit conversion + missing citation -> needs review (amber).
  await page.getByRole('button', { name: '修改后重查' }).click()
  await page.getByLabel('已有回答').fill('1,200,000 CNY')
  await page.getByRole('radio', { name: '未采集引用' }).click()
  await expect(page.locator('.local-warn')).toContainText('缺少引用，出处待核')
  await page.getByRole('button', { name: '检查这一题' }).click()
  await expect(page).toHaveURL(OPAQUE_CHECK_URL)
  seenUrls.push(page.url())
  assertLocalCheckUrlStructure(page.url())
  await expect(page.locator('.local-result-kicker')).toContainText('LOCAL-03')
  await expect(page.getByRole('heading', { level: 1, name: '金额正确，缺少引用' })).toBeVisible()
  await expect(page.locator('.local-result-card .local-pill.amber')).toHaveText('待核对')
  await expect(findings.nth(0)).toContainText('通过')
  await expect(findings.nth(1)).toContainText('待核对')
  await expect(findings.nth(2)).toContainText('待核对')

  // 4. Edit -> page 2 only without excerpt -> needs review + source sheet shows missing excerpt.
  await page.getByRole('button', { name: '修改后重查' }).click()
  await page.getByLabel('已有回答').fill('1200000 元')
  await page.getByRole('radio', { name: '第 2 页' }).click()
  await page.getByRole('checkbox', { name: '仅有页码，未采集引用正文' }).check()
  await page.getByRole('button', { name: '检查这一题' }).click()
  await expect(page).toHaveURL(OPAQUE_CHECK_URL)
  seenUrls.push(page.url())
  assertLocalCheckUrlStructure(page.url())
  await expect(page.locator('.local-result-kicker')).toContainText('LOCAL-04')
  await expect(page.getByRole('heading', { level: 1, name: '页码正确，正文待核对' })).toBeVisible()
  await expect(page.locator('.local-sheet').nth(0)).toContainText('未采集本页正文，仅保留引用位置。')
  await settleAnimations(page)
  await page.screenshot({ path: info.outputPath('b02-result-pending-1440.png') })

  // 5. Blank validation, full sentence (never guessed), and explicit-error priority.
  await page.getByRole('button', { name: '修改后重查' }).click()
  const answerInput = page.getByLabel('已有回答')
  await answerInput.fill('   ')
  await expect(page.getByRole('alert')).toContainText('请先填写回答')
  await expect(page.getByRole('button', { name: '检查这一题' })).toBeDisabled()

  await answerInput.fill('本期收入为 120 万元')
  await page.getByRole('radio', { name: '第 2 页' }).click()
  await page.getByRole('button', { name: '检查这一题' }).click()
  await expect(page).toHaveURL(OPAQUE_CHECK_URL)
  seenUrls.push(page.url())
  assertLocalCheckUrlStructure(page.url())
  await expect(page.locator('.local-result-kicker')).toContainText('LOCAL-05')
  await expect(page.getByRole('heading', { level: 1, name: '回答格式需人工核对' })).toBeVisible()
  await expect(findings.nth(0)).toContainText('待核对')

  await page.getByRole('button', { name: '修改后重查' }).click()
  await page.getByLabel('已有回答').fill('210 万元')
  await page.getByRole('radio', { name: '未采集引用' }).click()
  await page.getByRole('button', { name: '检查这一题' }).click()
  await expect(page).toHaveURL(OPAQUE_CHECK_URL)
  seenUrls.push(page.url())
  assertLocalCheckUrlStructure(page.url())
  await expect(page.locator('.local-result-kicker')).toContainText('LOCAL-06')
  await expect(page.getByRole('heading', { level: 1, name: '回答金额与原文不符' })).toBeVisible()
  await expect(page.locator('.local-result-card .local-pill.red')).toHaveText('未通过')
  expect(new Set(seenUrls).size).toBe(6)

  // 6. Zero new API calls and zero persistent storage writes during entire local check flow.
  expect(apiRequests.slice(requestsBeforeCheck)).toEqual([])
  const storageSnapshot = await page.evaluate(() => ({
    local: Object.entries(localStorage),
    session: Object.entries(sessionStorage),
  }))
  expect(JSON.stringify(storageSnapshot)).not.toContain('LOCAL-')
  expect(JSON.stringify(storageSnapshot)).not.toContain('210 万元')

  // 7. Return to catalog, independently reopen LOCAL-01/LOCAL-02, and verify back/forward.
  await page.getByRole('link', { name: '返回资产目录' }).click()
  await expect(page).toHaveURL(/\/portal\/catalog$/)
  const history = page.getByLabel('本次页面本地检查记录')
  await expect(history).toContainText('LOCAL-01')
  await expect(history).toContainText('LOCAL-02')
  await expect(history).toContainText('LOCAL-06')
  await settleAnimations(page)
  await page.screenshot({ path: info.outputPath('b02-catalog-history-1440.png') })

  await history.getByRole('link', { name: /LOCAL-02/ }).click()
  await expect(page).toHaveURL(secondUrl)
  await expect(page.getByRole('heading', { level: 1, name: '金额和出处均正确' })).toBeVisible()

  await page.getByRole('link', { name: '返回资产目录' }).click()
  await history.getByRole('link', { name: /LOCAL-01/ }).click()
  await expect(page).toHaveURL(firstUrl)
  await expect(page.getByRole('heading', { level: 1, name: '金额正确，引用页有误' })).toBeVisible()
  await expect(page.locator('.local-given-answer')).toContainText('120 万元')
  await expect(page.locator('.local-given-answer')).toContainText('第 3 页')

  await page.goBack()
  await expect(page).toHaveURL(/\/portal\/catalog$/)
  await page.goForward()
  await expect(page).toHaveURL(firstUrl)
  await expect(page.getByRole('heading', { level: 1, name: '金额正确，引用页有误' })).toBeVisible()

  // 8. Reload old record -> unavailable -> create fresh first record -> old URL stays unavailable (never reused).
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: '找不到这次本地检查' })).toBeVisible()
  await expect(page.getByRole('link', { name: '返回资产目录' })).toBeVisible()
  await expect(page.getByRole('link', { name: '重新检查' })).toBeVisible()
  await page.screenshot({ path: info.outputPath('b02-unavailable-1440.png') })

  await page.getByRole('link', { name: '重新检查' }).click()
  await expect(page).toHaveURL(/\/portal\/check$/)
  await page.getByLabel('已有回答').fill('1,111,111 CNY')
  await page.getByRole('button', { name: '检查这一题' }).click()
  await expect(page).toHaveURL(OPAQUE_CHECK_URL)
  const freshAfterReloadUrl = page.url()
  assertLocalCheckUrlStructure(freshAfterReloadUrl)
  expect(freshAfterReloadUrl).not.toBe(firstUrl)
  await expect(page.locator('.local-result-kicker')).toContainText('LOCAL-01')
  await expect(page.locator('.local-given-answer')).toContainText('1,111,111 CNY')
  const sameDocOrigin = await page.evaluate(() => performance.timeOrigin)

  // Same-document browser history back to the pre-reload URL must still show unavailable (never the new LOCAL-01),
  // and going forward in the same document must still read the new record without reloading.
  await page.goBack()
  await page.goBack()
  await expect(page).toHaveURL(firstUrl)
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(sameDocOrigin)
  await expect(page.getByRole('heading', { level: 1, name: '找不到这次本地检查' })).toBeVisible()
  await expect(page.locator('.local-given-answer')).toHaveCount(0)

  await page.goForward()
  await page.goForward()
  await expect(page).toHaveURL(freshAfterReloadUrl)
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(sameDocOrigin)
  await expect(page.locator('.local-result-kicker')).toContainText('LOCAL-01')
  await expect(page.locator('.local-given-answer')).toContainText('1,111,111 CNY')

  // Legacy local-<digits> still shows unavailable; malformed paths strictly 404.
  await page.goto('/portal/check/local-1')
  await expect(page.getByRole('heading', { level: 1, name: '找不到这次本地检查' })).toBeVisible()

  await page.goto('/portal/check/invalid-id')
  await expect(page.getByRole('heading', { name: '页面不存在' })).toBeVisible()
})

test('360×800 窄屏中英文鼠标与键盘提交首帧无裁切可命中、语言继承恢复、G2 单选语义与减少动态可用', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 360, height: 800 })

  // A. Normal motion (PaperTurn enabled): Chinese 360x800 mouse submit from bottom of form.
  await page.goto('/portal/check')
  await expect(page.getByRole('heading', { level: 1, name: '检查已有回答' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('zh-CN')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)

  // G2 visible RadioGroup semantics: role=radio, aria-checked toggles on ArrowLeft/Right, no aria-pressed.
  const radios = page.getByRole('radio')
  await expect(radios).toHaveCount(3)
  for (let i = 0; i < 3; i++) {
    expect(await radios.nth(i).getAttribute('aria-pressed')).toBeNull()
  }
  const page3Radio = page.getByRole('radio', { name: '第 3 页' })
  await expect(page3Radio).toHaveAttribute('aria-checked', 'true')
  await page3Radio.focus()
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByRole('radio', { name: '第 2 页' })).toHaveAttribute('aria-checked', 'true')
  await page.keyboard.press('ArrowRight')
  await expect(page3Radio).toHaveAttribute('aria-checked', 'true')

  const zhSubmitBtn = page.getByRole('button', { name: '检查这一题' })
  await zhSubmitBtn.scrollIntoViewIfNeeded()
  await installFirstFrameObserver(page)
  await zhSubmitBtn.click()
  await expect(page).toHaveURL(OPAQUE_CHECK_URL)
  const zhDefaultObs = await collectObservedTransition(page)
  expect(zhDefaultObs.submitScrollY).toBeGreaterThan(200)
  assertHeadingVisibleAndUnclipped(zhDefaultObs.firstFrame, '金额正确，引用页有误')
  assertHeadingVisibleAndUnclipped(zhDefaultObs.stable, '金额正确，引用页有误')

  // Vertical stacking at 360px and 查看原文 focus stays on 原文对照 (never stolen back).
  const boxes = await page.locator('.local-result-grid > .local-card').evaluateAll((nodes) =>
    nodes.map((node) => node.getBoundingClientRect().top),
  )
  expect(boxes.length).toBe(2)
  expect(boxes[1]).toBeGreaterThan(boxes[0])
  await page.getByRole('button', { name: '查看原文' }).click()
  await expect(page.getByRole('heading', { level: 2, name: '原文对照' })).toBeFocused()
  await page.screenshot({ path: info.outputPath('b02-result-360.png') })

  // B. Reduced motion + Keyboard Enter submit from bottom of form (Chinese).
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/portal/check')
  await expect(page.getByRole('heading', { level: 1, name: '检查已有回答' })).toBeVisible()
  const transitionDuration = await page.evaluate(() => {
    const el = document.querySelector('.local-method')
    return el ? getComputedStyle(el, '::before').transitionDuration : ''
  })
  expect(transitionDuration).toBe('0s')
  await page.screenshot({ path: info.outputPath('b02-form-360.png') })

  const zhSubmitKb = page.getByRole('button', { name: '检查这一题' })
  await zhSubmitKb.scrollIntoViewIfNeeded()
  await installFirstFrameObserver(page)
  await zhSubmitKb.focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(OPAQUE_CHECK_URL)
  const zhReducedObs = await collectObservedTransition(page)
  expect(zhReducedObs.submitScrollY).toBeGreaterThan(200)
  assertHeadingVisibleAndUnclipped(zhReducedObs.firstFrame, '金额正确，引用页有误')
  assertHeadingVisibleAndUnclipped(zhReducedObs.stable, '金额正确，引用页有误')

  // C. English ?lang=en language scoping, catalog card en vs zh-CN shell, and 360x800 mouse & keyboard submit.
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/portal/catalog?lang=en')
  await expect(page.getByRole('heading', { level: 1, name: '资产目录' })).toBeVisible()
  await expect(page.locator('.local-check-entry')).toBeVisible()
  const catalogLangs = await page.evaluate(() => ({
    html: document.documentElement.lang,
    entry: document.querySelector('.local-check-entry')?.closest('[lang]')?.getAttribute('lang'),
    catalogHeading: document.querySelector('h1')?.closest('[lang]')?.getAttribute('lang'),
    topbar: document.querySelector('.topbar')?.closest('[lang]')?.getAttribute('lang'),
  }))
  expect(catalogLangs).toEqual({
    html: 'zh-CN',
    entry: 'en',
    catalogHeading: 'zh-CN',
    topbar: 'zh-CN',
  })

  await page.getByRole('link', { name: 'Check existing answer' }).click()
  await expect(page).toHaveURL(/\/portal\/check\?lang=en$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Check existing answer' })).toBeVisible()
  const formLangs = await page.evaluate(() => ({
    html: document.documentElement.lang,
    mainSection: document.querySelector('.local-check-page')?.closest('[lang]')?.getAttribute('lang'),
    topbar: document.querySelector('.topbar')?.closest('[lang]')?.getAttribute('lang'),
    rail: document.querySelector('.rail')?.closest('[lang]')?.getAttribute('lang'),
    breadCatalog: document.querySelector('.bread a')?.closest('[lang]')?.getAttribute('lang'),
  }))
  expect(formLangs).toEqual({
    html: 'en',
    mainSection: 'en',
    topbar: 'zh-CN',
    rail: 'zh-CN',
    breadCatalog: 'zh-CN',
  })

  // Page-only excerpt missing -> submit via mouse from bottom of English 360x800 form (default motion).
  await page.getByRole('radio', { name: 'Page 2' }).click()
  await page.getByRole('checkbox', { name: 'Page number only, no excerpt' }).check()
  const enSubmitBtn = page.getByRole('button', { name: 'Check answer' })
  await enSubmitBtn.scrollIntoViewIfNeeded()
  await installFirstFrameObserver(page)
  await enSubmitBtn.click()
  await expect(page).toHaveURL(OPAQUE_CHECK_URL)
  assertLocalCheckUrlStructure(page.url(), '?lang=en')
  const enMouseObs = await collectObservedTransition(page)
  expect(enMouseObs.submitScrollY).toBeGreaterThan(200)
  assertHeadingVisibleAndUnclipped(enMouseObs.firstFrame, 'Correct page, excerpt missing')
  assertHeadingVisibleAndUnclipped(enMouseObs.stable, 'Correct page, excerpt missing')
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('en')
  expect(
    await page.evaluate(() => document.querySelector('.local-result-page')?.closest('[lang]')?.getAttribute('lang')),
  ).toBe('en')

  // Wrong amount + no citation -> submit via keyboard Enter from bottom of English 360x800 form (default motion).
  await page.getByRole('button', { name: 'Edit and recheck' }).click()
  await page.getByLabel('Existing answer').fill('1,300,000 CNY')
  await page.getByRole('radio', { name: 'No citation' }).click()
  const enSubmitKb = page.getByRole('button', { name: 'Check answer' })
  await enSubmitKb.scrollIntoViewIfNeeded()
  await installFirstFrameObserver(page)
  await enSubmitKb.focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(OPAQUE_CHECK_URL)
  assertLocalCheckUrlStructure(page.url(), '?lang=en')
  const enKbDefaultObs = await collectObservedTransition(page)
  expect(enKbDefaultObs.submitScrollY).toBeGreaterThan(200)
  assertHeadingVisibleAndUnclipped(enKbDefaultObs.firstFrame, 'Amount does not match')
  assertHeadingVisibleAndUnclipped(enKbDefaultObs.stable, 'Amount does not match')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)

  // English reduced motion keyboard Enter from bottom of form.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.getByRole('button', { name: 'Edit and recheck' }).click()
  const enSubmitReduced = page.getByRole('button', { name: 'Check answer' })
  await enSubmitReduced.scrollIntoViewIfNeeded()
  await installFirstFrameObserver(page)
  await enSubmitReduced.focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(OPAQUE_CHECK_URL)
  const enKbReducedObs = await collectObservedTransition(page)
  expect(enKbReducedObs.submitScrollY).toBeGreaterThan(200)
  assertHeadingVisibleAndUnclipped(enKbReducedObs.firstFrame, 'Amount does not match')
  assertHeadingVisibleAndUnclipped(enKbReducedObs.stable, 'Amount does not match')

  // Reload unavailable keeps lang=en; returning to catalog & legacy route restores html lang=zh-CN.
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'Local check unavailable' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('en')
  expect(
    await page.evaluate(() => document.querySelector('.local-check-page')?.closest('[lang]')?.getAttribute('lang')),
  ).toBe('en')

  await page.getByRole('link', { name: 'Back to catalog' }).click()
  await expect(page).toHaveURL(/\/portal\/catalog\?lang=en$/)
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('zh-CN')
  expect(
    await page.evaluate(() => document.querySelector('.local-check-entry')?.closest('[lang]')?.getAttribute('lang')),
  ).toBe('en')

  await page.goto('/portal/check?lang=zh')
  await expect(page.getByRole('heading', { level: 1, name: '检查已有回答' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('zh-CN')

  await page.goto('/portal/finance/quality')
  await expect(page.getByRole('heading', { level: 1, name: '财报问答评测集' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('zh-CN')
})

test('合法固定 UUID 含 120 不误报、答案泄漏反例被检出、真实随机键唯一且其他路由保留正常翻页', async ({
  browser,
}) => {
  // 1. Positive control: valid v4 UUID containing '120' passes full URL structural check without false positive.
  const fixedUuid = '01200000-0000-4000-8000-000000000000'
  const fixedContext = await browser.newContext()
  const fixedPage = await fixedContext.newPage()
  await fixedPage.addInitScript((uuid) => {
    crypto.randomUUID = () => uuid as `${string}-${string}-${string}-${string}-${string}`
  }, fixedUuid)
  await fixedPage.goto('/portal/check')
  await fixedPage.getByRole('button', { name: '检查这一题' }).click()
  await expect(fixedPage).toHaveURL(new RegExp(`/portal/check/local-${fixedUuid}$`))
  assertLocalCheckUrlStructure(fixedPage.url())
  expect(fixedPage.url()).toContain('120')
  await expect(fixedPage.locator('.local-given-answer')).toContainText('120 万元')
  await fixedContext.close()

  // 2. Negative control: URL structural assertion rejects leaked answers in pathname, query, hash, or legacy numeric path.
  for (const leaked of [
    'http://127.0.0.1:18218/portal/check/local-120万元',
    `http://127.0.0.1:18218/portal/check/local-${fixedUuid}?answer=120`,
    `http://127.0.0.1:18218/portal/check/local-${fixedUuid}#120`,
    'http://127.0.0.1:18218/portal/check/local-1',
  ]) {
    expect(() => assertLocalCheckUrlStructure(leaked)).toThrow()
  }

  // 3. Controlled-variable real-random uniqueness & zero persistence/URL leak + normal PaperTurn on other routes.
  const cleanContext = await browser.newContext({ viewport: { width: 360, height: 800 } })
  const page = await cleanContext.newPage()
  await page.goto('/portal/check')
  await page.getByLabel('评测目标').fill('隐私哨兵-NOHEX')
  await page.getByLabel('已有回答').fill('987,654 元')
  await page.getByRole('button', { name: '检查这一题' }).click()
  await expect(page).toHaveURL(OPAQUE_CHECK_URL)
  const urlA = page.url()
  assertLocalCheckUrlStructure(urlA)
  expect(decodeURIComponent(urlA)).not.toContain('NOHEX')

  await page.getByRole('button', { name: '修改后重查' }).click()
  await page.getByRole('button', { name: '检查这一题' }).click()
  await expect(page).toHaveURL(OPAQUE_CHECK_URL)
  const urlB = page.url()
  assertLocalCheckUrlStructure(urlB)
  expect(urlB).not.toBe(urlA)

  const persisted = await page.evaluate(() => ({
    local: Object.keys(localStorage),
    session: Object.keys(sessionStorage),
    cookie: document.cookie,
  }))
  expect(persisted).toEqual({ local: [], session: [], cookie: '' })

  // Non-fresh transition (catalog -> finance/quality) retains normal PaperTurn travel.
  await page.goto('/portal/catalog')
  await expect(page.getByRole('heading', { level: 1, name: '资产目录' })).toBeVisible()
  await page.evaluate(() => {
    const win = window as unknown as { __turnSeen?: boolean }
    win.__turnSeen = false
    const stage = document.querySelector<HTMLElement>('.turn-stage')
    if (!stage) return
    const obs = new MutationObserver(() => {
      if (stage.dataset.travel) win.__turnSeen = true
    })
    obs.observe(stage, { attributes: true, attributeFilter: ['data-travel'] })
  })
  await page.getByRole('link', { name: /财报问答评测集/ }).click()
  await expect(page.getByRole('heading', { level: 1, name: '财报问答评测集' })).toBeVisible()
  expect(await page.evaluate(() => Boolean((window as unknown as { __turnSeen?: boolean }).__turnSeen))).toBe(true)
  await cleanContext.close()
})

test('账号切换清空页面会话内存中的本地检查记录，且新账号新记录不复用旧账号地址', async ({ page }) => {
  // Controlled auth/me mock to verify principal remount isolation without real credentials.
  let principal: { authenticated: boolean; user: { id: string; display_name: string; email: string } | null } = {
    authenticated: false,
    user: null,
  }
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(principal) }),
  )
  await page.route('**/api/v1/projects', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) }),
  )

  await page.goto('/portal/check')
  await page.getByLabel('已有回答').fill('120 万元')
  await page.getByRole('button', { name: '检查这一题' }).click()
  await expect(page).toHaveURL(OPAQUE_CHECK_URL)
  const guestUrl = page.url()
  assertLocalCheckUrlStructure(guestUrl)
  await expect(page.getByRole('heading', { level: 1, name: '金额正确，引用页有误' })).toBeVisible()

  // Simulate switching principal from guest to signed-in user via real BroadcastChannel('kei-session').
  principal = {
    authenticated: true,
    user: { id: 'synth-user-b02', display_name: '合成用户', email: 'synth@example.invalid' },
  }
  await page.evaluate(() => {
    const ch = new BroadcastChannel('kei-session')
    ch.postMessage('changed')
    ch.close()
  })

  await expect(page.getByRole('heading', { level: 1, name: '找不到这次本地检查' })).toBeVisible()

  // Signed-in user creates a record: unique URL distinct from guestUrl; switching to another user clears it too.
  await page.getByRole('link', { name: '重新检查' }).click()
  await page.getByLabel('已有回答').fill('1,200,000 CNY')
  await page.getByRole('button', { name: '检查这一题' }).click()
  await expect(page).toHaveURL(OPAQUE_CHECK_URL)
  const user1Url = page.url()
  assertLocalCheckUrlStructure(user1Url)
  expect(user1Url).not.toBe(guestUrl)
  await expect(page.locator('.local-result-kicker')).toContainText('LOCAL-01')

  // Revisiting guestUrl in-session via history still shows unavailable, never user1's record.
  await page.goBack()
  await page.goBack()
  await expect(page).toHaveURL(guestUrl)
  await expect(page.getByRole('heading', { level: 1, name: '找不到这次本地检查' })).toBeVisible()

  await page.goForward()
  await page.goForward()
  await expect(page).toHaveURL(user1Url)
  await expect(page.getByRole('heading', { level: 1, name: '金额正确，引用页有误' })).toBeVisible()

  principal = {
    authenticated: true,
    user: { id: 'synth-user-b02-other', display_name: '另一用户', email: 'other@example.invalid' },
  }
  await page.evaluate(() => {
    const ch = new BroadcastChannel('kei-session')
    ch.postMessage('changed')
    ch.close()
  })
  await expect(page.getByRole('heading', { level: 1, name: '找不到这次本地检查' })).toBeVisible()
})
