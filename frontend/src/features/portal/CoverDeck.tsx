import { Link } from 'react-router'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { CSSProperties, PointerEvent, RefObject } from 'react'
import { ArrowRight } from 'lucide-react'
import { assetViews, wantsLessMotion } from './Motion'
import { cases, codes, exampleRuns, href, views, type Asset, type View } from './shared'

type Tab = typeof assetViews[number]
const art = {
  quality: { word: 'Index', color: '#e0d4fa' },
  schema: { word: 'Schema', color: '#f38a65' },
  lineage: { word: 'Trace', color: '#484cca' },
  runs: { word: 'Runs', color: '#252623' },
}
function Artwork({ tab }: { tab: Tab }) {
  if (tab === 'quality') return <div className="index-plate" />
  if (tab === 'schema') return <svg className="cover-lines" viewBox="0 0 96 55" preserveAspectRatio="none">
    {[0, 1, 2, 3, 4].map(n => <ellipse key={n} cx={26 + n * 11} cy="27.5" rx="22" ry="25" />)}
  </svg>
  if (tab === 'lineage') return <svg className="cover-lines" viewBox="0 0 96 55" preserveAspectRatio="none">
    {[0, 1, 2, 3, 4, 5, 6].map(n => <path key={n} d={`M1 ${2 + n * 8} H19 C43 ${2 + n * 8} 53 ${22 + n * 1.6} 75 ${22 + n * 1.6} H95`} />)}
  </svg>
  return <div className="run-plate">{[1, 2, 3, 4, 5, 6, 7].map(x => <i key={x} />)}</div>
}
function CardFace({ tab, asset }: { tab: Tab; asset: Asset }) {
  const count = (n: number) => String(n).padStart(2, '0')
  const metric = {
    quality: asset === 'finance' ? count(cases.filter(row => row.candidatePass).length) + ' / ' + count(cases.length) : '—',
    schema: asset === 'finance' ? '05' : '—',
    lineage: asset === 'finance' ? '02 → 02' : '—',
    runs: asset === 'finance' ? exampleRuns[0].version : '—',
  }
  return <span className={'printed-face print-' + tab} style={{ '--stock': art[tab].color } as CSSProperties}>
    <span className="plate-header"><b>KEI / FABRIC</b><span>{codes[asset]}</span></span>
    <span className="plate-core"><span className="plate-image"><Artwork tab={tab} /></span>
      <span className="plate-type"><strong>{art[tab].word}</strong><small>{metric[tab]}</small></span>
    </span>
    <span className="plate-footer"><b>{views[tab]}</b><ArrowRight size={13} /></span>
  </span>
}

const preference = matchMedia('(prefers-reduced-motion: reduce)')
function watchMotion(notify: () => void) {
  preference.addEventListener('change', notify)
  return () => preference.removeEventListener('change', notify)
}

// Card identities never change. A cyclic shuffle only reverses the relative
// depth of two groups. Fold the smaller group to its edge before exchanging them.
function useLayerOrder(deck: RefObject<HTMLAnchorElement | null>, active: number, reduced: boolean) {
  const total = assetViews.length
  const [front, setFront] = useState(active)
  const flights = useRef(new Map<number, Animation>())
  useLayoutEffect(() => {
    const leaves = deck.current!.querySelectorAll<HTMLElement>('.turn-leaf')
    const animations = flights.current
    if (reduced || typeof leaves[0].animate !== 'function') {
      animations.forEach(animation => animation.cancel())
      animations.clear()
      setFront(active)
      return
    }
    let currentRequest = true
    const distance = (active - front + total) % total
    const waitForEdges: Promise<Animation>[] = []
    for (let index = 0; index < total; index++) {
      const rank = (index - front + total) % total
      const mustCross = distance <= total / 2 ? rank < distance : rank >= distance
      let animation = animations.get(index)
      if (mustCross) {
        if (!animation) {
          animation = leaves[index].animate([
            { transform: 'translate(0%, 0%) rotate(0deg) skewY(0deg) scaleX(1)' },
            { transform: 'translate(20%, -10%) rotate(6deg) skewY(-4deg) scaleX(0)' },
          ], { duration: 205, easing: 'cubic-bezier(.47,.1,.76,.55)', fill: 'both' })
          animations.set(index, animation)
        } else if (animation.playbackRate < 0) {
          animation.playbackRate = 1
          animation.play()
        }
        waitForEdges.push(animation.finished)
      } else if (animation && animation.playbackRate > 0) {
        const opening = animation
        opening.playbackRate = -.86
        opening.play()
        opening.finished.then(() => {
          if (animations.get(index) !== opening || opening.playbackRate >= 0) return
          // The underlying face is already at this same resting transform.
          animations.delete(index)
          opening.cancel()
        }, () => { })
      }
    }
    if (waitForEdges.length) {
      Promise.all(waitForEdges).then(() => {
        if (currentRequest) setFront(active)
      }, () => { })
    }
    return () => { currentRequest = false }
  }, [active, front, reduced, deck, total])
  useEffect(() => () => {
    flights.current.forEach(animation => animation.cancel())
    flights.current.clear()
  }, [])
  return front
}

export function CoverDeck({ asset, view }: { asset: Asset; view: View }) {
  const active = Math.max(0, assetViews.indexOf(view as Tab))
  const next = assetViews[(active + 1) % assetViews.length]
  const deck = useRef<HTMLAnchorElement>(null)
  const reduced = useSyncExternalStore(watchMotion, wantsLessMotion)
  const front = useLayerOrder(deck, active, reduced)
  function tilt(event: PointerEvent<HTMLAnchorElement>) {
    if (event.pointerType !== 'mouse' || wantsLessMotion()) return
    const el = event.currentTarget, box = el.getBoundingClientRect()
    el.style.setProperty('--tilt-y', ((event.clientX - box.left) / box.width * 9 - 4.5) + 'deg')
    el.style.setProperty('--tilt-x', (3 - (event.clientY - box.top) / box.height * 6) + 'deg')
  }
  function settle() {
    deck.current?.style.removeProperty('--tilt-x')
    deck.current?.style.removeProperty('--tilt-y')
  }
  return <Link className="cover-deck" to={href(asset, next)} aria-label={'翻阅封面，查看' + views[next]} title={'翻阅至' + views[next]}
    ref={deck} onPointerMove={tilt} onPointerLeave={settle}>
    <span className="deck-stage" aria-hidden="true">{assetViews.map((tab, i) => (
      <span className="deck-slot" key={tab} data-tab={tab}
        data-rank={(i - front + assetViews.length) % assetViews.length}
        data-pose={(i - active + assetViews.length) % assetViews.length}>
        <span className="turn-leaf"><CardFace tab={tab} asset={asset} /></span>
      </span>
    ))}</span>
  </Link>
}
