export const loginPath = '/login'
export const registerPath = '/register'
export const authLocaleKey = 'hear.prototype.locale'

export function authEntryPath(pathname: string): typeof loginPath | typeof registerPath | undefined {
  const segment = /^\/([^/]+)\/?$/.exec(pathname)?.[1]
  if (!segment) return
  try {
    const name = decodeURIComponent(segment).toLowerCase()
    if (name === 'login') return loginPath
    if (name === 'register') return registerPath
  } catch { /* An invalid escape is not an authentication entry. */ }
}

export function defaultAuthLocale(): 'en' | 'zh' {
  try { return localStorage.getItem(authLocaleKey) === 'en' ? 'en' : 'zh' }
  catch { return 'zh' }
}
