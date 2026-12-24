"use client";
import { useMemo, useState } from "react";
import { checkCitations, CITATION_LABEL } from "@/lib/citations";
import { formatDate, plural, today as todayIso } from "@/lib/dates";
import { LAWS } from "@/lib/laws";
import { askClaude, firstLetter, lastReply, letterBody, replyLetter, suggestedVariants, VARIANT_LABEL, type LetterVariant } from "@/lib/letters";
import { presend } from "@/lib/presend";
import { searchRules } from "@/lib/rules";
import { guessTopic, topicBasis, topicByKey, TOPICS, type Support } from "@/lib/topics";
import {
  ADDRESSEE_LABEL,
  ADDRESSEES,
  CATEGORIES,
  CATEGORY_LABEL,
  EVENT_LABEL,
  OUTGOING_KINDS,
  ROLE_LABEL,
  type Addressee,
  type Case,
  type Category,
  type Db,
  type Draft,
  type EventKind,
  type Person,
  type RulesDoc,
} from "@/lib/types";
import { action, downloadLaw, fileUrl, upload } from "./api";
import { Checks } from "./Checks";
import { Modal, useSubmit } from "./forms";
import * as I from "./icons";
import { useCopy } from "./StepCard";

const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);

function SenderSelect({ people, value, onChange }: { people: Person[]; value: string; onChange: (id: string) => void }) {
  return (
    <label className="field">
      <span>Nadawca</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">nie wybrano</option>
        {people.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} ({ROLE_LABEL[p.role]})
          </option>
        ))}
      </select>
    </label>
  );
}

function AddresseeSelect({ value, onChange }: { value: Addressee; onChange: (a: Addressee) => void }) {
  return (
    <label className="field">
      <span>Adresat</span>
      <select value={value} onChange={(e) => onChange(e.target.value as Addressee)}>
        {ADDRESSEES.map((a) => (
          <option key={a} value={a}>
            {ADDRESSEE_LABEL[a]}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Every rule the letter cites, with the stored text to compare. */
export function Citations({ body, rules }: { body: string; rules: RulesDoc[] }) {
  const cites = useMemo(() => checkCitations(body, rules), [body, rules]);
  if (!cites.length) return null;
  const bad = cites.filter((c) => c.status !== "ok").length;
  return (
    <details className="more">
      <summary>
        Przepisy w piśmie: {cites.length}
        {bad ? <span className="tone-late"> · niepotwierdzone: {bad}</span> : <span className="tone-ok"> · wszystkie są w bazie</span>}
      </summary>
      <div className="more-body">
        {cites.map((c, i) => (
          <details key={i} className="cite">
            <summary>
              <span className={c.status === "ok" ? "mark-yes" : "mark-no"}>{c.status === "ok" ? "✓" : "✗"}</span> {c.raw}
              <span className="muted">
                {" "}
                · {c.docTitle ?? ""} {c.status === "ok" ? "" : CITATION_LABEL[c.status]}
              </span>
            </summary>
            {c.text && <div className="section-text">{c.text}</div>}
          </details>
        ))}
      </div>
    </details>
  );
}

interface RulePick extends Support {
  own?: boolean;
}

/** New case: describe the problem, check what to ask for and why, get the letter. */
export function NewCase({ db, reload, onClose, onSaved }: { db: Db; reload: () => Promise<void>; onClose: () => void; onSaved: (id: number) => void }) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [title, setTitle] = useState("");
  const [facts, setFacts] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [topicKey, setTopicKey] = useState("");
  const [category, setCategory] = useState<Category | "">("");
  const [urgent, setUrgent] = useState<boolean | null>(null);
  const [addressee, setAddressee] = useState<Addressee | "">("");
  const [authority, setAuthority] = useState("");
  const member = db.people.find((p) => p.role === "member");
  const [senderId, setSenderId] = useState(member?.id ?? db.people[0]?.id ?? "");
  const [demands, setDemands] = useState("");
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [letter, setLetter] = useState({ title: "", body: "" });
  const [downloading, setDownloading] = useState(false);
  const { busy, error, run } = useSubmit();

  const guess = useMemo(() => guessTopic(`${title} ${facts}`), [title, facts]);
  const topic = topicByKey(topicKey) ?? guess;
  const cat = category || topic.category;
  const to = addressee || topic.addressee;
  const isUrgent = urgent ?? !!topic.urgent;
  const { support, missing } = useMemo(() => topicBasis(topic, db.rules), [topic, db.rules]);
  const own = useMemo<RulePick[]>(
    () =>
      searchRules(
        db.rules.filter((r) => r.kind !== "law"),
        topic.search || title,
        6,
      )
        .filter((h) => /^(§|art)/i.test(h.ref))
        .map((h) => ({ cite: `${h.docTitle} ${h.ref}`, claim: "", text: h.text, own: true })),
    [db.rules, topic, title],
  );
  const options: RulePick[] = [...support, ...own];
  const isPicked = (s: RulePick) => picked[s.cite] ?? !s.own; // the cooperative's own rules only after a look
  const add = (more: File[]) => setFiles((f) => [...f, ...more]);

  const base = { title: title.trim(), category: cat, description: facts, urgent: isUrgent, topic: topic.key };
  const toStep2 = () => {
    if (!demands || TOPICS.some((t) => t.demands.join("\n") === demands)) setDemands(topic.demands.join("\n"));
    setStep(2);
  };
  const toStep3 = () => {
    const l = firstLetter(db, {
      title: title.trim(),
      category: cat,
      addressee: to,
      authority: to === "external" ? authority : undefined,
      senderId: senderId || undefined,
      facts,
      demands: lines(demands),
      support: options.filter(isPicked),
      attachments: files.map((f) => f.name),
    });
    setLetter({ title: l.title, body: l.body });
    setStep(3);
  };
  const saveCase = () =>
    run(async () => {
      onSaved((await action<Case>("createCase", base)).id);
    });
  const saveLetter = () =>
    run(async () => {
      const r = await upload<{ case: Case }>(
        "startCase",
        { ...base, draft: { ...letter, kind: "submitted", addressee: to, authority: to === "external" ? authority : undefined, senderId: senderId || undefined } },
        files,
      );
      onSaved(r.case.id);
    });
  const getLaws = () =>
    run(async () => {
      setDownloading(true);
      try {
        for (const k of missing) await downloadLaw(k);
        await reload();
      } finally {
        setDownloading(false);
      }
    });

  return (
    <Modal title={`Nowa sprawa · ${step} z 3`} onClose={onClose} onFiles={step === 1 ? add : undefined}>
      {step === 1 && (
        <>
          <label className="field">
            <span>Tytuł</span>
            <input type="text" value={title} autoFocus onChange={(e) => setTitle(e.target.value)} placeholder="np. Przeciek z pionu w łazience" />
          </label>
          <label className="field">
            <span>Co się dzieje, gdzie i od kiedy</span>
            <textarea rows={5} value={facts} onChange={(e) => setFacts(e.target.value)} />
          </label>
          <div className="field-like">
            <span>Zdjęcia i dokumenty</span>
            <div className="files" style={{ marginTop: 0 }}>
              <label className="btn small file-pick">
                Wybierz pliki
                <input
                  type="file"
                  multiple
                  accept=".pdf,image/*,.txt,.doc,.docx,.odt,.msg,.eml"
                  onChange={(e) => {
                    add([...(e.target.files ?? [])]);
                    e.target.value = "";
                  }}
                />
              </label>
              {files.map((f, i) => (
                <span key={i} className="file">
                  {f.name}
                  <button type="button" className="file-x" aria-label={`Usuń ${f.name}`} onClick={() => setFiles((all) => all.filter((x) => x !== f))}>
                    ✕
                  </button>
                </span>
              ))}
              {!files.length && <span className="muted">albo upuść je tutaj</span>}
            </div>
          </div>
          <div className="row">
            <label className="field">
              <span>Czego dotyczy</span>
              <select
                value={topicKey}
                onChange={(e) => {
                  setTopicKey(e.target.value);
                  setCategory("");
                }}
              >
                <option value="">Rozpoznane: {guess.label}</option>
                {TOPICS.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Kategoria</span>
              <select value={cat} onChange={(e) => setCategory(e.target.value as Category)}>
                {CATEGORIES.map((k) => (
                  <option key={k} value={k}>
                    {CATEGORY_LABEL[k]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="radio">
            <input type="checkbox" checked={isUrgent} onChange={(e) => setUrgent(e.target.checked)} />
            Pilne: zagrożenie dla ludzi lub mienia
          </label>
          {isUrgent && <div className="muted">Jeśli ktoś jest w niebezpieczeństwie, najpierw zadzwoń: 112, a przy gazie także pogotowie gazowe 992. Pismo jest drugim krokiem.</div>}
        </>
      )}

      {step === 2 && (
        <>
          <div className="row">
            <AddresseeSelect value={to} onChange={setAddressee} />
            <SenderSelect people={db.people} value={senderId} onChange={setSenderId} />
          </div>
          {to === "external" && (
            <label className="field">
              <span>Nazwa organu</span>
              <input type="text" value={authority} placeholder={topic.outside?.name} onChange={(e) => setAuthority(e.target.value)} />
            </label>
          )}
          <label className="field">
            <span>Czego żądam (każde żądanie w osobnej linii)</span>
            <textarea rows={6} value={demands} onChange={(e) => setDemands(e.target.value)} />
          </label>
          <fieldset>
            <legend>Podstawa</legend>
            {options.map((s) => (
              <div key={s.cite} className="basis">
                <label className="radio">
                  <input type="checkbox" checked={isPicked(s)} onChange={(e) => setPicked((p) => ({ ...p, [s.cite]: e.target.checked }))} />
                  <span>
                    {s.cite}
                    {s.claim && <span className="muted">: {s.claim}</span>}
                  </span>
                </label>
                <details>
                  <summary className="muted">treść</summary>
                  <div className="section-text">{s.text}</div>
                </details>
              </div>
            ))}
            {!options.length && !missing.length && <div className="muted">Brak przepisów dla tego tematu. Podstawę dopiszesz w treści pisma.</div>}
            {missing.length > 0 && (
              <div className="muted">
                Nie ma w bazie: {missing.map((k) => LAWS.find((l) => l.key === k)!.title).join(", ")}. Przepis trafi do pisma dopiero, gdy będzie można go sprawdzić.{" "}
                <button className="btn small" disabled={busy} onClick={getLaws}>
                  {downloading ? "Pobieranie z API Sejmu…" : "Pobierz z API Sejmu"}
                </button>
              </div>
            )}
          </fieldset>
        </>
      )}

      {step === 3 && (
        <>
          <label className="field">
            <span>Tytuł projektu</span>
            <input type="text" value={letter.title} onChange={(e) => setLetter((l) => ({ ...l, title: e.target.value }))} />
          </label>
          <label className="field">
            <span>Treść ({"{data}"} zamieni się na datę wydruku lub wysłania)</span>
            <textarea className="letter" rows={18} value={letter.body} onChange={(e) => setLetter((l) => ({ ...l, body: e.target.value }))} />
          </label>
          <Citations body={letter.body} rules={db.rules} />
        </>
      )}

      {error && <div className="error">{error}</div>}
      <div className="actions">
        {step === 1 ? (
          <button className="btn spacer" disabled={busy || !title.trim() || files.length > 0} title={files.length ? "Pliki zapiszą się razem z pismem" : "Gdy pismo już wysłano albo jeszcze go nie potrzebujesz"} onClick={saveCase}>
            Zapisz bez pisma
          </button>
        ) : (
          <button className="btn spacer" onClick={() => setStep(step === 3 ? 2 : 1)}>
            Wstecz
          </button>
        )}
        <button className="btn" onClick={onClose}>
          Anuluj
        </button>
        {step === 1 && (
          <button className="btn primary" disabled={!title.trim()} onClick={toStep2}>
            Dalej: żądania i przepisy
          </button>
        )}
        {step === 2 && (
          <button className="btn primary" disabled={!lines(demands).length || (to === "external" && !authority.trim())} onClick={toStep3}>
            Dalej: pismo
          </button>
        )}
        {step === 3 && (
          <button className="btn primary" disabled={busy || !letter.body.trim()} onClick={saveLetter}>
            {busy ? "Zapisywanie…" : "Zapisz sprawę i projekt"}
          </button>
        )}
      </div>
    </Modal>
  );
}

/** A letter in an open case, put together from its timeline and the analysis of the last reply. */
export function Compose({ db, c, today, initial, onClose, onSaved }: { db: Db; c: Case; today: string; initial?: LetterVariant; onClose: () => void; onSaved: (draftId: string) => void }) {
  const suggested = suggestedVariants(c, today);
  const [variant, setVariant] = useState<LetterVariant>(initial ?? suggested[0] ?? "reminder");
  const reply = lastReply(c);
  const points = reply?.analysis?.points ?? [];
  const [chosen, setChosen] = useState<number[]>(() => points.flatMap((p, i) => (p.answered === "yes" ? [] : [i])));
  const lastSender = c.events.findLast((e) => OUTGOING_KINDS.includes(e.kind) && e.senderId)?.senderId;
  const [senderId, setSenderId] = useState(lastSender ?? db.people.find((p) => p.role === "member")?.id ?? "");
  const [days, setDays] = useState("");
  const [authority, setAuthority] = useState(topicByKey(c.topic)?.outside?.name ?? "");
  const [own, setOwn] = useState<string | null>(null);
  const { copied, copy } = useCopy();
  const { busy, error, run } = useSubmit();
  const usable = (Object.keys(VARIANT_LABEL) as LetterVariant[]).filter((v) => v !== "missing" || reply);
  const letter = replyLetter(db, c, today, { variant, senderId: senderId || undefined, points: chosen, days: Number(days) > 0 ? Number(days) : undefined, authority });
  const body = own ?? letter.body;
  const usesPoints = variant !== "reminder" && variant !== "outside" && points.length > 0;
  const command = askClaude(c, variant);
  const save = () =>
    run(async () => {
      const { title, body: _generated, ...meta } = letter;
      onSaved((await action<Draft>("addDraft", { caseId: c.id, title, body, meta })).id);
    });
  // Options rebuild the letter; typed changes are kept until the user drops them.
  const locked = own !== null;
  return (
    <Modal title="Przygotuj pismo" onClose={onClose}>
      {!suggested.length && <div className="muted">Na odpowiedź na ostatnie pismo jest jeszcze czas, więc Cerber nic teraz nie proponuje.</div>}
      <fieldset disabled={locked}>
        <legend>Rodzaj</legend>
        {usable.map((v) => (
          <label key={v} className="radio">
            <input type="radio" checked={variant === v} onChange={() => setVariant(v)} />
            {VARIANT_LABEL[v]}
            {v === suggested[0] && <span className="chip ai">proponowane</span>}
          </label>
        ))}
      </fieldset>
      {usesPoints && (
        <fieldset disabled={locked}>
          <legend>Punkty do poruszenia</legend>
          {points.map((p, i) => (
            <label key={i} className="radio">
              <input type="checkbox" checked={chosen.includes(i)} onChange={(e) => setChosen((x) => (e.target.checked ? [...x, i].sort((a, b) => a - b) : x.filter((y) => y !== i)))} />
              <span>
                {p.point} <span className="muted">({p.answered === "yes" ? "załatwione" : p.answered === "partly" ? "częściowo" : "bez odpowiedzi"})</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      <div className="row">
        <SenderSelect people={db.people} value={senderId} onChange={setSenderId} />
        {variant === "outside" ? (
          <label className="field">
            <span>Nazwa organu</span>
            <input type="text" value={authority} disabled={locked} onChange={(e) => setAuthority(e.target.value)} />
          </label>
        ) : (
          <label className="field">
            <span>Mój termin na odpowiedź, w dniach (opcjonalnie)</span>
            <input type="number" min={1} value={days} disabled={locked} onChange={(e) => setDays(e.target.value)} />
          </label>
        )}
      </div>
      <label className="field">
        <span>Treść</span>
        <textarea className="letter" rows={16} value={body} onChange={(e) => setOwn(e.target.value)} />
      </label>
      {locked && (
        <div className="muted">
          Treść zmieniona ręcznie.{" "}
          <button className="btn link" onClick={() => setOwn(null)}>
            Ułóż od nowa z danych sprawy
          </button>
        </div>
      )}
      <Citations body={body} rules={db.rules} />
      {error && <div className="error">{error}</div>}
      <div className="actions">
        <button className="btn spacer" onClick={() => copy(command)} title={command}>
          <I.Spark size={14} /> {copied === command ? "Skopiowano polecenie" : "Niech napisze Claude"}
        </button>
        <button className="btn" onClick={onClose}>
          Anuluj
        </button>
        <button className="btn primary" disabled={busy || !body.trim() || (variant === "outside" && !authority.trim())} onClick={save}>
          Zapisz projekt
        </button>
      </div>
    </Modal>
  );
}

function DraftEditor({ db, c, d, today, onClose, onSaved }: { db: Db; c: Case; d: Draft; today: string; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState(d.title);
  const [body, setBody] = useState(d.body);
  const [kind, setKind] = useState<EventKind>(d.kind ?? "letter");
  const [addressee, setAddressee] = useState<Addressee>(d.addressee ?? "board");
  const [authority, setAuthority] = useState(d.authority ?? "");
  const [senderId, setSenderId] = useState(d.senderId ?? "");
  const { busy, error, run } = useSubmit();
  const patch = { title, body, kind, addressee, authority: addressee === "external" ? authority : "", senderId };
  const checks = presend(db, c, { ...d, ...patch, editedAt: today }, today).filter((x) => x.level !== "ok");
  return (
    <Modal title="Edytuj pismo" onClose={onClose}>
      <label className="field">
        <span>Tytuł</span>
        <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <div className="row">
        <label className="field">
          <span>Rodzaj</span>
          <select value={kind} onChange={(e) => setKind(e.target.value as EventKind)}>
            {OUTGOING_KINDS.map((k) => (
              <option key={k} value={k}>
                {EVENT_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        <AddresseeSelect value={addressee} onChange={setAddressee} />
        <SenderSelect people={db.people} value={senderId} onChange={setSenderId} />
      </div>
      {addressee === "external" && (
        <label className="field">
          <span>Nazwa organu</span>
          <input type="text" value={authority} onChange={(e) => setAuthority(e.target.value)} />
        </label>
      )}
      <label className="field">
        <span>Treść</span>
        <textarea className="letter" rows={18} value={body} onChange={(e) => setBody(e.target.value)} />
      </label>
      <Checks items={checks} />
      <Citations body={body} rules={db.rules} />
      {error && <div className="error">{error}</div>}
      <div className="actions">
        <button className="btn" onClick={onClose}>
          Anuluj
        </button>
        <button
          className="btn primary"
          disabled={busy || !body.trim() || (addressee === "external" && !authority.trim())}
          onClick={() =>
            run(async () => {
              await action("updateDraft", { caseId: c.id, draftId: d.id, patch });
              onSaved();
            })
          }
        >
          Zapisz
        </button>
      </div>
    </Modal>
  );
}

export function DraftItem({
  db,
  c,
  d,
  today,
  open,
  onToggle,
  copied,
  copy,
  onSent,
  reload,
}: {
  db: Db;
  c: Case;
  d: Draft;
  today: string;
  open: boolean;
  onToggle: (open: boolean) => void;
  copied: string | null;
  copy: (text: string) => Promise<void>;
  onSent: () => void;
  reload: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const { busy, error, run } = useSubmit();
  const checks = d.sentAt || !open ? [] : presend(db, c, d, today);
  const todo = checks.filter((x) => x.level !== "ok").length;
  const body = letterBody(d.body, d.sentAt ?? todayIso());
  const url = `/api/drafts/${c.id}/${d.id}`;
  return (
    <>
      <details id={`draft-${d.id}`} className="draft" open={open} onToggle={(e) => onToggle((e.currentTarget as HTMLDetailsElement).open)}>
        <summary>
          <strong style={{ flex: 1 }}>{d.title}</strong>
          <span className={d.sentAt ? "muted" : "tone-soon"} style={{ fontSize: 12 }}>
            {d.sentAt ? `wysłany ${formatDate(d.sentAt)}` : `${formatDate(d.at.slice(0, 10))} · do wysłania`}
          </span>
        </summary>
        <pre>{body}</pre>
        {!!d.files?.length && (
          <div className="files">
            {d.files.map((f) => (
              <span key={f.id} className="file">
                <a href={fileUrl(f.id)} target="_blank" rel="noreferrer">
                  <I.Clip size={14} /> {f.name}
                </a>
                {!d.sentAt && (
                  <button
                    className="file-x"
                    aria-label={`Usuń ${f.name}`}
                    onClick={() =>
                      run(async () => {
                        await action("removeDraftFile", { caseId: c.id, draftId: d.id, fileId: f.id });
                        await reload();
                      })
                    }
                  >
                    ✕
                  </button>
                )}
              </span>
            ))}
          </div>
        )}
        {checks.length > 0 && (
          <details className="more" open={todo > 0}>
            <summary>{todo ? `Do sprawdzenia przed wysłaniem: ${todo} ${plural(todo, "rzecz", "rzeczy", "rzeczy")}` : "Sprawdzone, można wysłać"}</summary>
            <Checks items={checks} />
          </details>
        )}
        {error && <div className="error">{error}</div>}
        <div className="toolbar" style={{ margin: "10px 0" }}>
          {!d.sentAt && (
            <>
              <button className="btn small primary" onClick={onSent}>
                <I.Send size={14} /> Wysłane
              </button>
              <button className="btn small" onClick={() => setEditing(true)}>
                Edytuj
              </button>
            </>
          )}
          <a className="btn small" href={url} target="_blank" rel="noreferrer" title="Strona do druku; w oknie drukowania można zapisać PDF">
            Drukuj / PDF
          </a>
          <a className="btn small" href={`${url}?format=docx`}>
            DOCX
          </a>
          <button className="btn small" onClick={() => copy(body)}>
            <I.Copy size={14} /> {copied === body ? "Skopiowano" : "Kopiuj"}
          </button>
          {!d.sentAt && (
            <label className="btn small file-pick">
              + Plik
              <input
                type="file"
                multiple
                disabled={busy}
                onChange={(e) => {
                  const files = [...(e.target.files ?? [])];
                  e.target.value = "";
                  if (files.length)
                    void run(async () => {
                      await upload("attachDraftFiles", { caseId: c.id, draftId: d.id }, files);
                      await reload();
                    });
                }}
              />
            </label>
          )}
          <button
            className="btn small danger"
            onClick={() =>
              confirm("Usunąć projekt?") &&
              run(async () => {
                await action("deleteDraft", { caseId: c.id, draftId: d.id });
                await reload();
              })
            }
          >
            Usuń
          </button>
        </div>
      </details>
      {editing && (
        <DraftEditor
          db={db}
          c={c}
          d={d}
          today={today}
          onClose={() => setEditing(false)}
          onSaved={async () => {
            setEditing(false);
            await reload();
          }}
        />
      )}
    </>
  );
}
