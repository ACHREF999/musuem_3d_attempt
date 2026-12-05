/*
 * "curl-moi ça": the museum's curl server lives at its own address (MUSEUM_HOST) and answers in
 * plain text with ANSI colours. That server sends no CORS headers, so the in-game terminal reaches
 * it through a same-origin proxy: `/api/curl/<path>?<query>` → `https://MUSEUM_HOST/<path>?<query>`
 *   - production: a rewrite in vercel.json,
 *   - `npm run dev` / `npm run preview`: the proxy in vite.config.ts.
 */

/** The museum's curl server (what visitors type, in the game and in their real terminal). */
export const MUSEUM_HOST = 'musee-futurs-oublies.vercel.app'
export const CURL_COMMAND = `curl -sL ${MUSEUM_HOST}`
/** Same-origin prefix proxied to MUSEUM_HOST. */
export const CURL_PROXY = '/api/curl'

export interface CurlResult {
  ok: boolean
  status: number
  statusText: string
  contentType: string
  body: string
}

/** Sends a request to the museum's curl server through the proxy. Throws on network failure. */
export async function curlRequest(
  url: URL,
  { method = 'GET', data }: { method?: string; data?: string },
): Promise<CurlResult> {
  const res = await fetch(CURL_PROXY + url.pathname + url.search, {
    method,
    cache: 'no-store',
    headers: data !== undefined ? { 'content-type': 'application/x-www-form-urlencoded' } : undefined,
    body: data,
  })
  const contentType = res.headers.get('content-type') ?? ''
  // if the proxy is missing, the static host answers with the web app itself: that is not the museum
  if (contentType.startsWith('text/html')) throw new Error('proxy unavailable')
  return {
    ok: res.ok,
    status: res.status,
    statusText: res.statusText,
    contentType,
    body: method === 'HEAD' ? '' : await res.text(),
  }
}

/* ------------------------------------------------------------------ ANSI colours */

export interface Segment {
  text: string
  /** CSS classes for the active SGR attributes ('' = default) */
  cls: string
}

const FG: Record<number, string> = {
  30: 'text-slate-500',
  31: 'text-rose-400',
  32: 'text-emerald-300',
  33: 'text-amber-300',
  34: 'text-sky-400',
  35: 'text-fuchsia-300',
  36: 'text-cyan-300',
  37: 'text-slate-100',
  90: 'text-slate-500',
  91: 'text-rose-300',
  92: 'text-emerald-200',
  93: 'text-amber-200',
  94: 'text-sky-300',
  95: 'text-fuchsia-200',
  96: 'text-cyan-200',
  97: 'text-white',
}

/**
 * Splits terminal output into styled segments. Handles the SGR codes the server uses
 * (reset, bold, dim, italic, underline, foreground colours); any other escape sequence is dropped.
 */
export function parseAnsi(input: string): Segment[] {
  const out: Segment[] = []
  let fg = ''
  let bold = false
  let dim = false
  let italic = false
  let underline = false
  const cls = () =>
    [fg, bold && 'font-bold', dim && 'opacity-60', italic && 'italic', underline && 'underline'].filter(Boolean).join(' ')
  const push = (text: string) => {
    if (!text) return
    const c = cls()
    const last = out[out.length - 1]
    if (last && last.cls === c) last.text += text
    else out.push({ text, cls: c })
  }
  // eslint-disable-next-line no-control-regex
  const re = /\x1b\[([0-9;]*)([A-Za-z])|\x1b[^[]/g
  let at = 0
  for (let m = re.exec(input); m; m = re.exec(input)) {
    push(input.slice(at, m.index))
    at = re.lastIndex
    if (m[2] !== 'm') continue // cursor moves, clears… mean nothing in a log
    for (const code of (m[1] || '0').split(';').map(Number)) {
      if (code === 0) [fg, bold, dim, italic, underline] = ['', false, false, false, false]
      else if (code === 1) bold = true
      else if (code === 2) dim = true
      else if (code === 3) italic = true
      else if (code === 4) underline = true
      else if (code === 22) bold = dim = false
      else if (code === 23) italic = false
      else if (code === 24) underline = false
      else if (code === 39) fg = ''
      else if (FG[code]) fg = FG[code]
    }
  }
  push(input.slice(at))
  return out
}

/** The first `n` visible characters of a list of segments (for the typing effect). */
export function sliceSegments(segments: Segment[], n: number): Segment[] {
  const out: Segment[] = []
  let left = n
  for (const s of segments) {
    if (left <= 0) break
    out.push(s.text.length <= left ? s : { ...s, text: s.text.slice(0, left) })
    left -= s.text.length
  }
  return out
}

export const visibleLength = (segments: Segment[]) => segments.reduce((n, s) => n + s.text.length, 0)
