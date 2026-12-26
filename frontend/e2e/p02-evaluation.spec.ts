import { expect, test, type Page } from '@playwright/test'

function observedWrites(page: Page) {
  const requests: string[] = []
  page.on('request', request => {
    const url = new URL(request.url())
    if (url.pathname.startsWith('/api/') && !['GET', 'HEAD'].includes(request.method())) {
      requests.push(request.method() + ' ' + url.pathname)
    }
  })
  return requests
}

test('P02 本地支出答复可重查，旧结果和历史保持原值', async ({ page }, info) => {
  const requests = observedWrites(page)
  await page.goto('/portal/new?mode=local&lang=zh')
  const question = page.getByRole('combobox', { name: '题目', exact: true })
  await question.selectOption('expense')
  await page.getByLabel('已有回答', { exact: true }).fill('30 万元')
  await page.getByRole('button', { name: '检查这一题', exact: true }).click()
  const oldResult = page.url()
  await expect(page.getByRole('heading', { name: '金额和出处均正确' })).toBeFocused()
  await expect(page.getByRole('heading', { name: '本期支出是多少？请注明出处。' })).toBeVisible()
  await page.screenshot({ path: info.outputPath('expense-passed.png') })
  await page.getByRole('button', { name: '查看原文' }).click()
  await expect(page.getByRole('heading', { name: '原文对照' })).toBeFocused()
  await page.getByRole('button', { name: '修改后重查' }).click()
  await expect(page).toHaveURL(/\/portal\/new\?mode=local/)
  await expect(question).toHaveValue('expense')
  await expect(page.getByLabel('已有回答', { exact: true })).toHaveValue('30 万元')
  await page.getByRole('combobox', { name: '引用位置', exact: true }).selectOption('2')
  await page.getByRole('button', { name: '检查这一题', exact: true }).click()
  await expect(page.getByRole('heading', { name: '金额正确，引用页有误' })).toBeVisible()
  expect(page.url()).not.toBe(oldResult)
  await page.goBack()
  await page.goBack()
  await expect(page).toHaveURL(oldResult)
  await expect(page.getByRole('heading', { name: '金额和出处均正确' })).toBeVisible()
  await page.getByRole('banner').getByRole('button', { name: 'Switch to English', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Amount and citation match' })).toBeVisible()
  await expect(page.getByRole('banner').getByRole('button', { name: '切换中文', exact: true })).toBeFocused()
  await page.reload()
  await expect(page.getByRole('heading', { name: /unavailable/i })).toBeVisible()
  await expect(page.getByText('30 万元', { exact: true })).toHaveCount(0)
  expect(requests).toEqual([])
  await info.attach('local-writes', { body: JSON.stringify(requests), contentType: 'application/json' })
})

test('P02 本地导入省略正文仍待核，修改后回原 JSON 入口', async ({ page }, info) => {
  await page.setViewportSize({ width: 360, height: 800 })
  const requests = observedWrites(page)
  await page.goto('/portal/new?mode=import&lang=en')
  const record = '{"case_id":"expense","answer":"300,000 CNY","page":3}'
  await page.getByLabel('Single JSON record (local validation only)').fill(record)
  await page.getByRole('button', { name: 'Import and check locally' }).click()
  await expect(page.getByRole('heading', { name: 'Correct page, excerpt missing' })).toBeVisible()
  await expect(page.getByText('Local import', { exact: false }).first()).toBeVisible()
  await expect(page.getByText('Page location only. No excerpt was captured.')).toBeVisible()
  await page.screenshot({ path: info.outputPath('import-missing-excerpt.png'), fullPage: true })
  await page.getByRole('button', { name: 'Edit and recheck' }).click()
  await expect(page).toHaveURL(/\/portal\/new\?mode=import/)
  await expect(page.getByLabel('Single JSON record (local validation only)')).toHaveValue(record)
  await expect(page.getByRole('button', { name: 'Local only', exact: true })).toHaveAttribute('aria-pressed', 'true')
  expect(requests).toEqual([])
})

test('P02 移动端吸顶进入、停驻、反向退出保持焦点和视口宽度', async ({ page }, info) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/portal/new?mode=local&lang=en')
  const bar = page.getByRole('banner')
  await expect(bar).toHaveAttribute('data-scrolled', 'false')
  const states = []
  for (const top of [0, 120, 350, 120, 0]) {
    await page.evaluate(y => window.scrollTo(0, y), top)
    await expect(bar).toHaveAttribute('data-scrolled', String(top > 0))
    const geometry = await bar.evaluate(el => ({ scroll: scrollY, top: el.getBoundingClientRect().top,
      blur: getComputedStyle(el).backdropFilter, overflow: document.documentElement.scrollWidth > innerWidth }))
    expect(geometry.overflow).toBe(false)
    if (top > 0) {
      expect(geometry.top).toBeGreaterThanOrEqual(0)
      expect(geometry.top).toBeLessThanOrEqual(1)
      expect(geometry.blur).toBe('blur(18px)')
    }
    if (top === 350) await page.screenshot({ path: info.outputPath('mobile-sticky-preview.png') })
    states.push(geometry)
  }
  await bar.getByRole('button', { name: '切换中文', exact: true }).press('Enter')
  await expect(bar.getByRole('button', { name: 'Switch to English', exact: true })).toBeFocused()
  await info.attach('sticky-header', { body: JSON.stringify(states), contentType: 'application/json' })
})

test('P02 水流切换前后缘换向，快速键盘切换保留唯一选中', async ({ page }, info) => {
  await page.goto('/portal/new?mode=local&lang=en')
  const group = page.getByRole('radiogroup', { name: 'Evaluation method' })
  const local = group.getByRole('radio', { name: 'Check answer' })
  await local.focus()
  await page.keyboard.press('ArrowRight')
  await expect(group).toHaveAttribute('data-forward', 'true')
  const forward = await group.evaluate(el => getComputedStyle(el, '::before').transitionDuration)
  expect(forward).toBe('0.46s, 0.42s')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await expect(local).toBeChecked()
  await expect(local).toBeFocused()
  await expect(group.getByRole('radio', { checked: true })).toHaveCount(1)
  await expect(group).toHaveAttribute('data-forward', 'false')
  const backward = await group.evaluate(el => getComputedStyle(el, '::before').transitionDuration)
  expect(backward).toBe('0.42s, 0.46s')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const reduced = await group.evaluate(el => getComputedStyle(el, '::before').transitionDuration)
  expect(reduced).toBe('0s')
  await info.attach('liquid-direction', { body: JSON.stringify({ forward, backward, reduced }), contentType: 'application/json' })
})

test('P02 四宽双语实拍、实际字形及 1440 首帧和首屏主操作', async ({ page }, info) => {
  await page.addInitScript(() => {
    const targetWindow = window as Window & { firstP02?: unknown }
    const observer = new MutationObserver(() => {
      const actions = Array.from(document.querySelectorAll<HTMLButtonElement>('.p2-preview button[type="submit"]'))
      if (actions.length === 0) return
      targetWindow.firstP02 = actions.map(action => ({ attached: action.isConnected,
        action: action.textContent?.trim(), inert: Boolean(action.closest('[inert]')),
        hiddenAncestor: Boolean(action.closest('[aria-hidden="true"]')), bottom: action.getBoundingClientRect().bottom,
      }))
      observer.disconnect()
    })
    observer.observe(document, { subtree: true, childList: true })
  })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('DOM.enable')
  await cdp.send('CSS.enable')
  const evidence = []
  for (const width of [1920, 1440, 1366, 360]) {
    const height = width === 1920 ? 1080 : width === 1366 ? 768 : width === 360 ? 780 : 900
    for (const lang of ['zh', 'en']) {
      await page.setViewportSize({ width, height })
      await page.goto(`/portal/new?mode=local&lang=${lang}`)
      await expect(page.locator('.p2-preview-question h3')).toBeVisible()
      await page.evaluate(async () => { await document.fonts.ready })
      const { root } = await cdp.send('DOM.getDocument')
      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '.p2-preview-question h3' })
      const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId })
      expect(fonts.some(font => font.isCustomFont && font.glyphCount > 0)).toBe(true)
      const layout = await page.evaluate(() => ({ overflow: document.documentElement.scrollWidth > innerWidth,
        preview: document.querySelector('.p2-preview')?.getBoundingClientRect().top,
        setup: document.querySelector('.p2-grid > section')?.getBoundingClientRect().bottom,
      }))
      expect(layout.overflow).toBe(false)
      if (width === 360) expect(layout.preview).toBeGreaterThan(layout.setup!)
      evidence.push({ width, height, lang, fonts, layout })
      await page.screenshot({ path: info.outputPath(`local-${width}-${lang}.png`), fullPage: width === 360 })
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  for (const lang of ['zh', 'en']) {
    for (const mode of ['local', 'import']) {
      await page.goto(`/portal/new?mode=${mode}&lang=${lang}`)
      const submit = page.locator('.p2-preview button[type="submit"]')
      await expect(submit).toBeVisible()
      const first = await page.evaluate(() => (window as Window & { firstP02?: unknown }).firstP02)
      expect(first).toEqual([expect.objectContaining({ attached: true, inert: false, hiddenAncestor: false })])
      for (const filled of [false, true]) {
        if (filled && mode === 'import') {
          await page.getByRole('button', { name: lang === 'en' ? 'Fill example record' : '填入示例记录' }).click()
        } else if (filled) await page.getByLabel(lang === 'en' ? 'Existing answer' : '已有回答').fill('120 万元')
        const measure = await submit.evaluate(el => {
          const box = el.getBoundingClientRect()
          return { top: box.top, bottom: box.bottom, hit: el.contains(document.elementFromPoint(
            box.left + box.width / 2, box.top + box.height / 2)), scroll: scrollY }
        })
        expect(measure.top).toBeGreaterThanOrEqual(0)
        expect(measure.bottom).toBeLessThanOrEqual(900)
        expect(measure.scroll).toBe(0)
        expect(measure.hit).toBe(true)
        evidence.push({ lang, mode, filled, first, measure })
      }
      await submit.click()
      await expect(page).toHaveURL(/\/portal\/check\/local-/)
    }
  }
  await info.attach('first-fold-fonts-and-screens', { body: JSON.stringify(evidence), contentType: 'application/json' })
})
