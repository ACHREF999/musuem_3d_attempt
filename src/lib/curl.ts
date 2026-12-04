/*
 * "curl-moi ça": what the museum answers to a command-line client.
 *
 * Pure (no DOM, no React): it is used by
 *  - the Vercel routing middleware (`/middleware.ts`) for real `curl` requests,
 *  - the Vite dev/preview server (`vite.config.ts`), so `curl localhost:5173` works too,
 *  - the in-game terminal, as an offline fallback when the endpoint cannot be reached.
 *
 * Every line fits in 80 columns (or the `cols` asked for, 40–80) and is plain ASCII-friendly.
 */
import { TERMINAL_MESSAGE } from '../data/story'
import type { Lang } from '../types'

/** The public address the terminal (and the real curl) talks to. */
export const MUSEUM_HOST = 'musee-futurs-oublies.vercel.app'
export const CURL_COMMAND = `curl -sL ${MUSEUM_HOST}`
/** Endpoint the in-game terminal fetches (any user agent). */
export const CURL_API = '/api/curl'

/** Output width: 80 columns for a real terminal; the in-game terminal may ask for fewer (40 minimum). */
export const MAX_COLS = 80
export const MIN_COLS = 40
const clampCols = (n: number) => (Number.isFinite(n) ? Math.max(MIN_COLS, Math.min(MAX_COLS, Math.floor(n))) : MAX_COLS)

/** Typographic characters that some terminals (Windows cmd…) mangle. */
const ascii = (s: string) =>
  s
    .replace(/[‘’]/g, "'")
    .replace(/[“”«»]/g, '"')
    .replace(/[—–]/g, '--')
    .replace(/…/g, '...')
    .replace(/ /g, ' ')

/** Wraps text to `width` columns (words longer than a line are cut). */
function wrap(text: string, width: number): string[] {
  const out: string[] = []
  for (const para of text.split('\n')) {
    if (!para.trim()) {
      out.push('')
      continue
    }
    let line = ''
    for (const word of para.split(/\s+/)) {
      if (!line) line = word
      else if (line.length + 1 + word.length <= width) line += ' ' + word
      else {
        out.push(line)
        line = word
      }
      while (line.length > width) {
        out.push(line.slice(0, width))
        line = line.slice(width)
      }
    }
    out.push(line)
  }
  return out
}

const TXT = {
  title: { fr: 'MUSEE DES FUTURS OUBLIES', en: 'THE MUSEUM OF FORGOTTEN FUTURES' },
  link: { fr: 'liaison 2046 -> 2026  ::  signal faible', en: 'link 2046 -> 2026  ::  weak signal' },
  visit: { fr: 'Le musee, en entier :', en: 'The whole museum:' },
  paths: { fr: 'Autres chemins :', en: 'Other paths:' },
  helpLine: { fr: 'ce texte', en: 'this text' },
  msgLine: { fr: 'le message de 2046', en: 'the message from 2046' },
  frLine: { fr: 'en francais', en: 'in French' },
  lost: { fr: '404 -- cette annee est perdue.', en: '404 -- this year is lost.' },
  lostHint: { fr: 'Rien ne repond ici. Essaie :', en: 'Nothing answers here. Try:' },
} satisfies Record<string, Record<Lang, string>>

/** Builds one page at a given width. */
function page(lang: Lang, cols: number, body: (indent: (text: string) => string[]) => string[]): string {
  const inner = cols - 4
  const rule = '+' + '-'.repeat(cols - 2) + '+'
  const center = (text: string) =>
    wrap(text, inner).map((t) => '| ' + (' '.repeat(Math.max(0, Math.floor((inner - t.length) / 2))) + t).padEnd(inner) + ' |')
  /** a paragraph indented by two spaces (blank lines stay empty) */
  const indent = (text: string) => wrap(ascii(text), cols - 2).map((l) => (l ? '  ' + l : ''))
  return [rule, ...center(TXT.title[lang]), ...center(TXT.link[lang]), rule, '', ...body(indent), ''].join('\n')
}

/** The message from 2046 (the memory key "The message"). */
const messagePage = (lang: Lang, cols: number) =>
  page(lang, cols, (indent) => [
    ...indent(TERMINAL_MESSAGE[lang]),
    '',
    // a URL must never be cut: drop the scheme when the line is too narrow for it
    ...indent(`${TXT.visit[lang]} ${cols - 2 >= MUSEUM_HOST.length + 8 ? 'https://' : ''}${MUSEUM_HOST}`),
    ...indent(`${TXT.paths[lang]} /help`),
  ])

const helpPage = (lang: Lang, cols: number) =>
  page(lang, cols, (indent) =>
    [
      [`curl -sL ${MUSEUM_HOST}`, TXT.msgLine[lang]],
      [`curl -sL ${MUSEUM_HOST}/help`, TXT.helpLine[lang]],
      [`curl -sL "${MUSEUM_HOST}/?lang=fr"`, TXT.frLine[lang]],
    ].flatMap(([cmd, note]) =>
      // command and comment side by side when they fit, otherwise the comment goes first
      cols >= 54 + note.length + 4 ? [`  ${cmd}`.padEnd(54) + `# ${note}`] : [...indent(`# ${note}`), ...indent(cmd)],
    ),
  )

const lostPage = (lang: Lang, cols: number, path: string) =>
  page(lang, cols, (indent) => [
    ...indent(`${TXT.lost[lang]}  (${path.slice(0, 40)})`),
    '',
    ...indent(`${TXT.lostHint[lang]} curl -sL ${MUSEUM_HOST}`),
  ])

export interface CurlReply {
  status: number
  body: string
}

/** The text served for a path ("/", "/help", anything else is a lost year), `cols` wide (40–80). */
export function renderCurl(path: string, lang: Lang = 'en', cols: number = MAX_COLS): CurlReply {
  const w = clampCols(cols)
  const p = ('/' + path.replace(/^\/+/, '')).replace(/\/+$/, '') || '/'
  if (p === '/' || p === '/message') return { status: 200, body: messagePage(lang, w) }
  if (p === '/help') return { status: 200, body: helpPage(lang, w) }
  return { status: 404, body: lostPage(lang, w, p) }
}

/** User agents that get the text version of the site instead of the web app. */
const CLI_AGENT = /\b(curl|wget|httpie|xh|powershell|libfetch|aria2)\b/i

export const isCliAgent = (userAgent: string | null | undefined) => CLI_AGENT.test(userAgent ?? '')

const pickLang = (url: URL): Lang => (url.searchParams.get('lang') === 'fr' ? 'fr' : 'en')

/**
 * Decides whether a request is for the terminal, and what to answer. Returns null to let the
 * web app handle it.
 *  - `/api/curl?path=/help&lang=en&cols=60` — always text (used by the in-game terminal),
 *  - any page path requested by curl / wget / HTTPie / PowerShell — text,
 *  - everything else — null (the SPA).
 */
export function handleCliRequest(url: URL, userAgent: string | null | undefined): CurlReply | null {
  if (url.pathname === CURL_API || url.pathname === CURL_API + '/') {
    return renderCurl(url.searchParams.get('path') ?? '/', pickLang(url), Number(url.searchParams.get('cols') ?? MAX_COLS))
  }
  if (url.pathname.startsWith('/assets/') || /\.[a-z0-9]+$/i.test(url.pathname)) return null
  if (!isCliAgent(userAgent)) return null
  return renderCurl(url.pathname, pickLang(url), Number(url.searchParams.get('cols') ?? MAX_COLS))
}

export const CLI_HEADERS = {
  'content-type': 'text/plain; charset=utf-8',
  'cache-control': 'no-store',
  vary: 'User-Agent',
  'access-control-allow-origin': '*',
} as const
