import { Component, createRef, type ReactNode } from 'react'
import { wantsLessMotion } from './Motion'

type Props = { page: string; order: number; children: ReactNode; suppressCopy?: boolean; privatePage?: boolean; liveOnly?: boolean; authorization?: object }
type Paint = { mask: string; position: string }
type Snapshot = { copy: HTMLElement; height: number; old?: Paint; live?: Paint }
const timing = { duration: 470, easing: 'cubic-bezier(.38,.05,.20,1)', fill: 'both' } as const

function paint(window: HTMLElement, sheet: HTMLElement): Paint {
  return { mask: getComputedStyle(window).clipPath, position: getComputedStyle(sheet).transform }
}

function frozenWindow({ mask, position }: Paint, content: DocumentFragment | HTMLElement) {
  const window = document.createElement('div')
  window.style.cssText = 'position:absolute;inset:0;overflow:hidden;clip-path:' + mask
  const sheet = document.createElement('div')
  sheet.style.cssText = 'display:flow-root;transform:' + position
  sheet.append(content)
  window.append(sheet)
  return window
}

// One live page owns all input. The outgoing copy is paint-only, including
// when a fast second click needs to start from a half-turned composition.
export class PaperTurn extends Component<Props, {}, Snapshot | null> {
  private stage = createRef<HTMLDivElement>()
  private live = createRef<HTMLDivElement>()
  private ink = createRef<HTMLDivElement>()
  private ghost = createRef<HTMLDivElement>()
  private seam = createRef<HTMLDivElement>()
  private oldInk!: HTMLDivElement
  private effects: Animation[] = []
  private preference = matchMedia('(prefers-reduced-motion: reduce)')
  private onPreference = () => { if (this.preference.matches) this.finish() }

  componentDidMount() {
    if (!this.oldInk) {
      const shadow = this.ghost.current!.attachShadow({ mode: 'closed' })
      // Warm the local styles before the first turn. Closed shadow isolates IDs,
      // labels and application queries from the temporary, inert visual copy.
      for (const style of document.querySelectorAll('link[rel="stylesheet"],style[data-vite-dev-id]')) shadow.append(style.cloneNode(true))
      const freeze = document.createElement('style')
      freeze.textContent = '.still,.still *,.still *::before,.still *::after{animation:none!important;transition:none!important;pointer-events:none!important} .still{display:flow-root;min-height:0}.turn-ghost,.turn-seam,dialog{display:none!important}'
      this.oldInk = document.createElement('div')
      this.oldInk.className = 'still portal-page'
      shadow.append(freeze, this.oldInk)
    }
    this.preference.addEventListener('change', this.onPreference)
  }

  getSnapshotBeforeUpdate(prev: Props): Snapshot | null {
    if (this.props.suppressCopy || this.props.privatePage || prev.privatePage || this.props.liveOnly || prev.liveOnly ||
      prev.authorization !== this.props.authorization || prev.page === this.props.page ||
      wantsLessMotion() || document.hidden || typeof this.live.current?.animate !== 'function') return null
    const ink = this.ink.current!
    const copy = ink.cloneNode(true) as HTMLElement
    const originals = ink.querySelectorAll<HTMLElement>('select,.table-scroll')
    const duplicates = copy.querySelectorAll<HTMLElement>('select,.table-scroll')
    originals.forEach((el, i) => {
      if (el instanceof HTMLSelectElement) (duplicates[i] as HTMLSelectElement).selectedIndex = el.selectedIndex
    })
    const snapshot: Snapshot = { copy, height: this.stage.current!.getBoundingClientRect().height }
    if (this.effects.length) {
      snapshot.old = paint(this.ghost.current!, this.oldInk)
      snapshot.live = paint(this.live.current!, ink)
    }
    // Scroll offsets must be restored after the clone is attached.
    originals.forEach((el, i) => { if (el.scrollLeft) duplicates[i].dataset.turnScroll = String(el.scrollLeft) })
    return snapshot
  }

  componentDidUpdate(prev: Props, _: {}, snapshot: Snapshot | null) {
    if (this.props.suppressCopy || this.props.privatePage || prev.privatePage ||
      prev.authorization !== this.props.authorization) { this.finish(); return }
    if (prev.page === this.props.page) return
    if (this.props.liveOnly || prev.liveOnly) {
      this.finish()
      if (wantsLessMotion() || document.hidden || typeof this.ink.current?.animate !== 'function') return
      const forward = this.props.order >= prev.order
      const stage = this.stage.current!
      stage.dataset.travel = forward ? 'forward' : 'back'
      const offset = Math.round(stage.clientWidth * .16) * (forward ? 1 : -1)
      const effect = this.ink.current.animate([{ transform: `translateX(${offset}px)` }, { transform: 'none' }], timing)
      this.effects = [effect]
      void effect.finished.then(() => { if (this.effects.includes(effect)) this.finish() }, () => {})
      return
    }
    if (!snapshot) { this.finish(); return }
    const stage = this.stage.current!, ghost = this.ghost.current!, live = this.live.current!
    const ink = this.ink.current!, seam = this.seam.current!
    if (snapshot.old && snapshot.live) {
      const existing = document.createDocumentFragment()
      while (this.oldInk.firstChild) existing.append(this.oldInk.firstChild)
      const composite = document.createElement('div')
      composite.style.cssText = 'position:relative;height:' + snapshot.height + 'px'
      composite.append(frozenWindow(snapshot.old, existing), frozenWindow(snapshot.live, snapshot.copy))
      this.oldInk.replaceChildren(composite)
    } else {
      this.oldInk.replaceChildren(snapshot.copy)
    }
    this.cancelEffects()
    for (const node of this.oldInk.querySelectorAll<HTMLElement>('[data-turn-scroll]')) {
      node.scrollLeft = Number(node.dataset.turnScroll)
      delete node.dataset.turnScroll
    }

    const forward = this.props.order >= prev.order
    const full = 'inset(0% 0% 0% 0%)', left = 'inset(0% 100% 0% 0%)', right = 'inset(0% 0% 0% 100%)'
    const width = stage.clientWidth
    // The upper sheet follows the seam; the one underneath travels more slowly.
    // Back navigation is the physical inverse of forward navigation.
    const parallax = Math.round(width * .16)
    const exitX = forward ? -parallax : width
    const entryX = forward ? width : -parallax
    const move = (px: number) => 'translateX(' + px + 'px)'
    stage.dataset.travel = forward ? 'forward' : 'back'
    const nextHeight = live.offsetHeight
    // Both masks share one clock and one moving cut. Their visible areas are
    // complementary for every frame; the artwork and glyphs stay fully opaque.
    const animate = (element: Element, keyframes: Keyframe[]) => {
      const effect = element.animate(keyframes, timing)
      this.effects.push(effect)
      return effect
    }
    animate(ghost, [{ clipPath: full }, { clipPath: forward ? left : right }])
    const reveal = animate(live, [{ clipPath: forward ? right : left }, { clipPath: full }])
    animate(this.oldInk, [{ transform: move(0) }, { transform: move(exitX) }])
    animate(ink, [{ transform: move(entryX) }, { transform: move(0) }])
    animate(seam, [
      { transform: move(forward ? width : 0), opacity: 0 },
      { opacity: .9, offset: .13 }, { opacity: .9, offset: .83 },
      { transform: move(forward ? 0 : width), opacity: 0 },
    ])
    if (Math.abs(nextHeight - snapshot.height) > 1) {
      animate(stage, [{ height: snapshot.height + 'px' }, { height: nextHeight + 'px' }])
    }
    // Wait until the browser commits the first frame (including cold ShadowRoot
    // layer setup), then lock every track onto one shared timeline start.
    const effects = this.effects
    void Promise.all(effects.map((effect) => effect.ready)).then(() => {
      if (this.effects !== effects) return
      const clock = document.timeline.currentTime
      if (typeof clock === 'number' && effects.every((effect) => effect.playState === 'running')) {
        for (const effect of effects) effect.startTime = clock
      }
    }, () => { })
    reveal.finished.then(() => { if (this.effects.includes(reveal)) this.finish() }, () => { })
  }

  private cancelEffects() {
    for (const effect of this.effects) effect.cancel()
    this.effects = []
  }
  private finish() {
    if (this.stage.current) delete this.stage.current.dataset.travel
    this.cancelEffects()
    this.oldInk?.replaceChildren()
  }
  componentWillUnmount() {
    this.preference.removeEventListener('change', this.onPreference)
    this.finish()
  }
  render() {
    return <div className="turn-stage" ref={this.stage}>
      <div className="turn-ghost" ref={this.ghost} inert aria-hidden="true" />
      <div className="turn-live" ref={this.live}><div className="turn-ink" ref={this.ink}>{this.props.children}</div></div>
      <div className="turn-seam" ref={this.seam} aria-hidden="true" />
    </div>
  }
}
