import { useCallback, useEffect, useRef, useState } from 'react'
import type { CSSProperties, FormEvent, PointerEvent, ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Eye, EyeOff } from 'lucide-react'
import { Link, Navigate, useLocation } from 'react-router'
import { authQuery, getHealth, loginUser, registerUser } from '@/api/client'
import { useBrowserSession } from './SessionAccess'
import './auth.css'

const tickerItems = ['KEI FABRIC 评测中台', '同一题本改动对比', '退化根因自动定位', '全链路证据溯源', '修复复测快照锁定', '让每一次 Agent 迭代都有据可依']
const rules = ['≥ 10 位', '大写字母', '数字', '特殊符号']
const checklist = { name: '填写姓名', email: '有效工作邮箱', password: '密码满足安全基线（≥3 项）' }
type Field = keyof typeof checklist
const fields: Field[] = ['name', 'email', 'password']
const emailAtom = "[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+"
const dnsLabel = '[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?'
const workEmail = new RegExp(`^${emailAtom}(?:\\.${emailAtom})*@(?:${dnsLabel}\\.)+${dnsLabel}$`)

function returnPath(search: string) {
  const raw = new URLSearchParams(search).get('next')
  if (raw?.startsWith('/') && !raw.startsWith('//')) {
    try {
      const target = new URL(raw, window.location.origin)
      if (target.origin === window.location.origin && /^\/(?:portal(?:\/.*)?|)$/.test(target.pathname))
        return target.pathname + target.search + target.hash
    } catch {
      // Malformed destinations return to the catalog.
    }
  }
  return '/portal/catalog'
}

function Ticker() {
  const unit = useRef<HTMLDivElement>(null)
  const [repeat, setRepeat] = useState(2)
  const [duration, setDuration] = useState(28)
  useEffect(() => {
    const element = unit.current!
    const measure = () => {
      const width = element.getBoundingClientRect().width
      if (!width) return
      const count = Math.max(1, Math.ceil(window.innerWidth / width))
      setRepeat(count)
      setDuration(Math.max(18, Math.round(width * count / 52)))
    }
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    observer.observe(document.documentElement)
    measure()
    return () => observer.disconnect()
  }, [])
  return <div className="ticker" aria-hidden="true">
    <div className="ticker-track" style={{ animationDuration: duration + 's' }}>
      {[0, 1].map(group => <div key={group} className="ticker-group">
        {Array.from({ length: repeat }, (_, i) => <div className="ticker-unit" key={i} ref={!group && !i ? unit : undefined}>
          {tickerItems.map(item => <span key={item}>{item}　✳</span>)}
        </div>)}
      </div>)}
    </div>
  </div>
}

function useHealthHistory() {
  const [samples, setSamples] = useState<(number | null)[]>([])
  const pending = useRef<AbortController | null>(null)
  const probe = useCallback(async () => {
    if (pending.current) return
    const controller = new AbortController()
    pending.current = controller
    const start = performance.now()
    let elapsed: number | null = null
    try {
      await getHealth(AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]))
      elapsed = Math.max(1, Math.round(performance.now() - start))
    } catch {
      // A timeout, a bad health payload and a failed HTTP response are all offline samples.
    } finally {
      if (!controller.signal.aborted) setSamples(previous => [...previous.slice(-6), elapsed])
      if (pending.current === controller) pending.current = null
    }
  }, [])
  useEffect(() => {
    void probe()
    return () => { pending.current?.abort(); pending.current = null }
  }, [probe])
  const latest = samples.at(-1)
  useEffect(() => {
    // Fill the seven slots with real, spaced measurements. After that, recheck on demand.
    if (latest == null || samples.length >= 7) return
    const timeout = window.setTimeout(() => void probe(), 750)
    return () => window.clearTimeout(timeout)
  }, [probe, latest, samples])
  return { samples, latest, offline: latest === null, probe }
}

function tilt(event: PointerEvent<HTMLElement>) {
  if (event.pointerType !== 'mouse' || !matchMedia('(min-width: 1101px) and (prefers-reduced-motion: no-preference)').matches) return
  const card = event.currentTarget
  const box = card.getBoundingClientRect()
  const x = (event.clientX - box.left) / box.width
  const y = (event.clientY - box.top) / box.height
  card.style.setProperty('--mx', `${x * 100}%`)
  card.style.setProperty('--my', `${y * 100}%`)
  card.style.setProperty('--tilt', `translate3d(0,-4px,18px) rotateX(${(0.5 - y) * 7.5}deg) rotateY(${(x - 0.5) * 8.5}deg) scale(1.015)`)
}

function DepthCard({ tone, offline, children }: { tone: 'ink' | 'lav'; offline?: boolean; children: ReactNode }) {
  return <article className={'depth-card ' + tone} data-offline={offline}
    onPointerMove={tilt} onPointerLeave={event => event.currentTarget.style.removeProperty('--tilt')}>
    <div className="tilt-sheen" aria-hidden="true" />{children}
  </article>
}

function HealthCard({ health }: { health: ReturnType<typeof useHealthHistory> }) {
  const { samples, latest, offline, probe } = health
  const heights: (number | null | undefined)[] = [...Array(7 - samples.length).fill(undefined), ...samples]
  const scale = Math.max(10, ...samples.map(value => value ?? 0))
  return <DepthCard tone="ink" offline={offline}>
    <div className="tc-head z-pop"><span>SERVICE HEALTH · /api/v1/health</span>
      <span className={'health-status-tag' + (offline ? ' off' : '')} role="status">
        <i className="status-dot" />{offline ? '后端未连接' : latest === undefined ? '正在检测' : '服务在线'}
      </span>
    </div>
    <div className="bars-viz z-pop" role="img" aria-label={'最近 7 次健康检测延迟趋势：' +
      samples.map(value => value === null ? '离线' : value + ' 毫秒').join('，')}>
      {heights.map((value, i) => <i key={i} data-ms={value ?? undefined}
        style={{ height: value == null ? (value === null ? '15%' : '3px') : (18 + 74 * value / scale) + '%' }} />)}
    </div>
    <div className="z-pop">
      <div className="health-metric-row"><div className="tc-big">{latest ?? '—'} <small>{offline ? '离线' : 'ms'}</small></div>
        <span className="ping-cue" aria-hidden="true">重新检测</span></div>
      <p className="tc-desc">{offline ? '无法连接健康检测服务，请检查连接后重试。' : '最近七次往返延迟，亮色标记最新一次检测。'}</p>
      <div className="hover-cue"><span>{offline ? '点此重新探测后端服务' : '点击卡片任意处即可实时重测延迟'}</span><span>↗</span></div>
    </div>
    <button className="card-hit" type="button" aria-label="重新检测" onClick={() => void probe()} />
  </DepthCard>
}

function emptyForm(register: boolean) {
  return { register, name: '', email: '', password: '', visible: false, error: '', invalid: null as Field | null }
}

export default function AuthPage() {
  const { pathname, search } = useLocation()
  const register = pathname === '/register'
  const target = returnPath(search)
  const cache = useQueryClient()
  const { session, notifySessionChange } = useBrowserSession()
  const health = useHealthHistory()
  const [form, setForm] = useState(() => emptyForm(register))
  const [focused, setFocused] = useState<Field | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const inputs = useRef<Partial<Record<Field, HTMLInputElement | null>>>({})
  if (form.register !== register) {
    setForm(emptyForm(register))
    setFocused(null)
  }
  useEffect(() => { document.title = (register ? '注册账号' : '账号登录') + ' | KEI Fabric' }, [register])

  const name = form.name.trim()
  const email = form.email.trim()
  const checks = [Array.from(form.password).length >= 10, /[A-Z]/.test(form.password), /[0-9]/.test(form.password), /[^A-Za-z0-9]/.test(form.password)]
  const score = checks.filter(Boolean).length
  const valid = {
    name: Array.from(name).length >= 2 && Array.from(name).length <= 80 && !name.includes('\0'),
    email: email.length <= 190 && email.split('@')[0].length <= 64 && workEmail.test(email),
    password: checks[0] && score >= 3,
  }
  function reject(field: Field, message: string) {
    setForm(current => ({ ...current, invalid: field, error: message }))
    const input = inputs.current[field]
    input?.focus()
    const wrap = input?.parentElement
    if (wrap && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      wrap.getAnimations().forEach(animation => animation.cancel())
      wrap.animate([0, -8, 7, -5, 3, 0].map(x => ({ transform: `translateX(${x}px)` })),
        { duration: 400, easing: 'ease-in-out', id: 'code-shake' })
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (submitting) return
    if (health.offline) { await health.probe(); return }
    if (register && !valid.name) return reject('name', '请输入 2 至 80 字的姓名。')
    if (!email || (register && !valid.email)) return reject('email', register ? '请输入有效工作邮箱。' : '请输入工作邮箱或本地操作者账号。')
    if (register && !valid.password) return reject('password', '密码至少 10 位，且须满足至少三项安全规则。')
    if (!form.password) return reject('password', '请输入密码。')
    setSubmitting(true)
    try {
      const body = { email, password: form.password }
      if (register) await registerUser({ ...body, display_name: name })
      else await loginUser(body)
      notifySessionChange()
      await cache.cancelQueries({ queryKey: authQuery.queryKey })
      const refreshed = await cache.fetchQuery(authQuery)
      if (!refreshed.authenticated) throw new Error('会话未建立，请检查浏览器 Cookie 设置。')
    } catch (error) {
      const message = error instanceof Error ? error.message : '账号服务暂不可用，请重试。'
      reject(register && message.includes('邮箱') ? 'email' : 'password',
        error instanceof TypeError ? '连接失败，请检查网络后重试。' : message)
      if (error instanceof TypeError) void health.probe()
    } finally {
      setSubmitting(false)
    }
  }
  if (session.data?.authenticated && session.isSuccess && !session.isFetching) return <Navigate to={target} replace />

  const visibleFields: Field[] = register ? fields : ['email', 'password']
  const labels = { name: '你的姓名', email: '工作邮箱', password: register ? '设置密码' : '密码' }
  return <div className="auth-page">
    <header className="topbar">
      <Link to="/" className="brand" aria-label="KEI Fabric 首页"><span className="wordmark">KEI <span className="spark" aria-hidden="true">✳</span></span>
        <i className="brand-sep" /><span className="brand-sub">Fabric</span></Link>
      <div className="top-right"><Link to="/">返回首页</Link></div>
    </header>
    <Ticker />
    <main className="page-grid">
      <section className="left-stage anim-on" aria-label="服务状态与快捷入口">
        <div className="intro-center">
          <div className="h-clip"><h1 className="hero-h1">Agent 评测 <i aria-hidden="true">✳</i> 以证为尺</h1></div>
          <div className="h-clip"><p className="hero-lead">用同一套冻结题本核对每次改动，让退化定位、修复复测与发布判断全程有据可依。</p></div>
        </div>
        <div className="stereo-stage">
          <HealthCard health={health} />
          <DepthCard tone="lav">
            <div className="tc-head z-pop"><span>{register ? 'SIGNUP CHECKLIST · 注册进度' : 'PUBLIC ACCESS · 免登录体验'}</span>
              <span>{register ? '点击跳焦' : '只读示例'}</span></div>
            <div className="util-body z-pop">
              <div className="util-list">{register ? fields.map(field =>
                <button key={field} type="button" aria-controls={'auth-' + field}
                  className={'check-row' + (focused === field ? ' focus-linked' : '')} onClick={() => inputs.current[field]?.focus()}>
                  <span>{checklist[field]}</span><span className={'check-pill' + (valid[field] ? ' ok' : '')}>
                    {valid[field] ? field === 'password' ? '已达标' : '已就绪' : { name: '待填写', email: '格式待核', password: '强度不足' }[field]}
                  </span>
                </button>) : <>
                  <Link className="util-link" to="/portal/finance/quality">免登录浏览财报问答示例<span className="util-arrow">进入 →</span></Link>
                  <Link className="util-link" to="/">查看产品机制与首页演示<span className="util-arrow">打开 →</span></Link>
                </>}</div>
              <div><strong>{register ? '点击清单项可快速定位输入框' : '安全会话与零数据泄漏'}</strong>
                <p className="lav-foot-note">{register ? '创建账号后即可浏览公开示例。团队项目按成员归属开放。' : '私有数据仅向项目成员开放。登录后由同源 HttpOnly Cookie 维持会话。'}</p></div>
            </div>
          </DepthCard>
        </div>
        <div className="left-foot">
          <div className="lf-item"><strong>替代 Basic 弹窗</strong><span>刷新后仍保持登录</span></div>
          <div className="lf-item"><strong>项目级边界</strong><span>按项目归属校验权限</span></div>
          <div className="lf-item"><strong>操作留痕</strong><span>记录成员与复测操作</span></div>
        </div>
      </section>
      <section className="right-form" aria-label="登录与注册操作区">
        <div className={'cockpit' + (health.offline ? ' offline' : '')}>
          <nav className="seg-switch" data-mode={register ? 'register' : 'login'} aria-label="账号入口">
            <span className="seg-knob" aria-hidden="true" />
            {['/login', '/register'].map((path, i) => <Link className="seg-btn" key={path} to={path + search}
              aria-current={path === pathname ? 'page' : undefined} onClick={event => { if (submitting) event.preventDefault() }}>
              {i ? '注册账号' : '账号登录'}</Link>)}
          </nav>
          <div key={pathname}>
            <div className="tr-clip"><h2 className="f-h2 tr-line play">{register ? '创建工作区账号' : '登录评测工作台'}</h2></div>
            <div className="tr-clip"><p className="f-sub tr-line d1 play">{register ? '完成邮箱与密码设置后，进入团队评测工作区。' : '输入工作邮箱或本地操作者账号，继续上次的项目与对比。'}</p></div>
            {form.error && <p id="auth-error" className="alert show error" role="alert">{form.error}</p>}
            <form className="fields stagger-play" onSubmit={submit} noValidate>
              {visibleFields.map((field, index) => <div className="field stagger-item" key={field} style={{ '--i': index } as CSSProperties}>
                <label htmlFor={'auth-' + field}>{labels[field]}</label>
                <div className="input-wrap">
                  <input id={'auth-' + field} name={field} autoComplete={field === 'password' ? register ? 'new-password' : 'current-password' : field === 'name' ? 'name' : register ? 'email' : 'username'}
                    type={field === 'password' && !form.visible ? 'password' : field === 'email' && register ? 'email' : 'text'}
                    autoCapitalize={field === 'name' ? 'words' : 'none'} spellCheck={false} required
                    ref={element => { inputs.current[field] = element }} value={form[field]} onFocus={() => setFocused(field)} onBlur={() => setFocused(null)}
                    className={'input' + (field === 'password' ? ' has-toggle' : '') + (form.invalid === field ? ' invalid' : '')}
                    aria-invalid={form.invalid === field} aria-describedby={form.invalid === field ? 'auth-error' : undefined}
                    onChange={event => {
                      const value = event.target.value
                      setForm(current => ({ ...current, [field]: value, invalid: null, error: '' }))
                    }} />
                  <span className="focus-beam" aria-hidden="true" />
                  {field === 'password' && <button className="eye-btn" type="button" aria-label={form.visible ? '隐藏密码' : '显示密码'}
                    aria-pressed={form.visible} onClick={() => { setForm({ ...form, visible: !form.visible }); inputs.current.password?.focus() }}>
                    {form.visible ? <EyeOff /> : <Eye />}</button>}
                </div>
                {register && field === 'password' && <div className={'strength level-' + score}>
                  <div className="meter-bars" role="meter" aria-label="密码强度" aria-valuemin={0} aria-valuemax={4} aria-valuenow={score}>
                    {rules.map((rule, i) => <div key={rule} className={'meter-seg' + (i < score ? ' on' : '')}><div className="meter-fill" /></div>)}</div>
                  <div className="meter-meta"><span>密码强度</span><strong>{!form.password ? '未输入' : !checks[0] ? '不足 10 位' : ['弱', '弱', '一般', '良好', '强'][score]}</strong></div>
                  <div className="meter-chips">{rules.map((rule, i) => <span className={'chip' + (checks[i] ? ' met' : '')} key={rule}>{rule}</span>)}</div>
                </div>}
              </div>)}
              <div className="stagger-item" style={{ '--i': visibleFields.length } as CSSProperties}>
                <button className={'btn-primary' + (health.offline ? ' offline-sync' : '')} type="submit" disabled={submitting}>
                  {health.offline ? '后端未连接 · 点此重试连接' : submitting ? '正在验证…' : register ? '创建账号并加入' : '进入评测工作台'}
                  <span className="keycap" aria-hidden="true">Enter ↵</span></button></div>
              {register && <p className="form-foot">注册后默认分配只读权限</p>}
            </form>
          </div>
        </div>
      </section>
    </main>
  </div>
}
