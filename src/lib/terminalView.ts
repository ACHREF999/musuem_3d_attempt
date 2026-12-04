/*
 * Where the Archive Terminal is shown (three-free: shared by the 3D hall, the camera and the 2D panel host).
 * In 3D on a wide screen it lives ON the computer's monitor; elsewhere (2D, phones, portrait)
 * 80 columns would be unreadable on a tiny 3D screen, so it opens as a regular panel.
 */
import { useSyncExternalStore } from 'react'
import { useUiStore } from '../store/useUiStore'

/** The monitor's screen, in the terminal machine's local space (metres). */
export const TERMINAL_SCREEN = { w: 1.2, h: 0.82, y: 1.6, z: 0.27 }
/** Size of the DOM terminal mapped onto that screen (CSS px, same aspect ratio). */
export const TERMINAL_PX = { w: 960, h: Math.round((960 * TERMINAL_SCREEN.h) / TERMINAL_SCREEN.w) }

export const terminalFitsScreen = (width: number, height: number) => width >= 768 && width / height >= 1.1

const query = () => terminalFitsScreen(window.innerWidth, window.innerHeight)
const subscribe = (cb: () => void) => {
  window.addEventListener('resize', cb)
  return () => window.removeEventListener('resize', cb)
}

/** True when the terminal should be drawn on the 3D monitor rather than in a panel. */
export function useTerminalOnScreen(): boolean {
  const view = useUiStore((s) => s.view)
  const fits = useSyncExternalStore(subscribe, query, () => false)
  return view === '3d' && fits
}
