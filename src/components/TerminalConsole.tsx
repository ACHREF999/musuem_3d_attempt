/*
 * The Archive Terminal: a small shell whose `curl` really talks to the museum's curl endpoint
 * (`/api/curl`, see src/lib/curl.ts). Receiving the message from 2046 gives the key "The message".
 * Rendered on the 3D monitor (wide screens) or inside a panel (2D / phones).
 */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { TERMINAL_UI } from '../data/story'
import { useMotionOff } from '../hooks/useMotionOff'
import { CURL_API, CURL_COMMAND, MAX_COLS, MUSEUM_HOST, renderCurl, type CurlReply } from '../lib/curl'
import { copyText } from '../lib/share'
import { useT } from '../i18n'
import { useMuseumStore } from '../store/useMuseumStore'
import { useUiStore } from '../store/useUiStore'
import type { Lang } from '../types'

type Kind = 'in' | 'out' | 'err' | 'sys' | 'ok'
interface Line {
  id: number
  kind: Kind
  text: string
}

const PROMPT = 'visitor@2026:~$'
const COMMANDS = ['curl', 'help', 'clear', 'whoami', 'exit']
/** curl options followed by a value (skipped when looking for the address) */
const TAKES_VALUE = new Set(['-o', '-H', '-X', '-d', '-A', '-u', '-e', '--output', '--header', '--request', '--data', '--user-agent', '--user', '--referer'])

/** Splits a command line, keeping quoted parts together. */
function tokenize(line: string): string[] {
  return [...line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3])
}

/** The museum's host — and, during development, the local server — are the only ones that answer. */
function answers(url: URL): boolean {
  const h = url.hostname.toLowerCase()
  return h === MUSEUM_HOST || url.host === window.location.host || h === 'localhost' || h === '127.0.0.1'
}

/** Asks the real endpoint; falls back to the same text computed locally if it cannot be reached. */
async function fetchCurl(path: string, lang: Lang, cols: number): Promise<CurlReply> {
  try {
    const res = await fetch(`${CURL_API}?path=${encodeURIComponent(path)}&lang=${lang}&cols=${cols}`, {
      headers: { accept: 'text/plain' },
      cache: 'no-store',
    })
    // a static host without the endpoint answers with the web app's HTML: use the local copy
    if (!(res.headers.get('content-type') ?? '').startsWith('text/plain')) throw new Error('no endpoint')
    return { status: res.status, body: await res.text() }
  } catch {
    return renderCurl(path, lang, cols)
  }
}

let nextId = 0
const line = (kind: Kind, text: string): Line => ({ id: nextId++, kind, text })

const COLOR: Record<Kind, string> = {
  in: 'text-emerald-100',
  out: 'text-emerald-300',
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
  const ruler = useRef<HTMLSpanElement>(null)
  /** text still being "typed" by the terminal, and a way to finish it at once */
  const typing = useRef<{ skip: () => void } | null>(null)

  const print = (...more: Line[]) => setLines((ls) => [...ls, ...more])

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight })
  }, [lines])

  useEffect(() => () => typing.current?.skip(), [])

  /** Prints a reply progressively, like an old modem (instantly when motion is off). */
  const typeOut = (kind: Kind, text: string) =>
    new Promise<void>((resolve) => {
      if (off) {
        print(line(kind, text))
        resolve()
        return
      }
      const entry = line(kind, '')
      print(entry)
      let shown = 0
      let timer = 0
      const show = (n: number) => setLines((ls) => ls.map((l) => (l.id === entry.id ? { ...l, text: text.slice(0, n) } : l)))
      const finish = () => {
        window.clearInterval(timer)
        typing.current = null
        show(text.length)
        resolve()
      }
      typing.current = { skip: finish }
      timer = window.setInterval(() => {
        shown += 9
        if (shown >= text.length) finish()
        else show(shown)
      }, 16)
    })

  /** How many monospace columns fit, like a real terminal reporting its size (the server clamps to 40–80). */
  const columns = () => {
    // layout pixels (offsetWidth / clientWidth) ignore the CSS 3D transform of the monitor
    const ch = (ruler.current?.offsetWidth ?? 0) / 10
    const box = scroller.current
    return box && ch ? Math.floor((box.clientWidth - 12) / ch) : MAX_COLS
  }

  const curl = async (args: string[]) => {
    let target: string | undefined
    let help = false
    for (let i = 0; i < args.length; i++) {
      const a = args[i]
      if (a === '-h' || a === '--help') help = true
      else if (a.startsWith('-')) {
        if (TAKES_VALUE.has(a)) i++
      } else if (!target) target = a
    }
    if (help || !target) {
      print(line('err', TERMINAL_UI.curlUsage[lang] + CURL_COMMAND))
      return
    }
    let url: URL
    try {
      url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(target) ? target : 'http://' + target)
    } catch {
      print(line('err', 'curl: (3) URL rejected: Malformed input to a URL function'))
      return
    }
    if (!answers(url)) {
      print(line('err', TERMINAL_UI.curlNoHost(url.hostname)[lang]))
      return
    }
    const replyLang: Lang = url.searchParams.get('lang') === 'fr' ? 'fr' : url.searchParams.get('lang') === 'en' ? 'en' : lang
    const pending = line('sys', TERMINAL_UI.connecting[lang])
    print(pending)
    const reply = await fetchCurl(url.pathname, replyLang, columns())
    setLines((ls) => ls.filter((l) => l.id !== pending.id))
    await typeOut(reply.status === 200 ? 'out' : 'err', reply.body)
    const isMessage = reply.status === 200 && /^\/?(message)?\/?$/.test(url.pathname)
    if (isMessage && useMuseumStore.getState().completeMission('message')) {
      print(line('ok', TERMINAL_UI.received[lang]))
      announce(TERMINAL_UI.received[lang])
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
      className={`flex h-full flex-col font-mono ${screen ? 'text-[19px] leading-[1.35]' : 'text-[13px] leading-snug'}`}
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
        <span ref={ruler} aria-hidden="true" className="pointer-events-none invisible absolute font-mono whitespace-pre">
          0000000000
        </span>
        {lines.map((l) => (
          <pre key={l.id} className={`m-0 font-mono break-words whitespace-pre-wrap ${COLOR[l.kind]}`}>
            {l.text}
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
