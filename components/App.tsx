"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { parseHash, toHash, type Route, type Tab } from "@/lib/route";
import { caseRank, caseStatus } from "@/lib/status";
import { needsAction, type StepAction } from "@/lib/nextStep";
import type { InboxItem, Db, TrashItem } from "@/lib/types";
import { action, demo, loadState, routine } from "./api";
import CaseList from "./CaseList";
import CaseView from "./CaseView";
import { ask } from "./ask";
import { Confirm } from "./Confirm";
import { NewCase } from "./letters";
import { Book, Chart, Gear, List } from "./icons";
import RulesView from "./RulesView";
import SettingsView from "./SettingsView";
import { StartWizard } from "./StartWizard";
import StatsView from "./StatsView";
import TodayView from "./TodayView";
import { useTheme } from "./useTheme";

export interface AppState {
  db: Db;
  today: string;
  reload: () => Promise<void>;
  /** The folder with the cases and scans. */
  dataDir: string;
  /** The address letters are sent from; null when no mail account is set up. */
  mailFrom: string | null;
  /** Shows a case, from any tab, and starts a step of it. */
  openCase: (id: number, step?: StepAction) => void;
  /** Starts a new case from something in the inbox. */
  newCase: (from: InboxItem) => void;
  /** Opens another tab at one of its sections. */
  openTab: (tab: Tab, section: string) => void;
}

/** How long "Cofnij" stays after something was deleted. */
const UNDO_MS = 12_000;

export default function App() {
  const [start, setStart] = useState<{ id: number; step: StepAction } | null>(null);
  const started = useCallback(() => setStart(null), []);
  const [state, setState] = useState<{ db: Db; today: string; dataDir: string; mailFrom: string | null } | null>(null);
  /** What the user did and it failed: stays until they close it or do the next thing. */
  const [error, setError] = useState<string | null>(null);
  /** Why the data on the screen may be out of date; goes away with the next successful look. */
  const [stale, setStale] = useState<string | null>(null);
  /** Files in the watched folder that could not be read. */
  const [unread, setUnread] = useState<string[]>([]);
  const [route, setRoute] = useState<Route>({ tab: "cases" });
  const { tab, list } = route;
  const selected = route.caseId ?? null;
  /** The case to come back to from another tab. */
  const lastCases = useRef<Route>({ tab: "cases" });
  const [creating, setCreating] = useState<boolean | InboxItem>(false);
  const [starting, setStarting] = useState(false);
  /** What was just deleted, here or by Claude. */
  const [undo, setUndo] = useState<TrashItem | null>(null);
  const lastDeleted = useRef<string | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);
  const [theme, setTheme] = useTheme();
  const detail = useRef<HTMLElement>(null);
  // Another case starts at its top, not where the previous one was left.
  useEffect(() => {
    detail.current?.scrollTo(0, 0);
  }, [selected]);

  const receive = useCallback((s: { db: Db; today: string; dataDir: string; mailFrom: string | null }) => {
    const last = s.db.trash.at(-1);
    if (lastDeleted.current !== null && last && last.at > lastDeleted.current) setUndo(last);
    else setUndo((x) => (x && s.db.trash.some((t) => t.id === x.id) ? x : null));
    if (!lastDeleted.current || (last && last.at > lastDeleted.current)) lastDeleted.current = last?.at ?? "";
    setState(s);
  }, []);

  useEffect(() => {
    if (!undo) return;
    const id = setTimeout(() => setUndo(null), UNDO_MS);
    return () => clearTimeout(id);
  }, [undo]);

  const reload = useCallback(async () => {
    try {
      const s = await loadState();
      if (s) receive(s);
      setStale(null);
    } catch (e) {
      setStale((e as Error).message);
    }
  }, [receive]);

  // Claude changes the data through MCP; the page picks it up within a few seconds.
  useEffect(() => {
    let since: string | undefined;
    let stop = false;
    const tick = async () => {
      try {
        const s = await loadState(since);
        if (s && !stop) {
          since = s.db.updatedAt;
          receive(s);
        }
        if (!stop) setStale(null);
      } catch (e) {
        if (!stop) setStale((e as Error).message);
      }
    };
    void tick();
    const id = setInterval(tick, 3000);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [receive]);

  // Cerber works only while it is open: it looks into the watched folder and prepares letters for missed deadlines.
  useEffect(() => {
    const look = () =>
      void routine()
        .then((r) => setUnread(r.failed))
        .catch(() => {});
    look();
    const id = setInterval(look, 30_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const sync = () => {
      const r = parseHash(window.location.hash);
      if (r.tab === "cases") lastCases.current = r;
      setRoute(r);
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  // A file dropped beside the drop zones must not replace the app with that file.
  useEffect(() => {
    const keep = (e: DragEvent) => {
      if (!(e.target instanceof HTMLInputElement)) e.preventDefault();
    };
    window.addEventListener("dragover", keep);
    window.addEventListener("drop", keep);
    return () => {
      window.removeEventListener("dragover", keep);
      window.removeEventListener("drop", keep);
    };
  }, []);

  // Set at once, not only when the browser reports the new address, so that two steps do not show two screens.
  const go = (r: Route) => {
    window.location.hash = toHash(r);
    if (r.tab === "cases") lastCases.current = r;
    setRoute(r);
  };
  const select = (id: number | null) => go({ tab: "cases", caseId: id ?? undefined });

  const rows = useMemo(() => {
    if (!state) return [];
    return state.db.cases
      .map((c) => ({ c, s: caseStatus(c, state.today) }))
      .sort((a, b) => caseRank(a.c, a.s) - caseRank(b.c, b.s) || (a.s.next?.left ?? 1e9) - (b.s.next?.left ?? 1e9) || b.c.id - a.c.id);
  }, [state]);

  const runDemo = async (load: boolean) => {
    if (!load && !(await ask({ title: "Usunąć dane demo?", text: "Twoje własne sprawy i regulaminy zostaną.", yes: "Usuń demo", danger: true }))) return;
    setDemoBusy(true);
    setError(null);
    try {
      const r = await demo(load);
      await reload();
      if (load || tab === "cases") select(load ? (r.first ?? null) : null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setDemoBusy(false);
    }
  };

  const caseTitle = state?.db.cases.find((c) => c.id === selected)?.title;
  const screen = tab === "rules" ? "Regulaminy" : tab === "stats" ? "Statystyki" : tab === "settings" ? "Ustawienia" : caseTitle ? `#${selected} ${caseTitle}` : list ? "Sprawy" : "Na dziś";
  const ready = !!state; // the page sets its own title while it loads
  useEffect(() => {
    if (ready) document.title = `${screen} · Cerber`;
  }, [screen, ready]);

  if (!state) return <div className="empty">{stale ? <p className="error" role="alert">{stale}</p> : "Ładowanie…"}</div>;
  const openCase: AppState["openCase"] = (id, step) => {
    const draftId = step?.type === "open-draft" ? step.draftId : undefined;
    setStart(step && !draftId ? { id, step } : null);
    go({ tab: "cases", caseId: id, draftId });
  };
  const openTab: AppState["openTab"] = (to, section) => {
    go({ tab: to });
    setTimeout(() => {
      const el = document.getElementById(section);
      const box = el?.querySelector("details");
      if (box) box.open = true;
      el?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 50);
  };
  const app: AppState = { ...state, reload, openCase, newCase: setCreating, openTab };
  const current = state.db.cases.find((c) => c.id === selected);
  const hasDemo = state.db.cases.some((c) => c.demo) || state.db.rules.some((r) => r.demo);
  const todo = rows.filter((r) => needsAction(r.c, r.s)).length;

  return (
    <div className="shell">
      <nav className="rail" aria-label="Główna">
        {/* eslint-disable-next-line @next/next/no-img-element -- a static SVG, nothing to optimise */}
        <img className="logo" src="/icon-small.svg" width={34} height={34} alt="Cerber" />
        <button className="rail-btn" title={todo ? `Wymaga działania: ${todo}` : "Sprawy"} aria-current={tab === "cases" ? "page" : undefined} onClick={() => go(tab === "cases" ? { tab, list: true } : lastCases.current)}>
          <List />
          <span>Sprawy</span>
          {todo > 0 && (
            <span className="badge">
              <span className="sr-only">, wymaga działania: </span>
              {todo}
            </span>
          )}
        </button>
        <button className="rail-btn" aria-label="Regulaminy" title="Regulaminy" aria-current={tab === "rules" ? "page" : undefined} onClick={() => go({ tab: "rules" })}>
          <Book />
          <span>Regulaminy</span>
        </button>
        <button className="rail-btn" aria-label="Statystyki" title="Statystyki" aria-current={tab === "stats" ? "page" : undefined} onClick={() => go({ tab: "stats" })}>
          <Chart />
          <span>Statystyki</span>
        </button>
        <span className="spacer" />
        <button className="rail-btn" aria-label="Ustawienia" title="Ustawienia" aria-current={tab === "settings" ? "page" : undefined} onClick={() => go({ tab: "settings" })}>
          <Gear />
          <span>Ustawienia</span>
        </button>
      </nav>

      {tab === "cases" ? (
        <div className={`main${current ? " has-case" : list ? " list" : ""}`}>
          <CaseList
            rows={rows}
            today={state.today}
            selected={selected}
            waiting={state.db.inbox.length}
            onSelect={select}
            onNew={() => setCreating(true)}
          />
          <main className="detail" ref={detail}>
            {unread.length > 0 && <div className="error" role="alert">Nie udało się odczytać z folderu skrzynki: {unread.join(", ")}.</div>}
            {current ? (
              <CaseView key={current.id} app={app} c={current} start={start?.id === current.id ? start.step : undefined} onStarted={started} draftId={route.draftId} onDraft={(id) => go({ tab: "cases", caseId: current.id, draftId: id ?? undefined })} onBack={() => go({ tab: "cases", list: true })} />
            ) : (
              <TodayView
                app={app}
                rows={rows}
                onNew={() => setCreating(true)}
                onStart={() => setStarting(true)}
                onList={() => go({ tab: "cases", list: true })}
                demo={hasDemo || demoBusy ? undefined : () => void runDemo(true)}
                dropDemo={hasDemo && !demoBusy ? () => void runDemo(false) : undefined}
              />
            )}
          </main>
        </div>
      ) : (
        <main className="main single">{tab === "rules" ? <RulesView app={app} /> : tab === "stats" ? <StatsView app={app} /> : <SettingsView app={app} theme={theme} onTheme={setTheme} demo={{ has: hasDemo, busy: demoBusy, run: (load) => void runDemo(load) }} />}</main>
      )}
      {/* Above every tab: a failed action or a lost connection matters wherever the user is. */}
      <div className="alerts" role="alert">
        {stale && <div className="error">{stale} Widoczne dane mogą być nieaktualne.</div>}
        {error && (
          <div className="error">
            <span>{error}</span>
            <button className="btn small" onClick={() => setError(null)}>
              Zamknij
            </button>
          </div>
        )}
      </div>
      {undo && (
        <div className="toast" role="status">
          <span>Usunięto: {undo.label}</span>
          <button
            className="btn small"
            onClick={() => {
              const { id, kind, case: c } = undo;
              setUndo(null);
              setError(null);
              void action("restoreTrash", { id })
                .then(reload)
                .then(() => kind === "case" && c && openCase(c.id))
                .catch((e: Error) => setError(e.message));
            }}
          >
            Cofnij
          </button>
        </div>
      )}
      {starting && (
        <StartWizard
          app={app}
          onClose={() => setStarting(false)}
          onNewCase={() => {
            setStarting(false);
            setCreating(true);
          }}
        />
      )}
      {creating && (
        <NewCase
          db={state.db}
          incoming={creating === true ? undefined : creating}
          onClose={() => setCreating(false)}
          reload={reload}
          onSaved={async (id) => {
            setCreating(false);
            await reload();
            select(id);
          }}
        />
      )}
      <Confirm />
    </div>
  );
}
