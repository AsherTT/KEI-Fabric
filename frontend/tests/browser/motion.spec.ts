import { writeFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

async function watchTurn(page: Page, selector: string) {
  return page.evaluate((trigger) => new Promise<{
    direction: string
    duration: number
    translation: number
    gap: number
    progress: number
    opaque: boolean
  }[]>((resolve) => {
    const frames: {
      direction: string
      duration: number
      translation: number
      gap: number
      progress: number
      opaque: boolean
    }[] = []
    const deadline = performance.now() + 2000
    const element = document.querySelector<HTMLElement>(trigger)
    if (!element) throw new Error('未找到推页入口 ' + trigger)
    element.click()

    function sample() {
      const stage = document.querySelector<HTMLElement>('.turn-stage[data-travel]')
      if (stage) {
        const oldPage = stage.querySelector<HTMLElement>(':scope > .turn-ghost')!
        const livePage = stage.querySelector<HTMLElement>(':scope > .turn-live')!
        const animation = livePage.getAnimations()[0]
        if (animation?.effect) {
          const edges = (el: Element) => {
            const values = getComputedStyle(el).clipPath.match(/[\d.]+%/g)?.map(parseFloat) ?? []
            return { left: values[3] ?? values[1] ?? 0, right: values[1] ?? 0 }
          }
          const old = edges(oldPage)
          const live = edges(livePage)
          const direction = stage.dataset.travel!
          const transform = getComputedStyle(livePage.firstElementChild!).transform
          frames.push({
            direction,
            duration: Number(animation.effect.getTiming().duration),
            translation: new DOMMatrix(transform === 'none' ? undefined : transform).m41,
            gap: direction === 'forward' ? live.left + old.right - 100 : old.left + live.right - 100,
            progress: animation.effect.getComputedTiming().progress ?? 0,
            opaque: getComputedStyle(oldPage).opacity === '1' && getComputedStyle(livePage).opacity === '1',
          })
        }
      }
      if ((!stage && frames.length) || performance.now() > deadline) resolve(frames)
      else requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
  }), selector)
}

test('470ms 正文推页双向位移，中间帧无叠印', async ({ page }, info) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/portal/finance/quality')
  await expect(page.getByRole('heading', { name: '财报问答评测集' })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const measurements = []
  const samples = []
  for (const [selector, direction] of [
    ['.tabbar a[href$="/schema"]', 'forward'],
    ['.segment button:nth-child(2)', 'forward'],
    ['.tabbar a[href$="/quality"]', 'back'],
  ] as const) {
    const frames = await watchTurn(page, selector)
    samples.push({ selector, direction, frames })
    await writeFile(info.outputPath('paper-turn-frames.json'), JSON.stringify(samples, null, 2))
    const middle = frames.filter((frame) => frame.progress > 0.08 && frame.progress < 0.92)
    const offset = middle.map((frame) => frame.translation)
    const travel = Math.max(...offset) - Math.min(...offset)
    const gap = Math.max(...middle.map((frame) => Math.abs(frame.gap)))
    expect(middle.length).toBeGreaterThanOrEqual(3)
    expect(middle.every((frame) => frame.direction === direction && frame.duration === 470 && frame.opaque)).toBe(true)
    expect(travel).toBeGreaterThan(18)
    expect(gap).toBeLessThan(0.002)
    measurements.push({ direction, durationMs: 470, frames: frames.length, travelPx: Math.round(travel), maxMaskGapPercent: gap })
  }

  await page.getByRole('link', { name: '题目与字段', exact: true }).click()
  const moving = page.locator('.turn-stage[data-travel]').first()
  await moving.evaluate((stage) => {
    stage.getAnimations({ subtree: true }).forEach((animation) => {
      if (animation.effect?.getTiming().duration === 470) {
        animation.pause()
        animation.currentTime = 185
      }
    })
  })
  await expect(moving.locator(':scope > .turn-ghost')).toHaveAttribute('aria-hidden', 'true')
  expect(await moving.locator(':scope > .turn-ghost').evaluate((node: HTMLElement) => node.inert)).toBe(true)
  await page.screenshot({ path: info.outputPath('paper-turn-mid.png') })
  await moving.evaluate((stage) => {
    stage.getAnimations({ subtree: true }).forEach((animation) => {
      if (animation.playState === 'paused') animation.play()
    })
  })
  await expect(page.locator('.turn-stage[data-travel]')).toHaveCount(0)
  await page.setViewportSize({ width: 390, height: 844 })
  const mobile = await watchTurn(page, '.tabbar a[href$="/runs"]')
  const mobileMiddle = mobile.filter((frame) => frame.progress > 0.08 && frame.progress < 0.92)
  expect(mobileMiddle.length).toBeGreaterThanOrEqual(3)
  expect(mobileMiddle.every((frame) => frame.duration === 470 && Math.abs(frame.gap) < 0.002)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  measurements.push({
    direction: 'forward',
    viewport: 390,
    durationMs: 470,
    frames: mobile.length,
    travelPx: Math.round(Math.max(...mobileMiddle.map((frame) => frame.translation)) -
      Math.min(...mobileMiddle.map((frame) => frame.translation))),
    maxMaskGapPercent: Math.max(...mobileMiddle.map((frame) => Math.abs(frame.gap))),
  })
  expect(errors).toEqual([])
  await writeFile(info.outputPath('paper-turn-result.json'), JSON.stringify({ measurements, errors }, null, 2))
})

test('封面侧转再换层，快速切换及减少动效后顺序正确', async ({ page }, info) => {
  await page.goto('/portal/finance/quality')
  await expect(page.getByRole('link', { name: '翻阅封面，查看题目与字段' })).toBeVisible()
  const result = await page.evaluate(async () => {
    const tabs = ['quality', 'schema', 'lineage', 'runs']
    const deck = document.querySelector('.deck-stage')!
    const cards = [...deck.querySelectorAll<HTMLElement>('.deck-slot')]
    const leaves = cards.map((card) => card.querySelector<HTMLElement>('.turn-leaf')!)
    const switches: number[] = []
    let ranks = cards.map((card) => Number(card.dataset.rank))
    let transparentFrames = 0
    let animationFrame = 0
    const observer = new MutationObserver(() => {
      const areas = leaves.map((leaf) => {
        const transform = getComputedStyle(leaf).transform
        const matrix = new DOMMatrix(transform === 'none' ? undefined : transform)
        return Math.abs(matrix.a * matrix.d - matrix.b * matrix.c)
      })
      const next = cards.map((card) => Number(card.dataset.rank))
      for (let first = 0; first < ranks.length; first++) {
        for (let second = first + 1; second < ranks.length; second++) {
          if ((ranks[first] < ranks[second]) !== (next[first] < next[second])) {
            switches.push(Math.min(areas[first], areas[second]))
          }
        }
      }
      ranks = next
    })
    observer.observe(deck, { subtree: true, attributes: true, attributeFilter: ['data-rank'] })

    function sample() {
      if (leaves.some((leaf) => Number(getComputedStyle(leaf).opacity) < 0.999)) transparentFrames++
      animationFrame = requestAnimationFrame(sample)
    }
    function open(tab: string) {
      document.querySelector<HTMLElement>('.tabbar a[href$="/' + tab + '"]')!.click()
    }
    function settled(tab: string) {
      return new Promise<void>((resolve, reject) => {
        const deadline = performance.now() + 2500
        function frame() {
          const view = document.querySelector<HTMLElement>('.workspace-body')?.dataset.view
          const front = cards.find((card) => card.dataset.rank === '0')?.dataset.tab
          if (view === tab && front === tab && leaves.every((leaf) => !leaf.getAnimations().length)) resolve()
          else if (performance.now() > deadline) reject(new Error('封面顺序超时 ' + tab))
          else requestAnimationFrame(frame)
        }
        requestAnimationFrame(frame)
      })
    }

    animationFrame = requestAnimationFrame(sample)
    let pairs = 0
    try {
      for (const from of tabs) {
        for (const to of tabs) {
          if (from === to) continue
          open(from)
          await settled(from)
          open(to)
          await settled(to)
          pairs++
        }
      }
      const rapid = ['schema', 'runs', 'quality', 'lineage', 'schema', 'runs', 'quality']
      for (const tab of rapid) {
        open(tab)
        await new Promise((resolve) => setTimeout(resolve, 80))
      }
      await settled('quality')
      return { pairs, rapidSwitches: rapid.length, reorderPairs: switches.length, maxProjectedArea: Math.max(...switches), transparentFrames }
    } finally {
      observer.disconnect()
      cancelAnimationFrame(animationFrame)
    }
  })
  expect(result.pairs).toBe(12)
  expect(result.reorderPairs).toBeGreaterThanOrEqual(12)
  expect(result.maxProjectedArea).toBeLessThan(0.005)
  expect(result.transparentFrames).toBe(0)
  await page.getByRole('link', { name: '资料与记录', exact: true }).click()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(page.locator('.deck-slot[data-rank="0"]')).toHaveAttribute('data-tab', 'lineage')
  await expect(page.locator('.turn-stage[data-travel]')).toHaveCount(0)
  await writeFile(info.outputPath('deck-result.json'), JSON.stringify({ ...result, reducedMotion: true }, null, 2))
})
