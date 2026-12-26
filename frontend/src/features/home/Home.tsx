import page from '../../../prototypes/homepage/index.html?raw'
import lenisUrl from '../../../prototypes/homepage/assets/lenis-1.3.30.min.js?url'
import '../../../prototypes/homepage/assets/typography.css'
import '../../../prototypes/homepage/site.css'
import '../../../prototypes/homepage/hear-motion.css'
import '../../../prototypes/homepage/fidelity.css'
import '../../../prototypes/homepage/chapters.css'
import '../../../prototypes/homepage/narrative-detail.css'
import '../../../prototypes/homepage/reading.css'
import '../../../prototypes/homepage/evaluation.css'
import { homeMedia } from './media'

const oldAnchors = {
  top: 'hero', reel: 'roles', intro: 'use-cases', vault: 'studio',
  library: 'agents', plans: 'security', deck: 'contact',
}

export async function mountHome() {
  // The approved public page owns its document and uses native links into the app.
  const template = new DOMParser().parseFromString(page, 'text/html')
  document.title = template.title
  document.documentElement.lang = template.documentElement.lang
  for (const meta of template.head.querySelectorAll('meta[name="theme-color"], meta[name="description"]')) {
    document.head.append(meta)
  }
  for (const element of template.body.querySelectorAll('[src], [poster]')) {
    for (const attribute of ['src', 'poster']) {
      const path = element.getAttribute(attribute)
      if (path?.startsWith('home/')) element.setAttribute(attribute, homeMedia(path))
    }
  }

  const signIn = template.querySelector<HTMLAnchorElement>('.header-sign-in')!
  const signUp = template.querySelector<HTMLAnchorElement>('.header-demo')!
  const sample = template.createElement('a')
  sample.className = 'text-link'
  template.querySelector('.case-evidence')?.append(sample)

  function updateLinks(language: string) {
    const search = '?lang=' + language
    signIn.href = '/login' + search
    signUp.href = '/register' + search
    sample.href = '/portal/finance/quality' + search
    sample.textContent = language === 'zh' ? '打开工作台只读示例' : 'Open the read-only workspace example'
  }
  const requested = new URLSearchParams(location.search).get('lang')
  updateLinks(requested === 'zh' ? 'zh' : 'en')
  document.querySelector('#root')!.replaceWith(...template.body.childNodes)
  document.addEventListener('hear:locale', () => updateLinks(document.documentElement.dataset.locale ?? 'en'))

  // Lenis is the approved classic distribution. Keep its original script semantics.
  await new Promise<void>(resolve => {
    const script = document.createElement('script')
    script.src = lenisUrl
    script.onload = () => resolve()
    script.onerror = () => resolve()
    document.head.append(script)
  })
  await import('../../../prototypes/homepage/site.js')
  await import('../../../prototypes/homepage/hear-motion.js')
  await import('../../../prototypes/homepage/narrative-detail.js')

  function revealAnchor() {
    const anchor = location.hash.slice(1)
    const section = oldAnchors[anchor as keyof typeof oldAnchors]
    if (section) document.getElementById(section)?.scrollIntoView({ behavior: 'instant' })
  }
  window.addEventListener('hashchange', revealAnchor)
  if (location.hash) {
    requestAnimationFrame(() => {
      const anchor = location.hash.slice(1)
      if (Object.hasOwn(oldAnchors, anchor)) revealAnchor()
      else document.getElementById(anchor)?.scrollIntoView({ behavior: 'instant' })
    })
  }
}
