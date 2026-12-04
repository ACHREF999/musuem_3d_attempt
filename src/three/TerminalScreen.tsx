/*
 * The Archive Terminal drawn ON the hall computer's monitor: a real DOM shell (input, text, links)
 * mapped onto the 3D screen with drei's <Html transform>, portalled outside the canvas so it stays
 * accessible. It behaves as a dialog: focus inside, Esc / `exit` / ✕ closes it.
 */
import { useEffect, useRef, type RefObject } from 'react'
import { Html } from '@react-three/drei'
import { TerminalConsole } from '../components/TerminalConsole'
import { TERMINAL_UI } from '../data/story'
import { useModal } from '../hooks/useModal'
import { closePanel } from '../lib/scenes'
import { TERMINAL_PX, TERMINAL_SCREEN } from '../lib/terminalView'
import { useMuseumStore } from '../store/useMuseumStore'
import { overlayRoot } from './overlay'

/** In transform mode one CSS pixel is distanceFactor / 400 world units: fit the DOM to the screen exactly. */
const DISTANCE_FACTOR = (400 * TERMINAL_SCREEN.w) / TERMINAL_PX.w

function ScreenDialog() {
  const lang = useMuseumStore((s) => s.language)
  const ref = useRef<HTMLDivElement>(null)
  useModal(ref, closePanel, '[data-terminal-input]')
  // Focusing the input makes the browser scroll drei's container to "reveal" it, which shifts the
  // 3D-mapped screen off the monitor: keep every wrapper (up to the fixed 3D root) pinned at 0.
  useEffect(() => {
    const wrappers: HTMLElement[] = []
    for (let el = ref.current?.parentElement; el && el !== document.body; el = el.parentElement) wrappers.push(el)
    const pin = (e: Event) => {
      const el = e.currentTarget as HTMLElement
      if (el.scrollTop || el.scrollLeft) el.scrollTo(0, 0)
    }
    for (const el of wrappers) {
      el.scrollTo(0, 0)
      el.addEventListener('scroll', pin)
    }
    return () => wrappers.forEach((el) => el.removeEventListener('scroll', pin))
  }, [])
  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-label={TERMINAL_UI.label[lang]}
      style={{ width: TERMINAL_PX.w, height: TERMINAL_PX.h }}
      className="terminal-crt overflow-hidden rounded-[18px] bg-[#020a07] p-6"
    >
      <TerminalConsole variant="screen" onExit={closePanel} />
    </div>
  )
}

/** Mounted inside the terminal machine's group, only while its station is open. */
export function TerminalScreen() {
  return (
    <Html
      transform
      portal={overlayRoot as RefObject<HTMLElement>}
      distanceFactor={DISTANCE_FACTOR}
      position={[0, TERMINAL_SCREEN.y, TERMINAL_SCREEN.z + 0.004]}
      zIndexRange={[50, 0]}
    >
      <ScreenDialog />
    </Html>
  )
}
