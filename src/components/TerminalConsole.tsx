/*
 * The Archive Terminal: a small shell whose `curl` really talks to the museum's curl server
 * (MUSEUM_HOST, reached through the same-origin proxy — see src/lib/curl.ts). The first reply
 * received from it brings the transmission from 2046 and the key "The message".
 * Rendered on the 3D monitor (wide screens) or inside a panel (2D / phones).
 */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { TERMINAL_MESSAGE, TERMINAL_UI } from '../data/story'
import { useMotionOff } from '../hooks/useMotionOff'
import { CURL_COMMAND, MUSEUM_HOST, curlRequest, parseAnsi, sliceSegments, visibleLength, type Segment } from '../lib/curl'
import { copyText } from '../lib/share'
import { useT } from '../i18n'
import { useMuseumStore } from '../store/useMuseumStore'
import { useUiStore } from '../store/useUiStore'

type Kind = 'in' | 'out' | 'err' | 'sys' | 'ok' | 'server'
interface Line {
  id: number
  kind: Kind
  segs: Segment[]
  /** visible characters while the terminal is still "typing" it (undefined = all) */
  shown?: number
}

const PROMPT = 'visitor@2026:~$'
const COMMANDS = ['curl', 'help', 'clear', 'whoami', 'exit']
/** curl options followed by a value that this terminal does not use */
const SKIP_VALUE = new Set(['-o', '-H', '-A', '-u', '-e', '-m', '--output', '--header', '--user-agent', '--user', '--referer', '--max-time', '--connect-timeout'])
const DATA_FLAGS = new Set(['-d', '--data', '--data-raw', '--data-binary', '--data-urlencode'])

/** Splits a command line, keeping quoted parts together (a lone "\" continuation is ignored). */
function tokenize(line: string): string[] {
  return [...line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]).filter((tok) => tok !== '\\')
}

interface CurlArgs {
  target?: string
  method?: string
  data: string[]
  include: boolean
  head: boolean
  help: boolean
}

function parseCurl(args: string[]): CurlArgs {
  const r: CurlArgs = { data: [], include: false, head: false, help: false }
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '-X' || a === '--request') r.method = args[++i]
    else if (/^-X\w+$/.test(a)) r.method = a.slice(2)
    else if (DATA_FLAGS.has(a)) r.data.push(args[++i] ?? '')
    else if (/^-d.+/.test(a)) r.data.push(a.slice(2))
    else if (a === '-h' || a === '--help') r.help = true
    else if (a === '--include') r.include = true
    else if (a === '--head') r.head = true
    else if (SKIP_VALUE.has(a)) i++
    else if (/^-[a-zA-Z]+$/.test(a)) {
      // bundled short flags such as -sL, -sLi, -I
      if (a.includes('i')) r.include = true
      if (a.includes('I')) r.head = true
    } else if (!a.startsWith('-') && !r.target) r.target = a
  }
  return r
}

let nextId = 0
const plain = (text: string): Segment[] => [{ text, cls: '' }]
const line = (kind: Kind, text: string): Line => ({ id: nextId++, kind, segs: plain(text) })

const COLOR: Record<Kind, string> = {
  in: 'text-emerald-100',
  out: 'text-emerald-300',
  server: 'text-emerald-200',
  err: 'text-amber-300',
  sys: 'text-emerald-500',
  ok: 'text-cyan-300',
}

export function TerminalConsole({ variant, onExit }: { variant: 'screen' | 'panel'; onExit: () => void }) {
  const t = useT()
  const lang = useMuseumStore((s) => s.language)
  const announce = useUiStore((s) => s.announce)
  const off = useMotionOff()
  const [lines, setLines] = useState<Line[]>(() => [line('sys', TERMINAL_UI.boot[lang])])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const history = useRef<string[]>([])
  const histPos = useRef(-1)
  const inputRef = useRef<HTMLInputElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  /** output still being "typed" by the terminal, and a way to finish it at once */
  const typing = useRef<{ skip: () => void } | null>(null)

  const print = (...more: Line[]) => setLines((ls) => [...ls, ...more])

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight })
  }, [lines])

  useEffect(() => () => typing.current?.skip(), [])

  /** Prints output progressively, like an old modem (about a second at most; instant when motion is off). */
  const typeOut = (kind: Kind, segs: Segment[]) =>
    new Promise<void>((resolve) => {
      const total = visibleLength(segs)
      if (off || !total) {
        print({ id: nextId++, kind, segs })
        resolve()
        return
      }
      const entry: Line = { id: nextId++, kind, segs, shown: 0 }
      print(entry)
      const step = Math.max(9, Math.ceil(total / 60))
      let shown = 0
      let timer = 0
      const show = (n?: number) => setLines((ls) => ls.map((l) => (l.id === entry.id ? { ...l, shown: n } : l)))
      const finish = () => {
        window.clearInterval(timer)
        typing.current = null
        show(undefined)
        resolve()
      }
      typing.current = { skip: finish }
      timer = window.setInterval(() => {
        shown += step
        if (shown >= total) finish()
        else show(shown)
      }, 16)
    })

  const curl = async (args: string[]) => {
    const a = parseCurl(args)
    if (a.help || !a.target) {
      print(line('err', TERMINAL_UI.curlUsage[lang] + CURL_COMMAND))
      return
    }
    let url: URL
    try {
      url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(a.target) ? a.target : 'http://' + a.target)
    } catch {
      print(line('err', 'curl: (3) URL rejected: Malformed input to a URL function'))
      return
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      print(line('err', `curl: (1) Protocol "${url.protocol.replace(':', '')}" not supported`))
      return
    }
    if (url.hostname.toLowerCase().replace(/^www\./, '') !== MUSEUM_HOST) {
      print(line('err', TERMINAL_UI.curlNoHost(url.hostname)[lang]))
      return
    }
    // the visitor's language, unless the address already chooses one
    if (!url.searchParams.has('lang') && !/^\/(en|fr)(\/|$)/.test(url.pathname)) url.searchParams.set('lang', lang)
    const method = (a.method ?? (a.head ? 'HEAD' : a.data.length ? 'POST' : 'GET')).toUpperCase()

    const pending = line('sys', TERMINAL_UI.connecting[lang])
    print(pending)
    let res
    try {
      res = await curlRequest(url, { method, data: a.data.length ? a.data.join('&') : undefined })
    } catch {
      setLines((ls) => ls.filter((l) => l.id !== pending.id))
      print(line('err', `curl: (7) Failed to connect to ${url.hostname} port 443: Couldn't connect to server`))
      return
    }
    setLines((ls) => ls.filter((l) => l.id !== pending.id))
    if (a.include || a.head) print(line('sys', `HTTP/2 ${res.status}\ncontent-type: ${res.contentType}`))
    if (res.body) await typeOut('server', parseAnsi(res.body))

    // the first answer from the museum carries the transmission from 2046
    if (res.ok && method === 'GET' && !useMuseumStore.getState().missions.message) {
      await typeOut('ok', plain(`\n${TERMINAL_UI.transmission[lang]}\n\n${TERMINAL_MESSAGE[lang]}\n`))
      if (useMuseumStore.getState().completeMission('message')) {
        print(line('ok', TERMINAL_UI.received[lang]))
        announce(TERMINAL_UI.received[lang])
      }
    }
  }

  const run = async (raw: string) => {
    const cmdLine = raw.trim()
    print(line('in', `${PROMPT} ${raw}`))
    if (!cmdLine) return
    history.current.push(cmdLine)
    histPos.current = -1
    const [cmd, ...args] = tokenize(cmdLine)
    switch (cmd.toLowerCase()) {
      case 'help':
        print(line('out', TERMINAL_UI.help[lang]))
        break
      case 'clear':
      case 'cls':
        setLines([])
        break
      case 'whoami':
        print(line('out', TERMINAL_UI.whoami[lang]))
        break
      case 'exit':
      case 'logout':
        onExit()
        break
      case 'curl':
      case 'curl.exe':
        setBusy(true)
        try {
          await curl(args)
        } finally {
          setBusy(false)
          inputRef.current?.focus({ preventScroll: true })
        }
        break
      default:
        print(line('err', TERMINAL_UI.notFound(cmd)[lang]))
    }
  }

  const submit = (text: string) => {
    if (busy) return
    setInput('')
    void run(text)
  }

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (typing.current && e.key !== 'Escape') typing.current.skip()
    if (e.key === 'Enter') {
      e.preventDefault()
      submit(input)
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const h = history.current
      if (!h.length) return
      e.preventDefault()
      let p = histPos.current === -1 ? h.length : histPos.current
      p = Math.max(0, Math.min(h.length, p + (e.key === 'ArrowUp' ? -1 : 1)))
      histPos.current = p === h.length ? -1 : p
      setInput(p === h.length ? '' : h[p])
    } else if (e.key === 'Tab' && input && !e.shiftKey) {
      // complete a command, or the museum's address after "curl "
      const options = [...COMMANDS, CURL_COMMAND].filter((c) => c.startsWith(input) && c !== input)
      if (options.length) {
        e.preventDefault()
        setInput(options.sort((a, b) => a.length - b.length)[0])
      }
    } else if (e.key.toLowerCase() === 'l' && e.ctrlKey) {
      e.preventDefault()
      setLines([])
    }
  }

  const copy = async () => {
    const ok = await copyText(CURL_COMMAND)
    setCopied(ok)
    announce(ok ? t.copied : t.linkFailed, true)
    if (ok) window.setTimeout(() => setCopied(false), 2000)
  }

  const screen = variant === 'screen'
  return (
    <div
      className={`flex h-full flex-col font-mono ${screen ? 'text-[18px] leading-[1.3]' : 'text-[12px] leading-snug'}`}
      onMouseUp={() => {
        // click anywhere to type (but keep text selection possible)
        if (!window.getSelection()?.toString()) inputRef.current?.focus({ preventScroll: true })
      }}
    >
      <div
        ref={scroller}
        role="log"
        aria-live="polite"
        aria-label={TERMINAL_UI.label[lang]}
        className={`min-h-0 flex-1 overflow-y-auto ${screen ? 'pr-2' : 'max-h-[46svh] min-h-[16rem]'}`}
      >
        {lines.map((l) => (
          <pre
            key={l.id}
            // the server draws 80-column art: keep it intact (scroll sideways on narrow panels)
            className={`m-0 font-mono ${l.kind === 'server' ? 'overflow-x-auto whitespace-pre' : 'break-words whitespace-pre-wrap'} ${COLOR[l.kind]}`}
          >
            {(l.shown === undefined ? l.segs : sliceSegments(l.segs, l.shown)).map((sg, i) => (
              <span key={i} className={sg.cls || undefined}>
                {sg.text}
              </span>
            ))}
          </pre>
        ))}
        <div className="flex items-baseline gap-[0.6ch] text-emerald-100">
          <label htmlFor="terminal-input" className="shrink-0 text-emerald-400">
            <span aria-hidden="true">{PROMPT}</span>
            <span className="sr-only">{TERMINAL_UI.inputLabel[lang]}</span>
          </label>
          <input
            id="terminal-input"
            ref={inputRef}
            data-terminal-input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKey}
            readOnly={busy}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="send"
            // the blinking caret shows focus; the global focus ring would look like a glitch on the CRT
            style={{ outline: 'none' }}
            className="min-w-0 flex-1 border-0 bg-transparent p-0 font-mono text-emerald-100 caret-emerald-300"
          />
        </div>
      </div>
      <div className={`mt-3 flex flex-wrap items-center gap-2 border-t border-emerald-400/25 pt-3 ${screen ? 'text-[17px]' : 'text-xs'}`}>
        <button
          type="button"
          onClick={() => submit(CURL_COMMAND)}
          disabled={busy}
          className="rounded border border-emerald-300/60 px-3 py-1 text-emerald-200 hover:bg-emerald-300/15 disabled:opacity-50"
        >
          ▶ {TERMINAL_UI.run[lang]}
        </button>
        <button
          type="button"
          onClick={copy}
          title={CURL_COMMAND}
          className="rounded border border-emerald-300/40 px-3 py-1 text-emerald-300 hover:bg-emerald-300/15"
        >
          📋 {copied ? t.copied : TERMINAL_UI.copyReal[lang]}
        </button>
        <button type="button" onClick={onExit} className="ml-auto rounded border border-emerald-300/40 px-3 py-1 text-emerald-300 hover:bg-emerald-300/15">
          ✕ {t.closePanel}
        </button>
      </div>
    </div>
  )
}
