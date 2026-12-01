import { Fragment, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { CSSProperties } from 'react'
import { Link } from 'react-router'
import { cases, passed } from './cases'
import { exampleArt, imageUrl, watchHomePresentation } from './presentation'
import './home.css'

type Frame = [image: number, title: string, text: string]

const proof: Frame[] = [
  [1, '收入题的两次回答', '题目问“本期收入是多少？”依据在报告第 2 页。金额和币种一致就算答对。改动前回答 120 万元，改动后回答 210 万元。'],
  [3, '检查运行过程', '同一次运行中，查到的原文和工具返回都写着 120 万元，最终回答却是 210 万元。查看模型实际收到的内容，才能继续查哪一步出了错。'],
  [8, '修好后再测', '修复后重答收入题和支出题。预期答案分别是 120 万元和 30 万元。核对两道题的回答与依据，再判断修复是否有效。'],
]

const reel: Frame[] = [
  [1, '用同一套题', '财报问答示例有四道题。改动前后都读取同一份报告。'],
  [2, '读取报告', '收入题要求金额与单位等价，引用题要求指向第 2 页。材料没有给出利润，明确答“资料不足”可以通过。'],
  [4, '对比结果', '改动前后都答对三道题。改动后，支出题答对了，收入题由对变错。'],
  [3, '查哪一步出错', '查看同一次运行查到的资料、工具返回和最终回答。如果评分服务没有给出结果，就记为未判定。'],
  [8, '修好后再测', '按同一套规则重答收入题和支出题。新发现的错题先核对原文，再考虑加进评测集。'],
]

const topics = ['两次回答', '运行过程', '修好后再测']
const gallery = [2, 9, 4, 6, 10]
const plans = [
  { key: 'previous', version: '改动前', issue: '支出金额答错', description: '支出应为 30 万元，回答的是 3 万元。其余三题通过。', proof: 0, action: '查看原题' },
  { key: 'current', version: '改动后', issue: '收入题由对变错', description: '支出题答对了，关键的收入题答错了，因此应暂缓发布。', proof: 2, action: '查看复测' },
] as const

const motion = matchMedia('(prefers-reduced-motion: reduce)')
function subscribeMotion(callback: () => void) {
  motion.addEventListener('change', callback)
  return () => motion.removeEventListener('change', callback)
}
function isReduced() {
  return motion.matches
}

function HomeNav() {
  const [open, setOpen] = useState(false)
  const dock = useRef<HTMLElement>(null)
  const menu = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !dock.current?.contains(event.target)) setOpen(false)
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false)
        menu.current?.focus()
      }
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  return (
    <header className={'dock' + (open ? ' open' : '')} id="dock" ref={dock}>
      <div className="dockbar">
        <button id="menubtn" type="button" aria-controls="menupanel" aria-expanded={open}
          ref={menu} onClick={() => setOpen((previous) => !previous)}>
          <span className="hamb" />菜单
        </button>
        <a className="identity" href="#top" aria-label="KEI Fabric 首页"><b>KEI</b><i aria-hidden="true">✳</i></a>
        <div className="dockend">
          <a href="#vault" className="demoshort">示例</a>
          <Link className="join" to="/portal" aria-label="进入 Portal">Portal</Link>
        </div>
      </div>
      <div className="ticker" aria-hidden="true">
        <div>{Array.from({ length: 12 }, (_, index) => (
          <span key={index}>财报问答评测集　✳　同一套四道题　</span>
        ))}</div>
      </div>
      <nav hidden={!open} id="menupanel" aria-label="首页导航">
        <a href="#reel" onClick={() => setOpen(false)}>动态演示</a>
        <a href="#vault" onClick={() => setOpen(false)}>工作台预览</a>
        <a href="#library" onClick={() => setOpen(false)}>工具与证据</a>
        <a href="#plans" onClick={() => setOpen(false)}>改动前后</a>
        <Link to="/portal">进入 Portal</Link>
      </nav>
    </header>
  )
}

function Preview({ frames, initial, auto, close }: {
  frames: Frame[]
  initial: number
  auto: boolean
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [index, setIndex] = useState(initial)
  const [playing, setPlaying] = useState(auto)
  const reduced = useSyncExternalStore(subscribeMotion, isReduced)
  const [image, title, text] = frames[index]

  useLayoutEffect(() => {
    const last = document.activeElement
    const element = dialog.current!
    element.showModal()
    return () => {
      element.close()
      if (last instanceof HTMLElement) last.focus({ preventScroll: true })
    }
  }, [])

  useEffect(() => {
    if (!playing || reduced) return
    const timer = window.setInterval(() => {
      if (!document.hidden) setIndex((previous) => (previous + 1) % frames.length)
    }, 2100)
    return () => window.clearInterval(timer)
  }, [playing, reduced, frames.length])

  function step(offset: number) {
    setPlaying(false)
    setIndex((previous) => (previous + offset + frames.length) % frames.length)
  }

  return (
    <dialog id="modal" ref={dialog} aria-labelledby="preview-title"
      onCancel={(event) => { event.preventDefault(); close() }}
      onClick={(event) => { if (event.target === event.currentTarget) close() }}>
      <div className="modalhead">
        <b id="preview-title">{title}</b>
        <button type="button" className="close" aria-label="关闭" onClick={close}>×</button>
      </div>
      <img id="mimage" src={imageUrl(image)} alt="" />
      <p id="mdesc">{text}</p>
      <div className="dialogactions">
        <button type="button" onClick={() => step(-1)}>上一帧</button>
        {!reduced && <button type="button" onClick={() => setPlaying((previous) => !previous)}>
          {playing ? '暂停播放' : '继续播放'}
        </button>}
        <button type="button" onClick={() => step(1)}>下一帧</button>
      </div>
    </dialog>
  )
}

export default function Home() {
  const root = useRef<HTMLDivElement>(null)
  const [poster, setPoster] = useState(1)
  const [front, setFront] = useState(2)
  const [scores, setScores] = useState(true)
  const [preview, setPreview] = useState<{ frames: Frame[]; index: number; auto: boolean } | null>(null)

  useEffect(() => {
    document.title = 'KEI Fabric · Agent 评测集'
    const page = root.current!
    const hash = window.location.hash.slice(1)
    if (hash) document.getElementById(hash)?.scrollIntoView()
    else window.scrollTo(0, 0)
    return watchHomePresentation(page)
  }, [])

  const openProof = (index: number) => setPreview({ frames: proof, index, auto: false })
  const movePoster = (step: number) => setPoster((previous) => (previous + step + exampleArt.length) % exampleArt.length)
  const moveGallery = (step: number) => setFront((previous) => (previous + step + gallery.length) % gallery.length)

  return (
    <div className="home-page" ref={root}>
      <a className="skip" href="#reel">跳到对比示例</a>
      <HomeNav />
      <main id="top">
        <section className="hero">
          <h1><span>Agent 评测集</span><i aria-hidden="true">✳</i><span>改动对比</span></h1>
          <p>每道题写清<span>任务输入</span>、<span>答案依据</span>和<span>通过条件</span>。<br />
            用同一套题，找出改动后哪些题答对了，哪些题答错了。</p>
        </section>
        <div className="arc" aria-hidden="true">
          <div className="ring">
            {Array.from({ length: 18 }, (_, index) => {
              const item = index % exampleArt.length
              return (
                <div className="fan-slot" key={index} style={{ '--i': index } as CSSProperties}>
                  <div className="fan-card">
                    <figure>
                      <img src={imageUrl(item + 1)} alt="" />
                      <canvas width={400} height={250} data-art={index} />
                    </figure>
                    <span>{exampleArt[item]}</span>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
        <section className="reel" id="reel">
          <h2>一份财报，四道题：查收入、查支出、找出处、识别资料不足。<br className="wide" />
            改动前后都答对三题。改动后支出题答对了，<br className="wide" />
            收入题从正确的 120 万元变成了 210 万元。</h2>
          <div className="dial">
            <svg viewBox="0 0 400 400" aria-hidden="true">
              <circle cx="200" cy="200" r="190" fill="none" stroke="currentColor" strokeWidth="6" strokeDasharray="1 8.95" />
            </svg>
            <div className="guide"><span>播放</span><span>示例</span></div>
            <button className="film" type="button" onClick={() => setPreview({ frames: reel, index: 0, auto: true })}>
              <img data-film src={imageUrl(1)} alt="" /><span>逐题看示例 <b>▶</b></span>
            </button>
          </div>
          <span className="sample">财报问答示例 · 四道题</span>
        </section>
        <section className="intro" id="intro">
          <div className="purple">
            <span>第 1 题 · 核对金额</span>
            <p>本期收入多少？<br />翻到第 2 页核对。</p>
            <div className="posterstack">
              {[1, 2, 3].map((image) => <img src={imageUrl(image)} alt="" loading="lazy" key={image} />)}
            </div>
            <a href="#vault">打开工作台预览</a>
          </div>
          <div className="oblong">
            <span>这份评测集记录什么</span>
            <h3>{poster === 1 ? '收入题由对变错' : exampleArt[poster]}</h3>
            <img src={imageUrl(poster + 1)} alt={exampleArt[poster]} loading="lazy" />
            <div>
              <button type="button" aria-label="上一张案例" onClick={() => movePoster(-1)}>←</button>
              <button type="button" aria-label="下一张案例" onClick={() => movePoster(1)}>→</button>
            </div>
          </div>
        </section>
        <section className="vault" id="vault">
          <h2>评测集工作台</h2>
          <p>点开一题，就能看到改动前后的回答、评分理由和原文。</p>
          <div className="vault-arch">
            <div className="monitor">
              <aside>
                <b>KEI / 项目</b><span>▣　项目总览</span><span>↗　任务运行</span>
                <span>⌁　调用记录</span><strong>▤　逐题对比</strong>
              </aside>
              <div className="screen">
                <small>财报问答　/　固定示例</small>
                <h3>改动前后答得怎样</h3>
                <div className="clockstrip">
                  <b>改动前 {passed('previous')}/{cases.length}</b><b>改动后 {passed('current')}/{cases.length}</b>
                </div>
                <div className="evidence-grid">
                  {topics.map((topic, index) => (
                    <button type="button" key={topic} onClick={() => openProof(index)}>
                      <img src={imageUrl(index + 1)} alt="" loading="lazy" /><span>{topic}</span>
                    </button>
                  ))}
                </div>
                <div className="demo-pointer" aria-hidden="true" />
                <div className="demo-receipt" aria-hidden="true"><small /><b /></div>
              </div>
            </div>
            <p>先找出由对变错的题，再看那次运行查到的资料和工具返回。</p>
            <Link className="pill violet" to="/portal">进入 Portal</Link>
          </div>
        </section>
        <section id="library" className="resources">
          <div className="resource-stage">
            <div className="resource-title"><span>一道题的三份记录</span><h2>从原文到评分</h2></div>
            <div className="splay">
              {topics.map((topic, index) => (
                <article key={topic}>
                  <span>财报问答</span><h3>{topic}</h3>
                  <img src={imageUrl(index + 6)} alt="" loading="lazy" />
                  <button type="button" onClick={() => openProof(index)}>查看依据</button>
                </article>
              ))}
            </div>
          </div>
        </section>
        <section className="about">
          <div className="sig">KEI<span>工程中台</span></div>
          <div>
            <h2>怎样建一份<br />能复用的评测集？</h2>
            <dl>
              <dt>选题与定标准</dt>
              <dd>从日常任务和真实失败中挑题。每题写清输入、允许的答案和依据，例如“120 万元”和“1,200,000 元”都算答对。</dd>
              <dt>用同样的资料和规则</dt>
              <dd>记下改动前后各用了什么版本。评分规则改变后，留存原记录，并用新规则重新检查两次回答。</dd>
              <dt>复核与收录</dt>
              <dd>先核对新发现的错题，再把有用的题加进评测集。修复后重答错题，也重答一道原本答对的题。</dd>
            </dl>
            <div className="artifact-row">
              <b>本题材料</b>
              <div>{([[2, '原始依据'], [3, '请求记录'], [8, '重复运行']] as const).map(([image, label]) => (
                <figure key={label}><img src={imageUrl(image)} alt="" loading="lazy" /><figcaption>{label}</figcaption></figure>
              ))}</div>
            </div>
          </div>
        </section>
        <section className="quote">
          <div className="quote-visual">
            <div className="orbitlines" aria-hidden="true"><i /><i /><i /></div>
            <span>固定业务证据</span>
          </div>
          <article>
            <small>示例原文 / 第 2 页</small>
            <p>“本期收入为<br /><b>120 万元</b>。”</p>
            <button type="button" onClick={() => openProof(0)}>核对改动后的回答</button>
          </article>
        </section>
        <section className="plans" id="plans">
          <h2>同为 3/4，<br />错的并非同一题。</h2>
          <div className="switch" role="group" aria-label="显示内容">
            <button type="button" aria-pressed={scores} onClick={() => setScores(true)}>分数</button>
            <button type="button" aria-pressed={!scores} onClick={() => setScores(false)}>关键变化</button>
          </div>
          <div className="versions">
            {plans.map((plan) => (
              <article key={plan.key}>
                <small>{plan.version}</small>
                <h3>{scores ? passed(plan.key) + ' / ' + cases.length : plan.issue}</h3>
                <p>{plan.description}</p>
                <button type="button" onClick={() => openProof(plan.proof)}>{plan.action}</button>
                <dl className="feature-list">
                  {cases.map((row) => (
                    <Fragment key={row.name}>
                      <dt>{row.name}</dt>
                      <dd>{row[plan.key]} · {row[plan.key] === row.expected ? '正确' : '错误'}</dd>
                    </Fragment>
                  ))}
                </dl>
              </article>
            ))}
          </div>
        </section>
        <section className="gallery">
          <h2>按题保留评测依据</h2>
          <div className="deck" id="deck" aria-hidden="true">
            {gallery.map((image, index) => {
              const offset = (index - front + 7) % gallery.length - 2
              const distance = Math.abs(offset)
              return (
                <figure key={image} style={{
                  zIndex: 4 - distance,
                  opacity: 1 - 0.24 * distance,
                  transform: 'translate(-50%,-50%) translateX(' + offset * 23 + '%) rotate(' +
                    offset * 8 + 'deg) scale(' + (1 - distance * 0.11) + ')',
                }}>
                  <img src={imageUrl(image)} alt="" loading="lazy" />
                </figure>
              )
            })}
          </div>
          <div className="decktools">
            <button type="button" aria-label="上一项材料" onClick={() => moveGallery(-1)}>←</button>
            <strong aria-live="polite">{exampleArt[gallery[front] - 1]}</strong>
            <button type="button" aria-label="下一项材料" onClick={() => moveGallery(1)}>→</button>
          </div>
        </section>
        <section className="try">
          <div>
            <small>KEI / 项目入口</small>
            <h2>进入工作台，<br />选择要检查的版本。</h2>
            <Link className="pill" to="/portal">打开 Portal</Link>
            <div className="try-art" aria-hidden="true">
              {[3, 2, 1].map((image) => <img src={imageUrl(image)} alt="" loading="lazy" key={image} />)}
            </div>
          </div>
        </section>
      </main>
      <footer>
        <div className="footnav">
          <strong>KEI Fabric</strong>
          <div><b>工作区</b><a href="#vault">工作台预览</a><a href="#reel">对比演示</a></div>
          <div><b>证据</b><a href="#library">材料索引</a><a href="#plans">查看改动前后</a></div>
          <div><b>操作</b><Link to="/portal">进入 Portal</Link><a href="#top">返回顶部 ↑</a></div>
        </div>
        <div className="giant" aria-hidden="true">KEI FABRIC</div>
        <small>KEI Fabric / 首页采用固定评测集示例</small>
      </footer>
      {preview && <Preview frames={preview.frames} initial={preview.index} auto={preview.auto} close={() => setPreview(null)} />}
    </div>
  )
}
