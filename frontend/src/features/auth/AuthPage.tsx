import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent, MouseEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, BookOpen, Eye, EyeOff } from 'lucide-react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import { AuthRequestError, authQuery, browserSessionRevision, getHealth, listProjects, loginUser, registerUser } from '@/api/client'
import { authEntryPath, authLocaleKey, defaultAuthLocale, loginPath, registerPath } from '@/app/authEntry'
import art from '../../../prototypes/login/office.png?url'
import approvedCss from '../../../prototypes/login/access.css?inline'
import '../../../prototypes/homepage/assets/typography.css'
import { clearInitialProjects, loadPortal, preloadPortal, storeInitialProjects } from '../portal/workspacePrefetch'
import { useBrowserSession } from './SessionAccess'
import { useSmokeTransition } from './SmokeTransition'
import { accessCopy } from './accessCopy'

const scopedCss = '@scope (.access-entry) {' + approvedCss
  .replaceAll(':root', ':scope')
  .replace(/\bhtml(?=\[lang|:lang)/g, ':scope')
  .replace(/(?<![-\w])body(?=\s*[{,])/g, ':scope')
  .replace(/(?:body)?(\[data-(?:variant|mode|state)(?:=[^\]]+)?\])/g, ':scope$1') + `
  .alternate .mode-link { color: var(--accent); font-weight: 600; }
  .alternate .mode-link:hover { text-decoration: underline; text-underline-offset: 4px; }
}`

const emailAtom = "[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+"
const dnsLabel = '[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?'
const workEmail = new RegExp('^' + emailAtom + '(?:\\.' + emailAtom + ')*@(?:' + dnsLabel + '\\.)+' + dnsLabel + '$')
const fields = ['name', 'account', 'password'] as const
type Field = typeof fields[number]
type ErrorKey = 'invalidName' | 'missingAccount' | 'invalidEmail' | 'missingPassword' | 'weakPassword'
type Failure = 'offline' | 'unauthorized' | 'emailInUse' | 'rejected' | 'missingSession' | 'confirmationFailed' | 'sessionChanged'

function returnPath(raw: string | null) {
  if (raw?.startsWith('/') && !raw.startsWith('//')) {
    try {
      const target = new URL(raw, window.location.origin)
      if (target.origin === window.location.origin && /^\/(?:portal(?:\/.*)?|)$/.test(target.pathname))
        return target.pathname + target.search + target.hash
    } catch {
      // Fall through to the default workbench entry.
    }
  }
}

function ReturnHome({ path }: { path: string }) {
  useEffect(() => { window.location.replace(path) }, [path])
  return null
}

function directOverviewHref(projectId: string, language: 'zh' | 'en') {
  return '/portal/projects/' + encodeURIComponent(projectId) + '/overview?lang=' + language
}

function readRememberedProject(userId: string) {
  try {
    return localStorage.getItem('kei:last-project:' + userId)
  } catch {
    return null
  }
}

export default function AuthPage() {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const { triggerLoginTransition } = useSmokeTransition()
  const entryPath = authEntryPath(pathname)
  const register = entryPath === registerPath
  const [params, setSearch] = useSearchParams()
  const requested = params.get('lang')
  const [initialLocale] = useState(defaultAuthLocale)
  const language = requested === 'zh' || requested === 'en' ? requested : initialLocale
  const locale = language === 'zh' ? 'zh-CN' : 'en'
  const copy = accessCopy[language]
  const target = returnPath(params.get('next'))
  const cache = useQueryClient()
  const { session, notifySessionChange } = useBrowserSession()
  const health = useQuery({
    queryKey: ['entry-health'],
    queryFn: ({ signal }) => getHealth(AbortSignal.any([signal, AbortSignal.timeout(5000)])),
  })

  const [form, setForm] = useState({ register, name: '', account: '', localAccount: '', password: '', visible: false })
  const [touched, setTouched] = useState<Partial<Record<Field, boolean>>>({})
  const [failure, setFailure] = useState<Failure>()
  const [submitting, setSubmitting] = useState(false)
  const [confirmation, setConfirmation] = useState<{ userId: string; confirmed: boolean }>()
  const [requiresSubmission, setRequiresSubmission] = useState(false)
  const inputs = useRef<Partial<Record<Field, HTMLInputElement | null>>>({})
  const modeMotion = useRef<Map<string, DOMRect> | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const busy = useRef(false)
  const transitioned = useRef(false)
  const locked = submitting || Boolean(confirmation)

  if (form.register !== register) {
    const localAccount = register && !workEmail.test(form.account.trim()) ? form.account : form.localAccount
    const account = register ? workEmail.test(form.account.trim()) ? form.account : '' : form.account || localAccount
    setForm({ ...form, register, account, localAccount, name: '', password: '', visible: false })
    setTouched({})
    if (!confirmation) setFailure(undefined)
  }

  const title = register ? copy.signUp : copy.signIn
  useLayoutEffect(() => { document.title = title + ' | KEI Fabric' }, [title])
  useEffect(() => {
    const previous = document.documentElement.lang
    document.documentElement.lang = locale
    try { if (requested) localStorage.setItem(authLocaleKey, language) } catch { /* The query retains the language. */ }
    return () => { document.documentElement.lang = previous }
  }, [language, locale, requested])
  useLayoutEffect(() => {
    const previous = modeMotion.current
    modeMotion.current = null
    if (!previous) return
    const target = register ? inputs.current.name : form.account ? inputs.current.password : inputs.current.account
    const focusTarget = matchMedia('(pointer: fine)').matches ? target : box.current?.querySelector<HTMLElement>('#heading')
    focusTarget?.focus({ preventScroll: true })
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    box.current?.querySelectorAll<HTMLElement>('[data-mode-motion]').forEach(node => {
      const first = previous.get(node.dataset.modeMotion!)
      const offset = first ? first.top - node.getBoundingClientRect().top : -12
      node.animate([{ transform: 'translateY(' + offset + 'px)', opacity: first ? 1 : 0 }, { transform: 'none', opacity: 1 }],
        { duration: 250, easing: 'cubic-bezier(.2,.8,.25,1)' })
    })
  }, [register, form.account])

  const passwordLength = Array.from(form.password).length
  const checks = [passwordLength >= 10, /[A-Z]/.test(form.password), /[0-9]/.test(form.password), /[^A-Za-z0-9]/.test(form.password)]
  const types = checks.slice(1).filter(Boolean).length
  const ready = checks[0] && types >= 2
  const hint = form.password ? [
    !checks[0] && copy.short(10 - passwordLength),
    types < 2 && copy.more(2 - types),
  ].filter(Boolean).join(' · ') || copy.ready : copy.guide
  const visibleFields = register ? fields : fields.slice(1)

  function inputError(field: Field): ErrorKey | undefined {
    const value = form[field].trim()
    if (field === 'name') {
      const length = Array.from(value).length
      if (length < 2 || length > 80 || value.includes('\0')) return 'invalidName'
    } else if (field === 'account') {
      if (!value) return register ? 'invalidEmail' : 'missingAccount'
      if (register && (value.length > 190 || value.split('@')[0].length > 64 || !workEmail.test(value))) return 'invalidEmail'
    } else if (!form.password) {
      return 'missingPassword'
    } else if (register && !ready) {
      return 'weakPassword'
    }
  }

  function focusError(field: Field) {
    const input = inputs.current[field]
    input?.focus()
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      input?.parentElement?.animate(
        [0, -6, 6, -4, 3, 0].map(x => ({ transform: 'translateX(' + x + 'px)' })),
        { duration: 340, easing: 'ease-in-out', id: 'code-shake' },
      )
    }
  }

  function switchMode(event: MouseEvent) {
    if (busy.current || confirmation) {
      event.preventDefault()
      return
    }
    if (event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    modeMotion.current = new Map(Array.from(box.current?.querySelectorAll<HTMLElement>('[data-mode-motion]') ?? [],
      node => [node.dataset.modeMotion!, node.getBoundingClientRect()]))
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy.current || authEntryPath(window.location.pathname) !== entryPath) return
    setFailure(undefined)
    let expectedUser = confirmation?.userId
    if (!expectedUser && health.isError) {
      void health.refetch()
      return
    }
    if (!expectedUser) {
      const invalid = visibleFields.find(field => inputError(field))
      setTouched(Object.fromEntries(visibleFields.map(field => [field, true])))
      if (invalid) {
        focusError(invalid)
        return
      }
    }

    busy.current = true
    setSubmitting(true)
    preloadPortal()
    try {
      if (!expectedUser) {
        const credentials = { email: form.account.trim(), password: form.password }
        const user = register ? await registerUser({ ...credentials, display_name: form.name.trim() }) : await loginUser(credentials)
        expectedUser = user.id
        setRequiresSubmission(true)
        setConfirmation({ userId: expectedUser, confirmed: false })
        setForm(current => ({ ...current, password: '', visible: false }))
        setTouched({})
        notifySessionChange()
      }
      await cache.cancelQueries({ queryKey: authQuery.queryKey })
      const updated = await cache.fetchQuery(authQuery)
      if (!updated.authenticated) {
        clearInitialProjects()
        setConfirmation(undefined)
        setFailure('missingSession')
      } else if (updated.user?.id === expectedUser) {
        const homeTarget = Boolean(target && new URL(target, window.location.origin).pathname === '/')
        if (homeTarget) {
          setConfirmation({ userId: expectedUser, confirmed: true })
          return
        }
        const revisionBefore = browserSessionRevision()
        const [, projects] = await Promise.all([
          loadPortal().catch(() => undefined),
          listProjects(AbortSignal.timeout(4000)).catch(() => undefined),
        ])
        const latest = cache.getQueryData<typeof updated>(authQuery.queryKey)
        const revisionAfter = browserSessionRevision()
        if (!latest?.authenticated || latest.user?.id !== expectedUser || revisionAfter !== revisionBefore) {
          clearInitialProjects()
          setFailure('sessionChanged')
          return
        }
        if (projects) storeInitialProjects(expectedUser, projects)
        const targetPath = target ? new URL(target, window.location.origin).pathname : undefined
        const explicitNonRootTarget = target && targetPath !== '/portal' && targetPath !== '/portal/'
        let destination = target ?? ('/portal' + (language === 'en' ? '?lang=en' : ''))
        if (!explicitNonRootTarget && projects) {
          const remembered = readRememberedProject(expectedUser)
          const direct = projects.length === 1
            ? projects[0]
            : projects.find(item => item.id === remembered)
          if (direct) destination = directOverviewHref(direct.id, language)
        }
        transitioned.current = true
        setConfirmation({ userId: expectedUser, confirmed: true })
        triggerLoginTransition(() => {
          void navigate(destination, { replace: true })
        })
      } else {
        clearInitialProjects()
        setFailure('sessionChanged')
      }
    } catch (error) {
      if (expectedUser) {
        setFailure('confirmationFailed')
      } else if (error instanceof AuthRequestError && error.code === 'EMAIL_ALREADY_REGISTERED') {
        setFailure('emailInUse')
        focusError('account')
      } else if (error instanceof AuthRequestError && error.status === 401) {
        setFailure('unauthorized')
        focusError('password')
      } else {
        setFailure(error instanceof AuthRequestError && error.status < 500 ? 'rejected' : 'offline')
      }
    } finally {
      busy.current = false
      setSubmitting(false)
    }
  }

  function togglePassword() {
    const input = inputs.current.password
    if (!input) return
    const selection = [input.selectionStart, input.selectionEnd] as const
    setForm(current => ({ ...current, visible: !current.visible }))
    requestAnimationFrame(() => {
      input.focus()
      if (selection[0] !== null && selection[1] !== null) input.setSelectionRange(...selection)
    })
  }

  const matchesSubmission = confirmation?.confirmed && confirmation.userId === session.data?.user?.id
  const changedAfterConfirmation = Boolean(confirmation?.confirmed && !matchesSubmission && session.isSuccess)
  const autoRedirectReady = Boolean(
    !transitioned.current && !submitting && session.isSuccess && session.data.authenticated && !session.isFetching &&
    (matchesSubmission || (!requiresSubmission && !confirmation)),
  )
  const autoHomeTarget = Boolean(autoRedirectReady && target && new URL(target, window.location.origin).pathname === '/')
  const autoPortalRedirect = Boolean(autoRedirectReady && !autoHomeTarget)
  const autoUserId = session.data?.user?.id
  const autoRedirectRunning = useRef(false)

  useEffect(() => {
    if (!autoPortalRedirect || !autoUserId || transitioned.current || autoRedirectRunning.current) return
    autoRedirectRunning.current = true
    let cancelled = false
    const revisionBefore = browserSessionRevision()
    void Promise.all([
      loadPortal().catch(() => undefined),
      listProjects(AbortSignal.timeout(4000)).catch(() => undefined),
    ]).then(([, projects]) => {
      autoRedirectRunning.current = false
      if (cancelled || transitioned.current) return
      const latest = cache.getQueryData<typeof session.data>(authQuery.queryKey)
      const revisionAfter = browserSessionRevision()
      if (!latest?.authenticated || latest.user?.id !== autoUserId || revisionAfter !== revisionBefore) {
        clearInitialProjects()
        return
      }
      if (projects) storeInitialProjects(autoUserId, projects)
      const targetPath = target ? new URL(target, window.location.origin).pathname : undefined
      const explicitNonRootTarget = target && targetPath !== '/portal' && targetPath !== '/portal/'
      let destination = target ?? ('/portal' + (language === 'en' ? '?lang=en' : ''))
      if (!explicitNonRootTarget && projects) {
        const remembered = readRememberedProject(autoUserId)
        const direct = projects.length === 1
          ? projects[0]
          : projects.find(item => item.id === remembered)
        if (direct) destination = directOverviewHref(direct.id, language)
      }
      transitioned.current = true
      triggerLoginTransition(() => {
        void navigate(destination, { replace: true })
      })
    })
    return () => {
      cancelled = true
      autoRedirectRunning.current = false
    }
  }, [autoPortalRedirect, autoUserId, cache, language, navigate, target, triggerLoginTransition])

  if (autoHomeTarget && target) {
    return <ReturnHome path={target} />
  }

  const home = '/?lang=' + language
  const labels = { name: copy.name, account: register ? copy.email : copy.account, password: register ? copy.newPassword : copy.password }
  const placeholders = { name: copy.nameHint, account: register ? 'you@example.com' : copy.accountHint, password: copy.passwordHint }
  const offline = health.isError && !confirmation
  const fieldFailure = failure === 'emailInUse' ? 'account' : failure === 'unauthorized' ? 'password' : undefined
  const notice = changedAfterConfirmation ? copy.sessionChanged : failure && !fieldFailure ? copy[failure]
    : offline ? copy.offline : undefined

  return <div className="access-entry" data-variant="b" data-mode={register ? 'register' : 'login'} lang={locale}>
    <style>{scopedCss}</style>
    <header>
      <a className="back" href={home}><ArrowRight aria-hidden="true" /><span>{copy.home}</span></a>
      <div className="locales" role="group" aria-label="语言 / Language">
        {(['en', 'zh'] as const).map(value => <button key={value} type="button" lang={value === 'zh' ? 'zh-CN' : value}
          aria-pressed={language === value} onMouseDown={event => {
            if (document.activeElement instanceof HTMLInputElement) event.preventDefault()
          }} onClick={() => {
            const next = new URLSearchParams(params)
            next.set('lang', value)
            setSearch(next, { replace: true })
          }}>{value === 'en' ? 'EN' : '中文'}</button>)}
      </div>
    </header>
    <main>
      <picture aria-hidden="true"><img id="art" src={art} alt="" fetchPriority="high" /></picture>
      <section aria-labelledby="heading">
        <div className="box" ref={box}>
          <div className="veil" aria-hidden="true" />
          <div className="top" data-mode-motion="title">
            <a className="brand" href={home}><i aria-hidden="true" /><span><b>KEI</b> Fabric</span></a>
            <h1 id="heading" tabIndex={-1}>{title}</h1>
          </div>
          <form noValidate onSubmit={event => void submit(event)} aria-busy={submitting}>
            {visibleFields.map(field => {
              const invalid = touched[field] ? inputError(field) : undefined
              const error = failure && field === fieldFailure ? copy[failure] : invalid ? copy[invalid] : undefined
              const errorId = field + '-error'
              return <div className="field" data-invalid={error ? '' : undefined} data-mode-motion={field} key={field}>
                <label htmlFor={field}>{labels[field]}</label>
                <div className="input">
                  <input id={field} value={form[field]} required readOnly={locked} placeholder={placeholders[field]} spellCheck={false}
                    maxLength={field === 'name' ? 80 : undefined}
                    autoCapitalize={field === 'name' ? 'words' : 'none'}
                    aria-invalid={Boolean(error)} aria-describedby={field === 'password' && register ? errorId + ' guide' : errorId}
                    autoComplete={field === 'password' ? register ? 'new-password' : 'current-password'
                      : field === 'name' ? 'name' : register ? 'email' : 'username'}
                    type={field === 'password' && !form.visible ? 'password' : field === 'account' && register ? 'email' : 'text'}
                    ref={node => { inputs.current[field] = node }}
                    onFocus={() => preloadPortal()}
                    onKeyDown={event => {
                      if (field !== 'password' && event.key === 'Tab' && event.currentTarget.value) {
                        setTouched(current => ({ ...current, [field]: true }))
                      }
                    }}
                    onChange={event => {
                      const value = event.target.value
                      setForm(current => ({ ...current, [field]: value }))
                      setFailure(undefined)
                    }} />
                  {field === 'password' && <button id="eye" type="button" disabled={locked} aria-pressed={form.visible}
                    aria-label={form.visible ? copy.hide : copy.show} onClick={togglePassword}>
                    {form.visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                  </button>}
                </div>
                <div id={errorId} className="error" role={error ? 'alert' : undefined}>{error}</div>
                {field === 'password' && register && <div id="guide" data-ready={ready ? '' : undefined}>
                  <div className="meter" role="meter" aria-label={copy.strength} aria-valuemin={0} aria-valuemax={4} aria-valuenow={checks.filter(Boolean).length}>
                    {checks.map((met, index) => <i key={copy.requirements[index]} className={met ? 'met meter-seg on' : 'meter-seg'} />)}
                  </div>
                  <div className="rules">{copy.requirements.map((rule, index) => <span className={checks[index] ? 'met' : undefined} key={rule}>{rule}</span>)}</div>
                  <div id="hint" role="status">{hint}</div>
                </div>}
              </div>
            })}
            {notice && <div id="notice" role="alert">{notice}</div>}
            <button type="submit" id="submit" disabled={submitting || (!confirmation && health.isFetching)}>
              <span>{submitting || (!confirmation && health.isFetching) ? copy.checking : confirmation ? copy.retryConfirmation
                : offline ? copy.retry : register ? copy.create : copy.login}</span>
              <ArrowRight aria-hidden="true" />
            </button>
            {(failure === 'sessionChanged' || changedAfterConfirmation) && <button type="button" className="mode-link"
              onClick={() => { setConfirmation(undefined); setFailure(undefined); inputs.current.account?.focus() }}>
              {copy.editCredentials}
            </button>}
          </form>
          <p className="alternate"><span>{register ? copy.hasAccount : copy.newHere}</span>
            <Link className="mode-link" to={(register ? loginPath : registerPath) + search} aria-disabled={locked || undefined} onClick={switchMode}>
              {register ? copy.returnToLogin : copy.join}
            </Link>
          </p>
          <Link className="sample" to={'/portal/finance/quality?lang=' + language}>
            <BookOpen aria-hidden="true" /><span>{copy.sample}</span><ArrowRight aria-hidden="true" />
          </Link>
        </div>
      </section>
    </main>
  </div>
}
