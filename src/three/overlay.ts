/**
 * DOM layer above the canvas (outside its aria-hidden wrapper) where interactive HTML that lives
 * on 3D surfaces is portalled — e.g. the terminal on the computer's monitor.
 * Set by MuseumScene; read by drei's <Html portal>.
 */
export const overlayRoot: { current: HTMLDivElement | null } = { current: null }
