import { expect, test, type CDPSession, type Page } from '@playwright/test'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const fixturePath = process.env.KEI_UX_POLISH_FIXTURE
const secret = process.env.KEI_UX_POLISH_SECRET
const screenshotDir = process.env.KEI_UX_POLISH_SCREENSHOT_DIR
const auditOut = process.env.KEI_UX_POLISH_AUDIT_OUT

test.skip(!fixturePath || !secret, 'Requires isolated b07-ux-polish-01 fixture')

type UxFixture = {
  project: string
  email: string
  runId: string
  runSha: string
  scenarioId: string
  calibrationId: string
  reviewItemId: string
  issueId: string
}

const SPEC_1440_SIZES = [13, 14, 16, 18, 24, 32, 44.64, 59.04]
const ALLOWED_FONT_RE = /^(Manrope|Noto Sans SC|HearHan)/i
const FORBIDDEN_FONT_RE = /(Geist|KEI Text SC|Microsoft YaHei|Segoe UI|SimSun|SimHei|Arial|Consolas|Cascadia)/i

async function loadFixture(): Promise<UxFixture> {
  return JSON.parse(await readFile(fixturePath!, 'utf8'))
}

async function snap(page: Page, name: string, disableAnimations = true) {
  if (!screenshotDir) return
  await mkdir(screenshotDir, { recursive: true })
  await page.evaluate(async () => {
    await document.fonts.ready
  })
  await page.screenshot({
    path: join(screenshotDir, name),
    fullPage: true,
    animations: disableAnimations ? 'disabled' : 'allow',
  })
}

async function auditPageTypography(page: Page, cdp: CDPSession, label: string) {
  await page.evaluate(async () => {
    await document.fonts.ready
  })
  const domStats = await page.evaluate(() => {
    const sizes = new Map<string, string[]>()
    const visibleTextSelectors: string[] = []
    let counter = 0
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    const seenEl = new Set<Element>()
    let node: Node | null
    while ((node = walker.nextNode())) {
      const text = node.textContent?.trim()
      if (!text) continue
      const el = node.parentElement
      if (!el || seenEl.has(el)) continue
      if (el.closest('svg, style, script, noscript, [hidden], [aria-hidden="true"]')) continue
      const rect = el.getBoundingClientRect()
      if (rect.width < 1 || rect.height < 1) continue
      const cs = getComputedStyle(el)
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue
      if (cs.clipPath.includes('50%') && rect.width <= 2 && rect.height <= 2) continue
      seenEl.add(el)
      const px = Number.parseFloat(cs.fontSize)
      if (!Number.isFinite(px) || px <= 0) continue
      const rounded = String(Math.round(px * 100) / 100)
      const samples = sizes.get(rounded) ?? []
      if (samples.length < 3) samples.push(`${el.tagName.toLowerCase()}.${el.className || ''}: ${text.slice(0, 24)}`)
      sizes.set(rounded, samples)

      const tag = `kei-audit-${++counter}`
      el.setAttribute('data-kei-audit', tag)
      visibleTextSelectors.push(tag)
    }
    return {
      sizes: Object.fromEntries(sizes),
      tags: visibleTextSelectors,
    }
  })

  const { root } = await cdp.send('DOM.getDocument', { depth: -1 })
  const platformFonts = new Map<string, number>()
  const rogueFonts: { font: string; text: string; tag: string }[] = []

  for (const tag of domStats.tags) {
    const { nodeId } = await cdp.send('DOM.querySelector', {
      nodeId: root.nodeId,
      selector: `[data-kei-audit="${tag}"]`,
    })
    if (!nodeId) continue
    try {
      const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId })
      for (const f of fonts) {
        platformFonts.set(f.familyName, (platformFonts.get(f.familyName) ?? 0) + f.glyphCount)
        if (!ALLOWED_FONT_RE.test(f.familyName) || FORBIDDEN_FONT_RE.test(f.familyName)) {
          const text = await page.locator(`[data-kei-audit="${tag}"]`).first().innerText().catch(() => '')
          rogueFonts.push({ font: f.familyName, text: text.slice(0, 60), tag })
        }
      }
    } catch {
      // Transient detached node
    }
  }

  // Clean up audit attributes
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('[data-kei-audit]')) {
      el.removeAttribute('data-kei-audit')
    }
  })

  return {
    label,
    sizes: domStats.sizes,
    platformFonts: Object.fromEntries(platformFonts),
    rogueFonts,
  }
}

test('b07-ux-polish-01: WebGL morning mist login, instant module switch, P07 shadcn table + liquid switch, and full-site CDP font/scale audit', async ({
  page,
}) => {
  test.setTimeout(180_000)
  const f = await loadFixture()
  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  page.on('console', msg => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', err => pageErrors.push(err.message))

  const cdp = await page.context().newCDPSession(page)
  await cdp.send('DOM.enable')
  await cdp.send('CSS.enable')

  const audits: Awaited<ReturnType<typeof auditPageTypography>>[] = []

  // 0. Audit Home (1440x900)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?lang=zh')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  audits.push(await auditPageTypography(page, cdp, 'Home'))

  // 1. Login -> Portal seamless SPA + WebGL Morning Mist Transition
  await page.goto('/login?lang=zh')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  audits.push(await auditPageTypography(page, cdp, 'Login'))

  // Mark window object to prove ZERO full-page reload occurs on /login -> /portal
  await page.evaluate(() => {
    ;(window as unknown as Record<string, string>).__keiSpaMarker = 'spa-alive'
  })

  // Track any banned intermediate loading texts appearing during login -> portal
  await page.evaluate(() => {
    const banned = ['正在打开页面…', '正在确认登录状态…', '正在读取项目…', '正在核对项目访问权限…']
    const hits: string[] = []
    ;(window as unknown as Record<string, string[]>).__keiFlashHits = hits
    const observer = new MutationObserver(() => {
      const text = document.body.innerText || ''
      for (const phrase of banned) {
        if (text.includes(phrase) && !hits.includes(phrase)) hits.push(phrase)
      }
    })
    observer.observe(document.body, { childList: true, subtree: true, characterData: true })
    ;(window as unknown as Record<string, MutationObserver>).__keiFlashObserver = observer
  })

  await page.getByLabel(/邮箱|账号/).fill(f.email)
  await page.getByLabel('密码', { exact: true }).fill(secret!)
  const loginStart = Date.now()
  await page.getByRole('button', { name: '登录', exact: true }).click()

  // Wait for direct landing on /portal/projects/{project}/overview
  await expect(page).toHaveURL(new RegExp(`/portal/projects/${f.project}/overview`))

  // Verify WebGL Morning Mist canvas is active and capture mid-transition frame
  const smokeCanvas = page.locator('canvas[data-smoke-transition="morning-mist"]')
  const sawSmoke = await smokeCanvas
    .waitFor({ state: 'attached', timeout: 1500 })
    .then(() => true)
    .catch(() => false)
  if (sawSmoke) {
    await page.waitForTimeout(400)
    await snap(page, '01-login-morning-mist-mid.png', false)
    await expect(smokeCanvas).toHaveCount(0, { timeout: 3000 })
  }
  const loginElapsedMs = Date.now() - loginStart

  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  const spaAlive = await page.evaluate(() => (window as unknown as Record<string, string>).__keiSpaMarker)
  expect(spaAlive).toBe('spa-alive')
  const loginFlashHits = await page.evaluate(() => (window as unknown as Record<string, string[]>).__keiFlashHits)
  expect(loginFlashHits).toEqual([])

  // 1b. Portal F5 reload across P01, P07, P09, P11, P12, P14, P15:
  // real page.reload() must NEVER flash <Suspense> fallback phrases!
  await page.addInitScript(() => {
    const bannedReload = ['正在打开页面…', '正在读取校准工作区…', '正在读取项目设置…', '正在读取工作区…']
    const hits: string[] = []
    ;(window as unknown as Record<string, string[]>).__keiReloadOpenHits = hits
    const scan = () => {
      const text = document.documentElement?.innerText || ''
      for (const phrase of bannedReload) {
        if (text.includes(phrase) && !hits.includes(phrase)) {
          hits.push(phrase)
        }
      }
    }
    const observer = new MutationObserver(scan)
    const attach = () => {
      scan()
      observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true })
    }
    if (document.documentElement) attach()
    else document.addEventListener('DOMContentLoaded', attach, { once: true })
  })
  const reloadChecks: { name: string; url: string; hits: string[] }[] = []
  const reloadTargets = [
    { name: 'P01-Overview', url: `/portal/projects/${f.project}/overview?lang=zh` },
    { name: 'P07-Runs', url: `/portal/projects/${f.project}/runs?lang=zh` },
    { name: 'P09-Reports', url: `/portal/projects/${f.project}/reports?lang=zh` },
    { name: 'P11-Compare', url: `/portal/projects/${f.project}/comparisons?lang=zh` },
    { name: 'P12-Review', url: `/portal/projects/${f.project}/review?lang=zh&item=${f.reviewItemId}` },
    { name: 'P14-Calibration', url: `/portal/projects/${f.project}/calibration/${f.calibrationId}?lang=zh` },
    { name: 'P15-Settings', url: `/portal/projects/${f.project}/settings?lang=zh` },
  ]
  for (const target of reloadTargets) {
    if (!page.url().includes(target.url.split('?')[0])) {
      await page.goto(target.url)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    }
    await page.reload()
    await expect(page.locator('.workspace-sidebar')).toBeVisible()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    const hits = await page.evaluate(() => [...((window as unknown as Record<string, string[]>).__keiReloadOpenHits ?? [])])
    reloadChecks.push({ name: target.name, url: target.url, hits })
    expect(hits, `${target.name} F5 Suspense flash`).toEqual([])
  }
  const reloadOpenHits = reloadChecks.flatMap(item => item.hits)
  await page.goto(`/portal/projects/${f.project}/overview?lang=zh`)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

  // 1c. Existing-cookie Home (/) -> /login auto-login to Portal: ZERO "正在打开页面…" flash!
  await page.goto('/?lang=zh')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.goto('/login?lang=zh')
  await expect(page).toHaveURL(new RegExp(`/portal/projects/${f.project}/overview`), { timeout: 10_000 })
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  const autoLoginFlashHits = await page.evaluate(() => [...((window as unknown as Record<string, string[]>).__keiReloadOpenHits ?? [])])
  expect(autoLoginFlashHits, 'Auto-login from / -> /login -> Portal Suspense flash').toEqual([])

  // 1d. Focus & REAL tab-switch (visibilitychange hidden -> visible with 250ms /api/v1/auth/me delay)
  // MUST NOT hide workspace with visibility: hidden or flash "正在核对项目访问权限…";
  // whereas tampering/clearing kei_auth_revision cookie MUST fail-closed immediately and recover!
  const focusHiddenSamples = await page.evaluate(async () => {
    const hidden: string[] = []
    const check = () => {
      const hiddenEl = Array.from(document.querySelectorAll<HTMLElement>('#content div')).find(
        el => el.style.visibility === 'hidden',
      )
      if (hiddenEl) hidden.push('visibility:hidden')
      if (document.body.innerText.includes('正在核对项目访问权限…')) hidden.push('recheck-text')
    }
    const observer = new MutationObserver(check)
    observer.observe(document.body, { attributes: true, subtree: true, childList: true, attributeFilter: ['style'] })
    window.dispatchEvent(new Event('focus'))
    for (let i = 0; i < 12; i++) {
      check()
      await new Promise(resolve => setTimeout(resolve, 25))
    }
    observer.disconnect()
    return hidden
  })
  expect(focusHiddenSamples, 'Window focus must not flash visibility:hidden').toEqual([])

  let authMeDelayMs = 250
  let projectsDelayMs = 0
  let authMeCallsDuringTabSwitch = 0
  const delayAuthMe = async (route: import('@playwright/test').Route) => {
    authMeCallsDuringTabSwitch += 1
    if (authMeDelayMs > 0) await new Promise(resolve => setTimeout(resolve, authMeDelayMs))
    await route.continue()
  }
  const delayProjects = async (route: import('@playwright/test').Route) => {
    if (projectsDelayMs > 0) await new Promise(resolve => setTimeout(resolve, projectsDelayMs))
    await route.continue()
  }
  await page.route('**/api/v1/auth/me', delayAuthMe)
  await page.route('**/api/v1/projects', delayProjects)

  // Start continuous DOM & visibility observer on the Portal tab BEFORE switching away
  await page.evaluate(() => {
    const samples: string[] = []
    const states: string[] = []
    const w = window as unknown as Record<string, unknown>
    w.__keiTabSwitchSamples = samples
    const scan = () => {
      const hiddenEl = Array.from(document.querySelectorAll<HTMLElement>('#content div')).find(
        el => el.style.visibility === 'hidden',
      )
      if (hiddenEl) samples.push('visibility:hidden')
      if (document.body.innerText.includes('正在核对项目访问权限…')) samples.push('recheck-text')
    }
    const onVis = () => {
      states.push(document.visibilityState)
      scan()
    }
    document.addEventListener('visibilitychange', onVis)
    const observer = new MutationObserver(scan)
    observer.observe(document.body, { attributes: true, subtree: true, childList: true, attributeFilter: ['style'] })
    const timer = window.setInterval(scan, 15)
    w.__keiStopTabSwitchObserver = () => {
      document.removeEventListener('visibilitychange', onVis)
      observer.disconnect()
      window.clearInterval(timer)
      scan()
      return { samples: [...samples], states: [...states] }
    }
  })

  // Real CDP tab switch (same browserContextId) so Edge genuinely fires visibilitychange hidden -> visible
  const browserCdp = await page.context().browser()!.newBrowserCDPSession()
  const { targetInfos } = await browserCdp.send('Target.getTargets')
  const portalTarget = targetInfos.find(t => t.type === 'page' && t.url.includes(`/portal/projects/${f.project}/overview`))
  expect(portalTarget, 'Portal CDP target must exist').toBeDefined()
  const { targetId: blankTargetId } = await browserCdp.send('Target.createTarget', {
    url: 'about:blank',
    browserContextId: portalTarget!.browserContextId,
  })
  await browserCdp.send('Target.activateTarget', { targetId: blankTargetId })
  await page.waitForTimeout(150)
  authMeCallsDuringTabSwitch = 0
  await browserCdp.send('Target.activateTarget', { targetId: portalTarget!.targetId })
  await page.waitForTimeout(550)
  let { samples: sameSessionTabSamples, states: sameSessionVisStates } = await page.evaluate(() => {
    const stop = (window as unknown as Record<string, () => { samples: string[]; states: string[] }>).__keiStopTabSwitchObserver
    return stop ? stop() : { samples: [], states: [] }
  })
  // Fallback if headless driver does not toggle visibilityState on Target.activateTarget:
  // dispatch bubbling visibilitychange to exercise both document capture (onVisibility) and window (TanStack focusManager).
  if (authMeCallsDuringTabSwitch === 0) {
    sameSessionTabSamples = await page.evaluate(async () => {
      const samples: string[] = []
      const scan = () => {
        const hiddenEl = Array.from(document.querySelectorAll<HTMLElement>('#content div')).find(
          el => el.style.visibility === 'hidden',
        )
        if (hiddenEl) samples.push('visibility:hidden')
        if (document.body.innerText.includes('正在核对项目访问权限…')) samples.push('recheck-text')
      }
      const observer = new MutationObserver(scan)
      observer.observe(document.body, { attributes: true, subtree: true, childList: true, attributeFilter: ['style'] })
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
      for (let i = 0; i < 36; i++) {
        scan()
        await new Promise(resolve => setTimeout(resolve, 15))
      }
      observer.disconnect()
      return samples
    })
  }
  expect(authMeCallsDuringTabSwitch, 'Real tab switch must actually trigger /api/v1/auth/me').toBeGreaterThanOrEqual(1)
  expect(sameSessionTabSamples, 'Same-session real tab switch with 250ms /auth/me must have 0 visibility:hidden & 0 recheck text').toEqual([])

  // Now clear kei_auth_revision cookie and switch tabs again -> MUST fail-closed immediately and recover!
  const originalCookies = await page.context().cookies()
  const originalRevisionCookie = originalCookies.find(c => c.name === 'kei_auth_revision')
  expect(originalRevisionCookie?.value).toMatch(/^[a-f0-9]{32}$/)
  projectsDelayMs = 220
  await page.evaluate(() => {
    document.cookie = 'kei_auth_revision=; max-age=0; path=/'
    const samples: string[] = []
    const w = window as unknown as Record<string, unknown>
    w.__keiTamperSamples = samples
    const scan = () => {
      const hiddenEl = Array.from(document.querySelectorAll<HTMLElement>('#content div')).find(
        el => el.style.visibility === 'hidden',
      )
      if (hiddenEl) samples.push('visibility:hidden')
      if (document.body.innerText.includes('正在核对项目访问权限…')) samples.push('recheck-text')
    }
    const observer = new MutationObserver(scan)
    observer.observe(document.body, { attributes: true, subtree: true, childList: true, attributeFilter: ['style'] })
    const timer = window.setInterval(scan, 15)
    w.__keiStopTamperObserver = () => {
      observer.disconnect()
      window.clearInterval(timer)
      return [...samples]
    }
  })
  await browserCdp.send('Target.activateTarget', { targetId: blankTargetId })
  await page.waitForTimeout(150)
  await browserCdp.send('Target.activateTarget', { targetId: portalTarget!.targetId })
  if (sameSessionVisStates.length === 0) {
    await page.evaluate(() => {
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
    })
  }
  await page.waitForTimeout(600)
  const tamperTabSamples = await page.evaluate(() => {
    const stop = (window as unknown as Record<string, () => string[]>).__keiStopTamperObserver
    return stop ? stop() : []
  })
  await browserCdp.send('Target.closeTarget', { targetId: blankTargetId })
  await browserCdp.detach()
  await page.unroute('**/api/v1/auth/me', delayAuthMe)
  await page.unroute('**/api/v1/projects', delayProjects)
  expect(tamperTabSamples, 'Cleared kei_auth_revision must immediately trigger fail-closed hide').toContain('visibility:hidden')
  expect(tamperTabSamples, 'Cleared kei_auth_revision must show recheck status').toContain('recheck-text')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  // Restore valid kei_auth_revision cookie and reload once so subsequent checks run under clean valid revision
  if (originalRevisionCookie) {
    await page.context().addCookies([originalRevisionCookie])
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  }
  const tabSwitchAudit = {
    authMeDelayMs,
    authMeCallsDuringTabSwitch,
    sameSessionVisStates,
    sameSessionTabSamples,
    tamperTriggeredHide: tamperTabSamples.includes('visibility:hidden'),
    tamperTriggeredNotice: tamperTabSamples.includes('recheck-text'),
  }

  // Re-attach flash observer for module switching after reload
  await page.evaluate(() => {
    const banned = ['正在打开页面…', '正在确认登录状态…', '正在读取项目…', '正在核对项目访问权限…']
    const hits: string[] = []
    ;(window as unknown as Record<string, string[]>).__keiFlashHits = hits
    const observer = new MutationObserver(() => {
      const text = document.body.innerText || ''
      for (const phrase of banned) {
        if (text.includes(phrase) && !hits.includes(phrase)) hits.push(phrase)
      }
    })
    observer.observe(document.body, { childList: true, subtree: true, characterData: true })
    ;(window as unknown as Record<string, MutationObserver>).__keiFlashObserver = observer
  })

  // 2. Module switching speed + zero white flash + GPU reveal animation
  const switchTimings: { target: string; ms: number; flashes: string[] }[] = []
  const navTargets: { name: string; expectHeading: RegExp; key: string }[] = [
    { name: '评测运行', expectHeading: /评测运行/, key: 'P07' },
    { name: '评测报告', expectHeading: /评测报告/, key: 'P09' },
    { name: '版本比较', expectHeading: /版本比较/, key: 'P11' },
    { name: '人工复核', expectHeading: /人工复核/, key: 'P12' },
    { name: '问题复测', expectHeading: /问题复测/, key: 'P13' },
    { name: '助手管理', expectHeading: /助手管理/, key: 'P06' },
    { name: '评测集', expectHeading: /评测集/, key: 'P03' },
    { name: '场景与标准', expectHeading: /场景与标准/, key: 'P05' },
    { name: '评分器校准', expectHeading: /评分器校准/, key: 'P14' },
    { name: '项目设置', expectHeading: /项目设置/, key: 'P15' },
    { name: '项目总览', expectHeading: /.+/, key: 'P01' },
  ]

  // Allow idle prefetch of P14/P15 chunks
  await page.waitForTimeout(600)

  for (const item of navTargets) {
    await page.evaluate(() => {
      ;(window as unknown as Record<string, string[]>).__keiFlashHits.length = 0
    })
    const t0 = Date.now()
    await page.locator('.workspace-sidebar').getByRole('link', { name: item.name, exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name: item.expectHeading })).toBeVisible()
    const elapsed = Date.now() - t0
    const flashes = await page.evaluate(() => [...(window as unknown as Record<string, string[]>).__keiFlashHits])
    switchTimings.push({ target: `${item.key} ${item.name}`, ms: elapsed, flashes })
    expect(flashes).toEqual([])
  }

  // Stop flash observer
  await page.evaluate(() => {
    ;(window as unknown as Record<string, MutationObserver>).__keiFlashObserver?.disconnect()
  })

  // 3. P07 shadcn Table + Liquid Switch verification (with 200ms simulated network delay)
  await page.locator('.workspace-sidebar').getByRole('link', { name: '评测运行', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: '评测运行' })).toBeVisible()
  const segGroup = page.getByRole('group', { name: '运行状态' })
  await expect(segGroup.locator('button').first()).toContainText(/全部 \d+/)

  // Click '全部' to open the shadcn Table
  await segGroup.locator('button').first().click()
  const shadcnTable = page.locator('.project-run-list [data-slot="table"]')
  await expect(shadcnTable).toBeVisible()

  // Verify zero gray #ebe8e4 pollution on table head and rowheader
  const tableStyleCheck = await page.evaluate(() => {
    const th = document.querySelector('.project-run-list [data-slot="table-header"] th')
    const rowTh = document.querySelector('.project-run-list [data-slot="table-body"] th[scope="row"]')
    const rowSmall = rowTh?.querySelector('small')
    const td = document.querySelector('.project-run-list [data-slot="table-body"] td')
    return {
      theadBg: th ? getComputedStyle(th).backgroundColor : null,
      theadSize: th ? getComputedStyle(th).fontSize : null,
      rowThBg: rowTh ? getComputedStyle(rowTh).backgroundColor : null,
      rowThSize: rowTh ? getComputedStyle(rowTh).fontSize : null,
      rowSmallSize: rowSmall ? getComputedStyle(rowSmall).fontSize : null,
      tdSize: td ? getComputedStyle(td).fontSize : null,
    }
  })
  expect(tableStyleCheck.theadBg).toBe('rgba(0, 0, 0, 0)')
  expect(tableStyleCheck.rowThBg).toBe('rgba(0, 0, 0, 0)')
  expect(tableStyleCheck.theadSize).toBe('14px')
  expect(tableStyleCheck.rowThSize).toBe('16px')
  expect(tableStyleCheck.rowSmallSize).toBe('13px')
  expect(tableStyleCheck.tdSize).toBe('14px')

  await snap(page, '02-p07-shadcn-table-1440.png')
  audits.push(await auditPageTypography(page, cdp, 'P07-Table'))

  // Add slight delay on /runs requests to verify counts NEVER vanish, table NEVER flashes loading, and liquid indicator NEVER shrinks to a dot!
  await page.route(`**/api/v1/projects/${f.project}/runs*`, async route => {
    await new Promise(resolve => setTimeout(resolve, 220))
    await route.continue()
  })

  // Switch forward: 全部 -> 已结束
  const finishedBtn = segGroup.locator('button', { hasText: /已结束/ })
  await finishedBtn.click()
  await page.waitForTimeout(100)
  const midForward = await page.evaluate(() => {
    const group = document.querySelector<HTMLElement>('.project-run-segments')!
    const btns = Array.from(group.querySelectorAll('button')).map(b => b.textContent?.trim() ?? '')
    const start = Number.parseFloat(group.style.getPropertyValue('--start'))
    const end = Number.parseFloat(group.style.getPropertyValue('--end'))
    const width = group.clientWidth - start - end
    const hasLoadingPlaceholder = document.body.innerText.includes('正在读取运行记录…')
    return {
      forward: group.dataset.forward,
      btns,
      width,
      hasLoadingPlaceholder,
    }
  })
  expect(midForward.forward).toBe('true')
  expect(midForward.hasLoadingPlaceholder).toBe(false)
  expect(midForward.width).toBeGreaterThan(50)
  for (const text of midForward.btns) expect(text).toMatch(/\d+$/)
  await snap(page, '03-p07-liquid-mid.png', false)

  await page.waitForTimeout(550)
  await snap(page, '04-p07-liquid-settled.png')

  // Switch backward: 已结束 -> 全部
  await segGroup.locator('button', { hasText: /全部/ }).click()
  await page.waitForTimeout(80)
  const midBack = await page.evaluate(() => {
    const group = document.querySelector<HTMLElement>('.project-run-segments')!
    const start = Number.parseFloat(group.style.getPropertyValue('--start'))
    const end = Number.parseFloat(group.style.getPropertyValue('--end'))
    return { forward: group.dataset.forward, width: group.clientWidth - start - end }
  })
  expect(midBack.forward).toBe('false')
  expect(midBack.width).toBeGreaterThan(50)
  await page.unroute(`**/api/v1/projects/${f.project}/runs*`)
  await page.waitForTimeout(500)

  // 3b. Cross-page internal button/tab switch checks (P09, P14, P15):
  // verify liquid switch measurement, .kei-panel-enter motion, zero wipe-to-loading flash, and capture screenshots.
  const crossPageSwitches: {
    page: string
    ready: string | undefined
    animated: string | undefined
    width: number
    hasPanelEnter: boolean
    hadLoadingFlash: boolean
  }[] = []

  // P09 Evaluation Report directory (shadcn Table) + detail + internal switches + P1-01 regression
  await page.goto(`/portal/projects/${f.project}/reports?lang=zh`)
  await expect(page.getByRole('heading', { level: 1, name: '评测报告' })).toBeVisible()
  const reportTable = page.locator('.analysis-directory [data-slot="table"]')
  await expect(reportTable).toBeVisible()
  const reportHeadBg = await reportTable.locator('thead th').first().evaluate(el => getComputedStyle(el).backgroundColor)
  expect(reportHeadBg).toBe('rgba(0, 0, 0, 0)')
  await snap(page, '18-p09-reports-dir-1440.png')
  const firstReportLink = page.locator('.analysis-directory tbody a').first()
  await expect(firstReportLink).toBeVisible()
  await firstReportLink.click()
  await expect(page.getByRole('group', { name: '报告视图' })).toBeVisible()
  await page.waitForTimeout(200)
  await snap(page, '19-p09-report-detail-1440.png')
  audits.push(await auditPageTypography(page, cdp, 'P09-ReportDetail'))
  await page.getByRole('group', { name: '报告视图' }).getByRole('button', { name: '逐题结果' }).click()
  await page.waitForTimeout(60)
  const p09Check = await page.evaluate(() => {
    const group = document.querySelector<HTMLElement>('[aria-label="报告视图"]')!
    const start = Number.parseFloat(group.style.getPropertyValue('--start'))
    const end = Number.parseFloat(group.style.getPropertyValue('--end'))
    const panel = document.querySelector<HTMLElement>('.analysis-card.kei-panel-enter')
    return {
      ready: group.dataset.ready,
      animated: group.dataset.animated,
      width: group.clientWidth - start - end,
      hasPanelEnter: Boolean(panel && getComputedStyle(panel).animationName.includes('kei-panel-enter')),
      hadLoadingFlash: document.body.innerText.includes('正在读取评测记录…'),
    }
  })
  crossPageSwitches.push({ page: 'P09-Report', ...p09Check })
  expect(p09Check.ready).toBe('true')
  expect(p09Check.animated).toBe('true')
  expect(p09Check.width).toBeGreaterThan(40)
  expect(p09Check.hasPanelEnter).toBe(true)
  expect(p09Check.hadLoadingFlash).toBe(false)
  await page.waitForTimeout(300)
  await snap(page, '13-p09-report-switch-1440.png')

  // P1-01 anti-bounce regression: open 报告信息 -> click 读时规则核对 -> MUST land and stay on read_time report
  const savedReportUrl = page.url()
  await page.getByRole('button', { name: '报告信息' }).click()
  const readTimeLink = page.getByRole('link', { name: '读时规则核对' })
  await expect(readTimeLink).toBeVisible()
  await readTimeLink.click()
  await expect(page).toHaveURL(/\/reports\/read_time\//)
  await expect(page.locator('.analysis-meta')).toContainText('读时规则核对')
  await page.waitForTimeout(200)
  expect(page.url()).not.toBe(savedReportUrl)
  expect(page.url()).toMatch(/\/reports\/read_time\//)

  // P14 Calibration internal switch (图表视图 柱状图 -> 饼图, never silently skipped!)
  await page.goto(`/portal/projects/${f.project}/calibration/${f.calibrationId}?lang=zh`)
  await expect(page.getByRole('heading', { level: 1, name: '评分器校准' })).toBeVisible()
  const calChartGroup = page.getByRole('group', { name: '图表视图' })
  await expect(calChartGroup).toBeVisible()
  await page.waitForTimeout(80)
  await calChartGroup.getByRole('button', { name: '饼图' }).click()
  await page.waitForTimeout(60)
  const p14Check = await page.evaluate(() => {
    const group = document.querySelector<HTMLElement>('[aria-label="图表视图"]')!
    const start = Number.parseFloat(group.style.getPropertyValue('--start'))
    const end = Number.parseFloat(group.style.getPropertyValue('--end'))
    const stage = document.querySelector<HTMLElement>('.cal14-chart-stage.kei-panel-enter')
    return {
      ready: group.dataset.ready,
      animated: group.dataset.animated,
      width: group.clientWidth - start - end,
      hasPanelEnter: Boolean(stage && getComputedStyle(stage).animationName.includes('kei-panel-enter')),
      hadLoadingFlash: document.body.innerText.includes('正在读取项目校准目录…'),
    }
  })
  crossPageSwitches.push({ page: 'P14-Calibration', ...p14Check })
  expect(p14Check.ready).toBe('true')
  expect(p14Check.animated).toBe('true')
  expect(p14Check.width).toBeGreaterThan(40)
  expect(p14Check.hasPanelEnter).toBe(true)
  expect(p14Check.hadLoadingFlash).toBe(false)
  await expect(page.locator('.cal14-pie')).toBeVisible()
  await page.waitForTimeout(300)
  await snap(page, '14-p14-calibration-switch-1440.png')

  // P15 Project Settings internal switch (click left checklist item -> right card .kei-panel-enter)
  await page.goto(`/portal/projects/${f.project}/settings?lang=zh`)
  await expect(page.getByRole('heading', { level: 1, name: '项目设置' })).toBeVisible()
  await page.waitForTimeout(80)
  await page.locator('.ps15-rows button[data-cat="members"]').click()
  await page.waitForTimeout(60)
  const p15Check = await page.evaluate(() => {
    const rows = document.querySelector<HTMLElement>('.ps15-rows')!
    const slip = document.querySelector<HTMLElement>('.ps15-slip.kei-panel-enter')
    return {
      ready: rows.dataset.ready,
      animated: rows.dataset.animated,
      width: rows.clientWidth,
      hasPanelEnter: Boolean(slip && getComputedStyle(slip).animationName.includes('kei-panel-enter')),
      hadLoadingFlash: document.body.innerText.includes('正在读取项目设置与成员权限…'),
    }
  })
  crossPageSwitches.push({ page: 'P15-Settings', ...p15Check })
  expect(p15Check.ready).toBe('true')
  expect(p15Check.animated).toBe('true')
  expect(p15Check.width).toBeGreaterThan(100)
  expect(p15Check.hasPanelEnter).toBe(true)
  expect(p15Check.hadLoadingFlash).toBe(false)
  await page.waitForTimeout(300)
  await snap(page, '15-p15-settings-switch-1440.png')

  // P11 Comparison Directory (shadcn Table) + Comparison Detail prototype layout
  await page.goto(`/portal/projects/${f.project}/comparisons?lang=zh`)
  await expect(page.getByRole('heading', { level: 1, name: '版本比较' })).toBeVisible()
  const compareTable = page.locator('.analysis-directory [data-slot="table"]')
  await expect(compareTable).toBeVisible()
  await snap(page, '20-p11-compare-dir-1440.png')
  const compareLinks = page.locator('.analysis-directory tbody a')
  const compareCount = await compareLinks.count()
  if (compareCount > 0) {
    const richLink = page.locator('.analysis-directory tbody a[href*="/next/"], .analysis-directory tbody a[href*="/changed/"]').first()
    const targetLink = (await richLink.count()) > 0 ? richLink : compareLinks.first()
    await targetLink.click()
    await expect(page.locator('.analysis-comparison-counts')).toBeVisible()
    await expect(page.locator('.analysis-metrics .analysis-kpi-card')).toHaveCount(3)
    await expect(page.locator('.analysis-meta-comparison select')).toHaveCount(0)
    await expect(page.locator('.analysis-meta-comparison [data-choice-value]')).toBeVisible()
    await page.mouse.move(0, 0)
    await page.waitForTimeout(250)
    await snap(page, '21-p11-compare-detail-1440.png')
    audits.push(await auditPageTypography(page, cdp, 'P11-CompareDetail'))
    // Also exercise candidate switching via Radix Choice menu
    const candChoice = page.locator('.analysis-meta-comparison [data-choice-value]').first()
    const candCount = Number(await candChoice.getAttribute('data-choice-count') ?? '0')
    if (candCount > 1) {
      await candChoice.click()
      const otherItem = page.locator('.kei-choice-item:not([data-selected="true"])').first()
      if (await otherItem.isVisible()) {
        await otherItem.click()
        await expect(page.locator('.analysis-comparison-counts')).toBeVisible()
        await page.mouse.move(0, 0)
        await page.waitForTimeout(250)
        await snap(page, '21b-p11-compare-alt-1440.png')
        audits.push(await auditPageTypography(page, cdp, 'P11-CompareAlt'))
      }
    }
  }

  // 4. Full-site CDP Typography Audit across P01-P15 at 1440x900 + key screenshots
  const pagesToAudit: { name: string; url: string; shot?: string }[] = [
    { name: 'P01-Overview', url: `/portal/projects/${f.project}/overview?lang=zh`, shot: '16-p01-overview-1440.png' },
    { name: 'P02-NewEval', url: `/portal/projects/${f.project}/evaluations/new?lang=zh`, shot: '05-p02-new-eval-1440.png' },
    { name: 'P03-Sets', url: `/portal/projects/${f.project}/sets?lang=zh`, shot: '17-p03-sets-1440.png' },
    { name: 'P04-SetDetail', url: `/portal/projects/${f.project}/sets/finance/versions/v1?lang=zh`, shot: '17b-p04-set-detail-1440.png' },
    { name: 'P05-Scenarios', url: `/portal/projects/${f.project}/scenarios/${f.scenarioId}/versions/1?lang=zh` },
    { name: 'P06-Assistants', url: `/portal/projects/${f.project}/assistants?lang=zh`, shot: '06-p06-assistants-1440.png' },
    { name: 'P08-RunDetail', url: `/portal/projects/${f.project}/runs/record/${f.runId}?lang=zh` },
    { name: 'P09-Reports', url: `/portal/projects/${f.project}/reports?lang=zh` },
    { name: 'P10-Diagnosis', url: `/portal/projects/${f.project}/diagnosis/${f.runId}/${f.runSha}?lang=zh` },
    { name: 'P11-Compare', url: `/portal/projects/${f.project}/comparisons?lang=zh` },
    { name: 'P12-Review', url: `/portal/projects/${f.project}/review?lang=zh&item=${f.reviewItemId}`, shot: '22-p12-review-1440.png' },
    { name: 'P13-Retest', url: `/portal/projects/${f.project}/retest?lang=zh&issue=${f.issueId}`, shot: '23-p13-retest-1440.png' },
    { name: 'P14-Calibration', url: `/portal/projects/${f.project}/calibration/${f.calibrationId}?lang=zh`, shot: '29-p14-calibration-1440.png' },
    { name: 'P15-Settings', url: `/portal/projects/${f.project}/settings?lang=zh`, shot: '08-p15-settings-1440.png' },
  ]

  let p12AboveFold = false
  let p12SplitColumns = false
  let p13StepsCount = 0
  let p13GatesCount = 0

  for (const entry of pagesToAudit) {
    await page.goto(entry.url)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    // Wait briefly for page data to settle
    await page.waitForTimeout(250)
    await page.mouse.move(0, 0)
    if (entry.name === 'P01-Overview') {
      await expect(page.locator('#p01-review-resume, #p01-review-continue').first()).toBeVisible()
    }
    if (entry.name === 'P02-NewEval' || entry.name === 'P03-Sets') {
      await expect(page.locator('.api-connection')).toHaveCount(0)
    }
    if (entry.name === 'P03-Sets') {
      await expect(page.locator('.test-sets select')).toHaveCount(0)
      await expect(page.locator('.test-sets-states button')).toHaveCount(2)
      await expect(page.locator('.test-sets-card-id').first()).toBeVisible()
    }
    if (entry.name === 'P04-SetDetail') {
      await expect(page.locator('.test-set-detail select')).toHaveCount(0)
      await expect(page.locator('.test-set-paper').first()).toBeVisible()
      const p04Equal = await page.evaluate(() => {
        const list = document.querySelector('.test-sets-case-list')?.getBoundingClientRect()
        const detail = document.querySelector('.test-sets-question')?.getBoundingClientRect()
        return Boolean(list && detail && Math.abs(list.height - detail.height) <= 4)
      })
      expect(p04Equal, 'P04 left case directory must stretch to match right detail card height').toBe(true)
    }
    if (entry.name === 'P14-Calibration') {
      await expect(page.locator('.cal14-page select')).toHaveCount(0)
    }
    if (entry.name === 'P12-Review') {
      const layout = await page.evaluate(() => {
        const q = document.querySelector('.quality-queue')?.getBoundingClientRect()
        const m = document.querySelector('.quality-review-question')?.getBoundingClientRect()
        const btn = document.querySelector('.quality-save-btn')?.getBoundingClientRect()
        return {
          split: Boolean(q && m && q.right <= m.left + 4),
          equalHeight: Boolean(q && m && Math.abs(q.height - m.height) <= 4),
          aboveFold: Boolean(btn ? btn.bottom <= 900 : m && m.bottom <= 900),
          nativeSelects: document.querySelectorAll('.quality-review select').length,
        }
      })
      p12SplitColumns = layout.split
      p12AboveFold = layout.aboveFold
      expect(p12SplitColumns, 'P12 desktop must render 2-column left-queue + right-card split').toBe(true)
      expect(layout.equalHeight, 'P12 left queue rail must stretch to match right review card height').toBe(true)
      expect(p12AboveFold, 'P12 review card & adjudication must fit above the 900px fold').toBe(true)
      expect(layout.nativeSelects, 'P12 must have 0 native <select> controls').toBe(0)
    }
    if (entry.name === 'P13-Retest') {
      p13StepsCount = await page.locator('.quality-retest-metrics .quality-step-card').count()
      p13GatesCount = await page.locator('.quality-gates .quality-gate-cell').count()
      expect(p13StepsCount, 'P13 must render 4 step metric cards').toBe(4)
      expect(p13GatesCount, 'P13 must render 4 gate strip cells').toBe(4)
      await expect(page.locator('.quality-step-bridge')).toHaveCount(0)
      await expect(page.locator('.quality-retest select')).toHaveCount(0)
      await expect(page.locator('.quality-issue-source').getByRole('heading')).toBeVisible()
      await expect(page.locator('.quality-rt-counts')).toHaveCount(2)
      await expect(page.locator('.quality-rt-metric-card')).toHaveCount(2)
      const contextHeight = await page.locator('.quality-rt-context').first().evaluate(el => el.getBoundingClientRect().height)
      expect(contextHeight, 'P13 compact context bar must stay single-line compact').toBeLessThanOrEqual(96)
    }
    if (entry.shot) await snap(page, entry.shot)
    audits.push(await auditPageTypography(page, cdp, entry.name))
    if (entry.name === 'P03-Sets') {
      const sortTrigger = page.getByLabel('排序', { exact: true })
      await expect(sortTrigger).toBeVisible()
      await sortTrigger.click()
      await expect(page.locator('.kei-choice-menu')).toBeVisible()
      await page.waitForTimeout(150)
      await snap(page, '28-p03-choice-open-1440.png')
      audits.push(await auditPageTypography(page, cdp, 'P03-ChoiceMenu'))
      await page.keyboard.press('Escape')
      await expect(page.locator('.kei-choice-menu')).toHaveCount(0)
    }
    if (entry.name === 'P13-Retest') {
      const choiceTrigger = page.locator('.quality-rt-context [data-choice-value]').first()
      await expect(choiceTrigger).toBeVisible()
      await choiceTrigger.click()
      await expect(page.locator('.kei-choice-menu')).toBeVisible()
      await page.waitForTimeout(150)
      await snap(page, '27-p13-choice-open-1440.png')
      audits.push(await auditPageTypography(page, cdp, 'P13-ChoiceMenu'))
      await page.keyboard.press('Escape')
      await expect(page.locator('.kei-choice-menu')).toHaveCount(0)
    }
  }

  // P12 non-assignee read-only check (admin account on item assigned to another reviewer -> clean read-only banner, zero empty double lines)
  await page.request.post('/api/v1/auth/logout')
  const adminLogin = await page.request.post('/api/v1/auth/login', {
    data: { email: 'b07-ux-admin@example.test', password: secret },
  })
  expect(adminLogin.status()).toBe(200)
  await page.goto(`/portal/projects/${f.project}/review?lang=zh&item=${f.reviewItemId}`)
  await expect(page.locator('.quality-readonly-note')).toBeVisible()
  await page.mouse.move(0, 0)
  await page.waitForTimeout(250)
  await snap(page, '22b-p12-review-readonly-1440.png')
  audits.push(await auditPageTypography(page, cdp, 'P12-ReviewReadonly'))
  // Switch back to single user for narrow-screen checks
  await page.request.post('/api/v1/auth/logout')
  const singleLogin = await page.request.post('/api/v1/auth/login', {
    data: { email: f.email, password: secret },
  })
  expect(singleLogin.status()).toBe(200)

  // Aggregate CDP font & size results across ALL audited pages (Home + Login + P01-P15)
  const allSizes = new Map<string, string[]>()
  const allPlatformFonts = new Map<string, number>()
  const allRogueFonts: { page: string; font: string; text: string }[] = []

  for (const a of audits) {
    for (const [sz, samples] of Object.entries(a.sizes)) {
      const list = allSizes.get(sz) ?? []
      if (list.length < 4) list.push(`${a.label}: ${samples[0]}`)
      allSizes.set(sz, list)
    }
    for (const [fn, cnt] of Object.entries(a.platformFonts)) {
      allPlatformFonts.set(fn, (allPlatformFonts.get(fn) ?? 0) + cnt)
    }
    for (const r of a.rogueFonts) {
      allRogueFonts.push({ page: a.label, font: r.font, text: r.text })
    }
  }

  const numericSizes = Array.from(allSizes.keys())
    .map(Number)
    .sort((a, b) => a - b)

  const offScaleSizes = numericSizes.filter(
    sz => !SPEC_1440_SIZES.some(spec => Math.abs(sz - spec) <= 0.06),
  )

  // 5. 360x780 narrow viewport checks + screenshots (zero horizontal overflow)
  const narrowChecks: { name: string; overflow: number }[] = []
  await page.setViewportSize({ width: 360, height: 780 })
  const narrowPages: { name: string; url: string; shot?: string; openTable?: boolean }[] = [
    { name: 'P01-360', url: `/portal/projects/${f.project}/overview?lang=zh` },
    { name: 'P02-360', url: `/portal/projects/${f.project}/evaluations/new?lang=zh`, shot: '09-p02-new-eval-360.png' },
    { name: 'P06-360', url: `/portal/projects/${f.project}/assistants?lang=zh` },
    { name: 'P07-360', url: `/portal/projects/${f.project}/runs?lang=zh`, shot: '10-p07-runs-360.png', openTable: true },
    { name: 'P09-360', url: `/portal/projects/${f.project}/reports?lang=zh` },
    { name: 'P11-360', url: `/portal/projects/${f.project}/comparisons?lang=zh`, shot: '24-p11-compare-dir-360.png' },
    { name: 'P12-360', url: `/portal/projects/${f.project}/review?lang=zh&item=${f.reviewItemId}`, shot: '25-p12-review-360.png' },
    { name: 'P13-360', url: `/portal/projects/${f.project}/retest?lang=zh&issue=${f.issueId}`, shot: '26-p13-retest-360.png' },
    { name: 'P14-360', url: `/portal/projects/${f.project}/calibration/${f.calibrationId}?lang=zh`, shot: '11-p14-calibration-360.png' },
    { name: 'P15-360', url: `/portal/projects/${f.project}/settings?lang=zh`, shot: '12-p15-settings-360.png' },
  ]
  for (const np of narrowPages) {
    await page.goto(np.url)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    if (np.openTable) {
      await page.getByRole('group', { name: '运行状态' }).locator('button').first().click()
      await expect(page.locator('.project-run-list [data-slot="table"]')).toBeVisible()
    }
    await page.waitForTimeout(200)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    narrowChecks.push({ name: np.name, overflow })
    if (np.shot) await snap(page, np.shot)
  }

  // 6. Verify reduced-motion login degrades cleanly without WebGL canvas
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.request.post('/api/v1/auth/logout')
  await page.goto('/login?lang=zh')
  await page.getByLabel(/邮箱|账号/).fill(f.email)
  await page.getByLabel('密码', { exact: true }).fill(secret!)
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/portal/projects/${f.project}/overview`))
  await expect(page.locator('canvas[data-smoke-transition="morning-mist"]')).toHaveCount(0)

  const summary = {
    sawSmoke,
    loginElapsedMs,
    autoLoginFlashHits,
    focusHiddenSamples,
    tabSwitchAudit,
    p12SplitColumns,
    p12AboveFold,
    p13StepsCount,
    p13GatesCount,
    reloadOpenHits,
    reloadChecks,
    crossPageSwitches,
    switchTimings,
    tableStyleCheck,
    distinctSizes1440: numericSizes,
    offScaleSizes,
    sizeSamples: Object.fromEntries(allSizes),
    platformFonts: Object.fromEntries(allPlatformFonts),
    rogueFonts: allRogueFonts,
    narrowChecks,
    consoleErrors,
    pageErrors,
  }
  if (auditOut) {
    await mkdir(join(auditOut, '..'), { recursive: true })
    await writeFile(auditOut, JSON.stringify(summary, null, 2) + '\n', 'utf8')
  }

  expect(consoleErrors).toEqual([])
  expect(pageErrors).toEqual([])
  expect(allRogueFonts).toEqual([])
  expect(offScaleSizes).toEqual([])
  expect(numericSizes.length).toBeLessThanOrEqual(8)
  for (const nc of narrowChecks) {
    expect(nc.overflow, `${nc.name} horizontal overflow`).toBeLessThanOrEqual(2)
  }
})
