"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { caseRank, caseStatus } from "@/lib/status";
import type { StepAction } from "@/lib/nextStep";
import type { InboxItem, Db, TrashItem } from "@/lib/types";
import { action, demo, loadState, routine } from "./api";
import CaseList from "./CaseList";
import CaseView from "./CaseView";
import { DataDialog } from "./DataDialog";
import { NewCase } from "./letters";
import { Auto, Book, Chart, List, Moon, Sun } from "./icons";
import RulesView from "./RulesView";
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
  /** Opens another tab at one of its sections. */
  /** Starts a new case from something in the inbox. */
  newCase: (from: InboxItem) => void;
  openTab: (tab: "rules" | "stats", section: string) => void;
}

function hashCase(): number | null {
  const m = /^#sprawa-(\d+)$/.exec(window.location.hash);
  return m ? Number(m[1]) : null;
}

/** How long "Cofnij" stays after something was deleted. */
const UNDO_MS = 12_000;

const THEME_LABEL = { system: "Motyw: jak w systemie", light: "Motyw: jasny", dark: "Motyw: ciemny" } as const;

export default function App() {
  const [start, setStart] = useState<{ id: number; step: StepAction } | null>(null);
  const started = useCallback(() => setStart(null), []);
  const [state, setState] = useState<{ db: Db; today: string; dataDir: string; mailFrom: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Files in the watched folder that could not be read. */
  const [unread, setUnread] = useState<string[]>([]);
  const [tab, setTab] = useState<"cases" | "rules" | "stats">("cases");
  const [selected, setSelected] = useState<number | null>(null);
  const [creating, setCreating] = useState<boolean | InboxItem>(false);
  const [starting, setStarting] = useState(false);
  const [showData, setShowData] = useState(false);
  /** What was just deleted, here or by Claude. */
  const [undo, setUndo] = useState<TrashItem | null>(null);
  const lastDeleted = useRef<string | null>(null);
  /** On a phone: the list instead of "Na dziś". */
  const [list, setList] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  const [theme, cycleTheme] = useTheme();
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
      setError(null);
    } catch (e) {
      setError((e as Error).message);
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
        setError(null);
      } catch (e) {
        if (!stop) setError((e as Error).message);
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
      const id = hashCase();
      setSelected(id);
      if (id) setTab("cases");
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

  const select = (id: number | null) => {
    window.location.hash = id ? `sprawa-${id}` : "";
    setSelected(id);
    setList(false);
  };

  const rows = useMemo(() => {
    if (!state) return [];
    return state.db.cases
      .map((c) => ({ c, s: caseStatus(c, state.today) }))
      .sort((a, b) => caseRank(a.c, a.s) - caseRank(b.c, b.s) || (a.s.next?.left ?? 1e9) - (b.s.next?.left ?? 1e9) || b.c.id - a.c.id);
  }, [state]);

  const runDemo = async (load: boolean) => {
    if (!load && !confirm("Usunąć dane demo? Twoje własne sprawy i regulaminy zostaną.")) return;
    setDemoBusy(true);
    try {
      const r = await demo(load);
      await reload();
      setTab("cases");
      select(load ? (r.first ?? null) : null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setDemoBusy(false);
    }
  };

  if (!state) return <div className="empty">{error ? <p className="error">{error}</p> : "Ładowanie…"}</div>;
  const openCase: AppState["openCase"] = (id, step) => {
    setTab("cases");
    setStart(step ? { id, step } : null);
    select(id);
  };
  const openTab: AppState["openTab"] = (to, section) => {
    setTab(to);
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
  const hasOwn = state.db.cases.some((c) => !c.demo);
  const overdue = rows.filter((r) => r.s.flags.includes("overdue") || r.s.flags.includes("my-overdue")).length;

  return (
    <div className="shell">
      <nav className="rail" aria-label="Główna">
        {/* eslint-disable-next-line @next/next/no-img-element -- a static SVG, nothing to optimise */}
        <img className="logo" src="/icon-small.svg" width={34} height={34} alt="Cerber" />
        <button className="rail-btn" aria-label="Sprawy" title="Sprawy" aria-current={tab === "cases" ? "page" : undefined} onClick={() => {
            setTab("cases");
            setList(true);
          }}>
          <List />
          <span>Sprawy</span>
          {overdue > 0 && <span className="badge">{overdue}</span>}
        </button>
        <button className="rail-btn" aria-label="Regulaminy" title="Regulaminy" aria-current={tab === "rules" ? "page" : undefined} onClick={() => setTab("rules")}>
          <Book />
          <span>Regulaminy</span>
        </button>
        <button className="rail-btn" aria-label="Zestawienie i osoby" title="Zestawienie i osoby" aria-current={tab === "stats" ? "page" : undefined} onClick={() => setTab("stats")}>
          <Chart />
          <span>Zestawienie</span>
        </button>
        <span className="spacer" />
        <button className="rail-btn" aria-label={THEME_LABEL[theme]} title={THEME_LABEL[theme]} onClick={cycleTheme}>
          {theme === "light" ? <Sun /> : theme === "dark" ? <Moon /> : <Auto />}
          <span>Motyw</span>
        </button>
      </nav>

      {tab === "cases" ? (
        <div className={`main${current ? " has-case" : list ? " list" : ""}`}>
          <CaseList
            rows={rows}
            today={state.today}
            dataDir={state.dataDir}
            selected={selected}
            waiting={state.db.inbox.length}
            onSelect={select}
            onNew={() => setCreating(true)}
            onData={() => setShowData(true)}
            demo={{ show: hasDemo || !hasOwn, has: hasDemo, busy: demoBusy, run: runDemo }}
          />
          <section className="detail" ref={detail}>
            {error && <div className="error">{error}</div>}
            {unread.length > 0 && <div className="error">Nie udało się odczytać z folderu skrzynki: {unread.join(", ")}.</div>}
            {current ? (
              <CaseView key={current.id} app={app} c={current} start={start?.id === current.id ? start.step : undefined} onStarted={started} onBack={() => { select(null); setList(true); }} />
            ) : (
              <TodayView
                app={app}
                rows={rows}
                onNew={() => setCreating(true)}
                onStart={() => setStarting(true)}
                onList={() => setList(true)}
                demo={hasDemo || demoBusy ? undefined : () => void runDemo(true)}
              />
            )}
          </section>
        </div>
      ) : (
        <div className="main single">{tab === "rules" ? <RulesView app={app} /> : <StatsView app={app} />}</div>
      )}
      {undo && (
        <div className="toast" role="status">
          <span>Usunięto: {undo.label}</span>
          <button
            className="btn small"
            onClick={() => {
              const { id, kind, case: c } = undo;
              setUndo(null);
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
      {showData && <DataDialog app={app} onClose={() => setShowData(false)} />}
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
            setTab("cases");
            select(id);
          }}
        />
      )}
    </div>
  );
}
