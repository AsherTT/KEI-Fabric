export const exampleArt = [
  '逐题对比', '原文依据', '请求记录', '改动记录', '证据索引',
  '检查答题变化', '输入与结果', '重新运行', '题库', '工具返回',
]

export function imageUrl(image: number) {
  return '/assets/home/example-' + String(image).padStart(2, '0') + '.jpg'
}

const artwork = [
  ['CASE COMPARISON', '#1b2521', '#d3ec67'],
  ['SOURCE / REPORT', '#eee8da', '#a52a27'],
  ['REQUEST TRACE', '#3159df', '#e3eaff'],
  ['REVISION', '#161718', '#e1e4e0'],
  ['EVIDENCE INDEX', '#d7d0ec', '#242030'],
  ['BEFORE / AFTER', '#e8795b', '#232724'],
  ['INPUT / OUTPUT', '#e1e8de', '#283b3e'],
  ['REPLAY', '#503968', '#e9d5fe'],
  ['CASE LIBRARY', '#f4c949', '#1a2021'],
  ['TOOL RETURN', '#334331', '#d9e6ae'],
]

const clamp = (value: number) => Math.min(1, Math.max(0, value))

function paintCover(context: CanvasRenderingContext2D, index: number, phase: number, time: number) {
  const [title, paper, ink] = artwork[index]
  context.fillStyle = paper
  context.fillRect(0, 0, 400, 250)
  context.strokeStyle = ink
  context.fillStyle = ink
  context.lineWidth = 1.6
  context.font = 'bold 12px Arial'
  context.fillText('KEI / FABRIC', 14, 18)
  context.beginPath()
  context.moveTo(12, 26)
  context.lineTo(388, 26)
  context.stroke()

  switch (index % 5) {
    case 0:
      for (let row = 0; row < 6; row++) {
        context.beginPath()
        context.ellipse(96 + row * 42, 117, 44 + 8 * Math.cos(time + row * 0.4), 57,
          Math.sin(time + row * 0.3) * 0.16, 0, Math.PI * 2)
        context.stroke()
      }
      break
    case 1: {
      const progress = clamp((phase - 0.21) * 3.3)
      const value = index === 1 ? 120 : 30
      context.save()
      context.beginPath()
      context.rect(14, 45, 214, 110)
      context.clip()
      context.font = 'bold 93px Georgia'
      context.fillText(String(Math.round(value * (1 - (1 - progress) ** 3))), 13, 137)
      context.restore()
      for (let bar = 0; bar < 6; bar++) {
        const height = 31 + (Math.sin(time * 1.4 + bar * 0.65) * 0.5 + 0.5) * 80
        context.fillRect(243 + bar * 23, 173 - height, 12, height)
      }
      break
    }
    case 2:
      for (let row = 0; row < 7; row++) {
        const from = 45 + row * 20
        const to = 82 + row * 10
        context.beginPath()
        context.moveTo(15, from)
        context.bezierCurveTo(150, from, 188, to, 250, to)
        context.lineTo(385, to)
        context.stroke()
        const x = 15 + ((time * 0.32 + row * 0.16) % 1) * 370
        const progress = clamp((x - 110) / 150)
        const eased = progress ** 2 * (3 - 2 * progress)
        context.beginPath()
        context.arc(x, from + (to - from) * eased, 4.2, 0, 2 * Math.PI)
        context.fill()
      }
      break
    case 3:
      context.font = 'bold 77px Arial'
      context.fillText('0' + Math.min(3, Math.floor(phase * 5)) + ' / 04', 15, 124)
      for (let row = 0; row < 17; row++) {
        const height = (0.52 + 0.48 * Math.sin(time * 2 + row * 0.85)) * 45 + 12
        context.fillRect(17 + row * 22, 194 - height, 13, height)
      }
      break
    default:
      for (const [row, label] of ['SOURCE / 01', 'RECEIPT / 02', 'PROOF / 03'].entries()) {
        const y = 48 + row * 45
        context.globalAlpha = 0.3 + 0.7 * (0.5 + 0.5 * Math.cos(time * 2 - row * 1.9))
        context.font = 'bold 24px Arial'
        context.fillText(label, 18, y + 21)
        context.fillRect(16, y + 29, 190 + Math.sin(time + row) * 60, 2)
      }
      context.globalAlpha = 1
      context.font = 'bold 48px Georgia'
      context.fillText('04', 300, 132)
  }
  context.font = 'bold 18px Arial'
  context.fillText(title, 14, 231)
}

const filmOrder = [1, 2, 4, 3, 8]
const receiptFrames = [
  ['原文 · 第 2 页', '120 万元'],
  ['改动后回答', '210 万元'],
  ['复测预期', '30 万元'],
]

export function watchHomePresentation(page: HTMLElement) {
  const dock = page.querySelector<HTMLElement>('.dock')!
  const library = page.querySelector<HTMLElement>('#library')!
  const arch = page.querySelector<HTMLElement>('.vault-arch')!
  const cards = page.querySelectorAll<HTMLElement>('.splay article')
  const arc = page.querySelector<HTMLElement>('.arc')!
  const ring = page.querySelector<HTMLElement>('.ring')!
  const film = page.querySelector<HTMLImageElement>('[data-film]')!
  const screen = page.querySelector<HTMLElement>('.screen')!
  const buttons = [...screen.querySelectorAll<HTMLButtonElement>('.evidence-grid button')]
  const pointer = screen.querySelector<HTMLElement>('.demo-pointer')!
  const receipt = screen.querySelector<HTMLElement>('.demo-receipt')!
  const receiptLabel = receipt.querySelector('small')!
  const receiptAmount = receipt.querySelector('b')!
  const covers = new Map(
    [...page.querySelectorAll<HTMLCanvasElement>('canvas[data-art]')].map((canvas, index) => [
      canvas, { context: canvas.getContext('2d'), index },
    ]),
  )
  const visible = new Set<Element>()
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  let layoutFrame = 0
  let artFrame = 0
  let lastPaint = 0
  let filmFrame = 0
  let demoFrame = 0

  function layout() {
    layoutFrame = 0
    const height = window.innerHeight
    const width = document.documentElement.clientWidth
    const section = library.getBoundingClientRect()
    const archTop = arch.getBoundingClientRect().top
    const progress = clamp((height - section.top) / (section.height + height * 0.1))
    const spread = motion.matches ? 0.85 : clamp((progress - 0.36) / 0.34)
    dock.toggleAttribute('data-compact', window.scrollY > 85)
    page.style.setProperty('--dome', String(motion.matches ? 1 : 0.86 + 0.14 * clamp((height - archTop) / height)))
    page.style.setProperty('--copy-alpha', String(motion.matches ? 1 : 1 - clamp((progress - 0.32) / 0.16)))
    cards.forEach((card, index) => {
      const side = index - 1
      const lift = (1 - clamp((progress - 0.14) / 0.38)) * 0.7 * height +
        (side ? 0.1215 * height : 0) - clamp((progress - 0.75) / 0.25) * 0.75 * height
      card.style.setProperty('--x', side * (0.11 + 0.33 * spread) * width + 'px')
      card.style.setProperty('--y', (motion.matches ? side * 20 : lift) + 'px')
      card.style.setProperty('--angle', side * (3 + spread * 17) + 'deg')
    })
  }

  function scheduleLayout() {
    if (!layoutFrame) layoutFrame = window.requestAnimationFrame(layout)
  }

  function paint(timestamp: number) {
    artFrame = window.requestAnimationFrame(paint)
    if (timestamp - lastPaint < 50) return
    lastPaint = timestamp
    for (const [canvas, { index, context }] of covers) {
      if (!context || !visible.has(canvas)) continue
      const phase = (timestamp * 0.0002 + index * 0.173) % 1
      canvas.style.opacity = String(clamp(Math.min((phase - 0.19) * 13, (0.89 - phase) * 13)))
      if (phase >= 0.19 && phase <= 0.89) {
        paintCover(context, index % artwork.length, phase, timestamp * 0.001)
      }
    }
  }

  function showDemo() {
    const active = !motion.matches && visible.has(screen)
    pointer.hidden = receipt.hidden = !active
    buttons.forEach((button, index) => button.classList.toggle('highlight', active && index === demoFrame))
    if (!active) return
    const box = screen.getBoundingClientRect()
    const button = buttons[demoFrame].getBoundingClientRect()
    const x = Math.round(button.left - box.left + button.width * 0.72)
    const y = Math.round(button.top - box.top + button.height * 0.39)
    pointer.style.transform = 'translate(' + x + 'px,' + y + 'px)'
    const [label, amount] = receiptFrames[demoFrame]
    receiptLabel.textContent = label
    receiptAmount.textContent = amount
  }

  function syncPresentation() {
    const animate = !motion.matches && !document.hidden
    ring.style.animationPlayState = animate && visible.has(arc) ? 'running' : 'paused'
    const animateCovers = animate && [...covers.keys()].some((canvas) => visible.has(canvas))
    if (animateCovers && !artFrame) artFrame = window.requestAnimationFrame(paint)
    if (!animateCovers) {
      window.cancelAnimationFrame(artFrame)
      artFrame = 0
      for (const canvas of covers.keys()) canvas.style.opacity = '0'
    }
    showDemo()
    scheduleLayout()
  }

  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) visible.add(entry.target)
      else visible.delete(entry.target)
    }
    syncPresentation()
  })
  for (const element of [arc, film, screen, ...covers.keys()]) observer.observe(element)
  const filmTimer = window.setInterval(() => {
    if (motion.matches || document.hidden || !visible.has(film)) return
    filmFrame = (filmFrame + 1) % filmOrder.length
    film.src = imageUrl(filmOrder[filmFrame])
  }, 2300)
  const demoTimer = window.setInterval(() => {
    if (motion.matches || document.hidden || !visible.has(screen) || page.querySelector('dialog[open]')) return
    demoFrame = (demoFrame + 1) % receiptFrames.length
    showDemo()
  }, 2350)
  document.addEventListener('visibilitychange', syncPresentation)
  window.addEventListener('scroll', scheduleLayout, { passive: true })
  window.addEventListener('resize', syncPresentation)
  motion.addEventListener('change', syncPresentation)
  syncPresentation()

  return () => {
    observer.disconnect()
    window.clearInterval(filmTimer)
    window.clearInterval(demoTimer)
    window.cancelAnimationFrame(artFrame)
    window.cancelAnimationFrame(layoutFrame)
    document.removeEventListener('visibilitychange', syncPresentation)
    window.removeEventListener('scroll', scheduleLayout)
    window.removeEventListener('resize', syncPresentation)
    motion.removeEventListener('change', syncPresentation)
  }
}
