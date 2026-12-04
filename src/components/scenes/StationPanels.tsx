import { PLACEHOLDER_TEXT } from '../../data/story'
import { getStation } from '../../data/stations'
import { useT } from '../../i18n'
import { closePanel } from '../../lib/scenes'
import { useTerminalOnScreen } from '../../lib/terminalView'
import { useMuseumStore } from '../../store/useMuseumStore'
import { TerminalConsole } from '../TerminalConsole'
import { PanelShell } from './PanelShell'

/**
 * The contract every challenge game follows: it renders inside the station's panel and calls
 * `onComplete()` when solved or skipped. The story only reads the resulting key from the store,
 * so a game can be swapped in without touching the narrative.
 */
function GameSlot({ id, mission }: { id: 'wall' | 'salon'; mission: string }) {
  const t = useT()
  const lang = useMuseumStore((s) => s.language)
  const st = getStation(id)!
  const complete = () => {
    useMuseumStore.getState().completeMission(mission)
    closePanel()
  }
  return (
    <PanelShell title={t.stations[id].name} icon={st.icon} onClose={closePanel} initial="[data-primary]">
      <p className="text-slate-100">{t.stations[id].desc}</p>
      {/* TODO-CHALLENGE: the real game mounts here and calls `complete()` on success or skip */}
      <div data-slot={id} className="mt-4 rounded-2xl border border-dashed border-white/25 p-5 text-center">
        <p className="text-sm text-slate-300">{PLACEHOLDER_TEXT[lang]}</p>
      </div>
      <button type="button" data-primary onClick={complete} className="mt-4 w-full rounded-full bg-memory px-5 py-2 font-semibold text-night hover:bg-white">
        {t.curatorNext} →
      </button>
    </PanelShell>
  )
}

/** Casse-site — the Wall of Forgetting. Gives the key "The end of the trip". */
export function WallPanel() {
  return <GameSlot id="wall" mission="incident" />
}

/** CGI All in — the Salon of Chance. Optional: never blocks the story. */
export function SalonPanel() {
  return <GameSlot id="salon" mission="salon" />
}

/**
 * curl-moi ça — the Archive Terminal (key "The message"). Its `curl` talks to the real endpoint
 * (src/lib/curl.ts, served by middleware.ts on Vercel). In 3D on a wide screen the terminal is
 * drawn on the computer's monitor (see three/TerminalScreen.tsx), so no panel is shown here.
 */
export function TerminalPanel() {
  const t = useT()
  const onScreen = useTerminalOnScreen()
  if (onScreen) return null
  return (
    <PanelShell title={t.stations.terminal.name} icon="🖥️" onClose={closePanel} initial="[data-terminal-input]">
      <div className="rounded-xl border border-emerald-400/40 bg-black p-4 shadow-[inset_0_0_30px_rgba(16,185,129,0.15)]">
        <TerminalConsole variant="panel" onExit={closePanel} />
      </div>
    </PanelShell>
  )
}
