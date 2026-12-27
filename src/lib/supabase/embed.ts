import type { CookieOptionsWithName } from '@supabase/ssr'

// Sesión propia para cuando Money Flow se abre dentro de la app de Typis (iframe).
// Los navegadores no mandan la cookie normal (SameSite=Lax) dentro de otro sitio, así que ahí
// se usa otra, "partitioned": solo existe dentro de Typis y no toca la sesión de la app normal.
export const EMBED_COOKIE = 'mf-typis'

export const embedCookieOptions: CookieOptionsWithName = {
  name: EMBED_COOKIE,
  path: '/',
  sameSite: 'none',
  secure: true,
  partitioned: true,
}

/** En el navegador: ¿la página está abierta dentro de otra? */
export function isEmbedded() {
  return typeof window !== 'undefined' && window.self !== window.top
}

/** En el servidor: la cookie de Typis solo llega cuando la app está abierta ahí dentro. */
export function serverCookieOptions(cookies: { name: string }[]) {
  return cookies.some(c => c.name.startsWith(EMBED_COOKIE)) ? embedCookieOptions : undefined
}
