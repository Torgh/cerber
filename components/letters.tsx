"use client";
import { useMemo, useRef, useState } from "react";
import { checkCitations, CITATION_LABEL } from "@/lib/citations";
import { formatDate, plural, today as todayIso } from "@/lib/dates";
import { excuseByKey, excuseCaution, excusesIn } from "@/lib/excuses";
import { bestSender, filingRule, lastReply, memberNeeded } from "@/lib/filing";
import { LAWS } from "@/lib/laws";
import { askClaude, caseSupport, ccFor, DAYS_VARIANTS, firstLetter, jointCases, JOINT_VARIANTS, letterBody, replyLetter, suggestedVariants, VARIANT_LABEL, withCc, withGroup, type LetterVariant } from "@/lib/letters";
import { ccEmails, draftVersion, emailOf, packagePlan, validEmail } from "@/lib/package";
import { emptyFields, presend } from "@/lib/presend";
import { scopedDb } from "@/lib/scope";
import { pointLabel } from "@/lib/status";
import { demandsFor, guessTopic, guessUrgent, ownRules, pointSupport, topicBasis, topicByKey, TOPICS, type Support } from "@/lib/topics";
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
  type ExcuseKey,
  type InboxItem,
  type Person,
  type RulesDoc,
} from "@/lib/types";
import { action, downloadLaw, fileUrl, sendLetter, upload } from "./api";
import { Checks } from "./Checks";
import { CancelButton, Modal, useSubmit } from "./forms";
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

const CC_ORGANS: Addressee[] = ["admin", "board", "council"];

/** "Do wiadomości": who else in the cooperative gets the letter. */
function CcSelect({ value, to, disabled, onChange }: { value: Addressee[]; to: Addressee; disabled?: boolean; onChange: (cc: Addressee[]) => void }) {
  return (
    <fieldset disabled={disabled}>
      <legend>Do wiadomości (DW)</legend>
      <div className="toolbar">
        {CC_ORGANS.filter((x) => x !== to).map((x) => (
          <label key={x} className="radio">
            <input type="checkbox" checked={value.includes(x)} onChange={(e) => onChange(e.target.checked ? [...value, x] : value.filter((y) => y !== x))} />
            {ADDRESSEE_LABEL[x]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Neighbours who support the letter. null: an ordinary letter. */
function GroupField({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  return (
    <fieldset>
      <legend>Sąsiedzi</legend>
      <label className="radio">
        <input type="checkbox" checked={value !== null} onChange={(e) => onChange(e.target.checked ? "" : null)} />
        Pismo zbiorowe, z listą podpisów
      </label>
      {value !== null && (
        <label className="field">
          <span>Kto podpisze (niewymagane; każda osoba w osobnej linii: imię i nazwisko, adres)</span>
          <textarea rows={4} value={value} onChange={(e) => onChange(e.target.value)} />
          <span className="muted">Zapisany projekt będzie miał przycisk „Lista podpisów” z arkuszem do druku. Na liście są też puste wiersze.</span>
        </label>
      )}
    </fieldset>
  );
}

const groupOf = (value: string | null) => (value === null ? null : lines(value));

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

/** The start of a paragraph, cut at a word: enough to tell what it is about. */
function snippet(text: string, max = 110): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max).replace(/\s+\S*$/, "")}…`;
}

function RuleOption({ rule, checked, onChange }: { rule: Support; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="basis">
      <label className="radio">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span>
          {rule.cite}
          {rule.claim ? <span className="muted">: {rule.claim}</span> : <span className="muted">: {snippet(rule.text)}</span>}
          {rule.optional && <span className="muted"> (zaznacz, jeśli dotyczy)</span>}
        </span>
      </label>
      <details>
        <summary className="muted">treść</summary>
        <div className="section-text">{rule.text}</div>
      </details>
    </div>
  );
}

interface RulePick extends Support {
  own?: boolean;
}

/** New case: describe the problem, check what to ask for and why, get the letter. */
export function NewCase({ db: all, incoming, reload, onClose, onSaved }: { db: Db; incoming?: InboxItem; reload: () => Promise<void>; onClose: () => void; onSaved: (id: number) => void }) {
  const db = useMemo(() => scopedDb(all), [all]);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [title, setTitle] = useState(incoming?.subject ?? incoming?.note?.split("\n")[0].slice(0, 80) ?? "");
  const [facts, setFacts] = useState(incoming?.note ?? (incoming?.kind === "mail" ? (incoming.text?.slice(0, 1500) ?? "") : ""));
  const [files, setFiles] = useState<File[]>([]);
  const [topicKey, setTopicKey] = useState("");
  const [category, setCategory] = useState<Category | "">("");
  const [urgent, setUrgent] = useState<boolean | null>(null);
  const [addressee, setAddressee] = useState<Addressee | "">("");
  const [authority, setAuthority] = useState("");
  const [cc, setCc] = useState<Addressee[]>([]);
  const [group, setGroup] = useState<string | null>(null);
  const member = db.people.find((p) => p.role === "member");
  const [senderId, setSenderId] = useState(member?.id ?? db.people[0]?.id ?? "");
  const [demands, setDemands] = useState("");
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [letter, setLetter] = useState({ title: "", body: "" });
  /** The letter as Cerber wrote it, to tell the user's own changes from it. */
  const composed = useRef({ title: "", body: "" });
  const [downloading, setDownloading] = useState(false);
  const { busy, error, run } = useSubmit();

  const guess = useMemo(() => guessTopic(title, facts), [title, facts]);
  const topic = topicByKey(topicKey) ?? guess;
  const cat = category || topic.category;
  const to = addressee || topic.addressee;
  const isUrgent = urgent ?? guessUrgent(topic, title, facts);
  const { support, missing } = useMemo(() => topicBasis(topic, db.rules), [topic, db.rules]);
  const own = useMemo<RulePick[]>(
    () => ownRules(db.rules, topic, `${title} ${facts}`).map((x) => ({ ...x, own: true })),
    [db.rules, topic, title, facts],
  );
  const options: RulePick[] = [...support, ...own];
  const isPicked = (s: RulePick) => picked[s.cite] ?? !(s.own || s.optional); // the cooperative's own rules only after a look
  const add = (more: File[]) => setFiles((f) => [...f, ...more]);

  const base = { title: title.trim(), category: cat, description: facts, urgent: isUrgent, topic: topic.key };
  const toStep2 = () => {
    const untouched = (t: (typeof TOPICS)[number]) => [t.demands, ...(t.narrow ?? []).map((x) => x.demands)].some((d) => d.join("\n") === demands);
    if (!demands || TOPICS.some(untouched)) setDemands(demandsFor(topic, title, facts).join("\n"));
    setStep(2);
  };
  const toStep3 = () => {
    const l = firstLetter(db, {
      title: title.trim(),
      category: cat,
      addressee: to,
      cc: to === "external" ? undefined : cc,
      authority: to === "external" ? authority : undefined,
      senderId: senderId || undefined,
      facts,
      demands: lines(demands),
      support: options.filter(isPicked),
      attachments: [...(incoming?.files ?? []), ...files].map((f) => f.name),
    });
    const fresh = { title: l.title, body: withGroup(l.body, group !== null, l.cc) };
    const before = composed.current;
    const edited = letter.title !== before.title || letter.body !== before.body;
    const same = fresh.title === before.title && fresh.body === before.body;
    // Going back and forth must not throw away what the user wrote into the letter.
    if (!edited || (!same && confirm("Dane pisma się zmieniły, a jego treść poprawiono ręcznie. Ułożyć pismo od nowa? Ręczne poprawki przepadną. „Anuluj” zostawia Twoją treść."))) {
      composed.current = fresh;
      setLetter(fresh);
    }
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
        { ...base, inboxId: incoming?.id, draft: { ...letter, kind: "submitted", group: groupOf(group) ?? undefined, addressee: to, cc: to === "external" ? undefined : cc, authority: to === "external" ? authority : undefined, senderId: senderId || undefined } },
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
              {incoming?.files.map((f) => (
                <span key={f.id} className="file">
                  <a href={fileUrl(f.id)} target="_blank" rel="noreferrer">
                    {f.name}
                  </a>
                </span>
              ))}
              {!files.length && !incoming && <span className="muted">albo upuść je tutaj</span>}
            </div>
          </div>
          {topic.note && <p className="muted">{topic.note}</p>}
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
          {to !== "external" && <CcSelect value={cc} to={to} onChange={setCc} />}
          <GroupField value={group} onChange={setGroup} />
          <label className="field">
            <span>Czego żądam (każde żądanie w osobnej linii)</span>
            <textarea rows={6} value={demands} onChange={(e) => setDemands(e.target.value)} />
          </label>
          <fieldset>
            <legend>Podstawa</legend>
            {options.map((s) => (
              <RuleOption key={s.cite} rule={s} checked={isPicked(s)} onChange={(on) => setPicked((p) => ({ ...p, [s.cite]: on }))} />
            ))}
            {to !== "external" && filingRule(db, cat)?.template && <div className="muted">Pismo powstanie na wzorze spółdzielni ({filingRule(db, cat)!.source}). Zaznaczone przepisy do niego nie trafią.</div>}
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
          <button className="btn spacer" disabled={busy || !title.trim() || files.length > 0 || !!incoming} title={files.length || incoming ? "Pliki zapiszą się razem z pismem" : "Gdy pismo już wysłano albo jeszcze go nie potrzebujesz"} onClick={saveCase}>
            Zapisz bez pisma
          </button>
        ) : (
          <button className="btn spacer" onClick={() => setStep(step === 3 ? 2 : 1)}>
            Wstecz
          </button>
        )}
        <CancelButton />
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

/** Variants without a choice of provisions. */
const PLAIN: LetterVariant[] = ["inquiry", "form", "outside", "claim"];

/** A letter in an open case, put together from its timeline and the analysis of the last reply. */
export function Compose({ db: all, c, today, initial, reload, onClose, onSaved }: { db: Db; c: Case; today: string; initial?: LetterVariant; reload: () => Promise<void>; onClose: () => void; onSaved: (draftId: string) => void }) {
  const db = useMemo(() => scopedDb(all, c), [all, c]);
  const suggested = suggestedVariants(c, today);
  const [variant, setVariant] = useState<LetterVariant>(initial ?? suggested[0] ?? "reminder");
  const reply = lastReply(c);
  const points = reply?.analysis?.points ?? [];
  const [chosen, setChosen] = useState<number[]>(() => points.flatMap((p, i) => (p.answered === "yes" ? [] : [i])));
  const [senderId, setSenderId] = useState(bestSender(db, c) ?? db.people.find((p) => p.role === "member")?.id ?? "");
  const [days, setDays] = useState("");
  const [authority, setAuthority] = useState(topicByKey(c.topic)?.outside?.name ?? "");
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [pointBasis, setPointBasis] = useState<Record<number, string[]>>({});
  const found = useMemo(() => excusesIn(reply), [reply]);
  const [excuses, setExcuses] = useState<ExcuseKey[]>(() => found.filter((x) => x.saved).map((x) => x.key));
  const [also, setAlso] = useState<number[]>([]);
  const [cc, setCc] = useState<Addressee[] | undefined>(); // until changed: as in the last letter
  const [own, setOwn] = useState<string | null>(null);
  const { copied, copy } = useCopy();
  const { busy, error, run } = useSubmit();

  const guess = useMemo(() => guessTopic(c.title, c.description), [c.title, c.description]);
  const topic = topicByKey(c.topic) ?? guess;
  const options = useMemo<RulePick[]>(
    () => [...topicBasis(topic, db.rules).support, ...ownRules(db.rules, topic, `${c.title} ${c.description ?? ""}`, 4).map((x) => ({ ...x, own: true }))],
    [topic, db.rules, c.title, c.description],
  );
  // Nothing is ticked for a topic that is only a guess.
  const isPicked = (s: RulePick) => picked[s.cite] ?? (!!c.topic && !s.own && !s.optional);
  const perPoint = useMemo(() => (reply?.analysis?.points ?? []).map((p) => pointSupport(db.rules, topic, p.point)), [reply, db.rules, topic]);

  const joint = useMemo(() => jointCases(db, c), [db, c]);
  const canJoin = JOINT_VARIANTS.includes(variant) && joint.length > 0;
  const others = canJoin ? joint.filter((x) => also.includes(x.id)) : [];
  const usable = (Object.keys(VARIANT_LABEL) as LetterVariant[]).filter((v) => (v !== "missing" || reply) && (v !== "form" || filingRule(db, c.category)?.template) && (v !== "claim" || !!c.costs?.length));
  const letter = replyLetter(db, c, today, {
    variant,
    cc,
    senderId: senderId || undefined,
    points: chosen,
    pointBasis,
    support: [...options.filter(isPicked), ...others.flatMap((x) => caseSupport(db, x))],
    excuses,
    days: Number(days) > 0 ? Number(days) : undefined,
    authority,
    also: others,
  });
  const body = own ?? letter.body;
  const usesPoints = !["reminder", "outside", "claim"].includes(variant) && points.length > 0;
  const answersBack = ["missing", "board", "council", "assembly"].includes(variant);
  const command = askClaude(c, variant);
  const member = memberNeeded(db, c);
  const waiting = c.drafts.filter((d) => !d.sentAt);
  const findings = [...(reply?.analysis?.issues ?? []).map((x) => `${x.text}${x.source ? ` (${x.source})` : ""}`), ...(reply?.analysis?.nextStep ? [`Następny krok: ${reply.analysis.nextStep}`] : [])];
  const cautions = found.flatMap((x) => excuseCaution(x.key, db, c) ?? []);
  const save = () =>
    run(async () => {
      const { title, body: _generated, ...meta } = letter;
      onSaved((await action<Draft>("addDraft", { caseId: c.id, title, body, meta })).id);
    });
  const confirmTopic = () =>
    run(async () => {
      await action("updateCase", { caseId: c.id, patch: { topic: guess.key } });
      await reload();
    });
  const toggle = <T,>(list: T[], x: T, on: boolean) => (on ? [...list, x] : list.filter((y) => y !== x));
  // Options rebuild the letter; typed changes are kept until the user drops them.
  const locked = own !== null;
  return (
    <Modal title="Przygotuj pismo" onClose={onClose}>
      {!suggested.length && <div className="muted">Na odpowiedź na ostatnie pismo jest jeszcze czas, więc Cerber nic teraz nie proponuje.</div>}
      {waiting.length > 0 && <div className="muted">W tej sprawie czeka już niewysłany projekt: {waiting.map((d) => `„${d.title}”`).join(", ")}.</div>}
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
      {(findings.length > 0 || cautions.length > 0) && (
        <details className="more" open>
          <summary>Z analizy ostatniej odpowiedzi (tylko dla Ciebie)</summary>
          <ul className="more-body">
            {[...cautions, ...findings].map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </details>
      )}
      {usesPoints && (
        <fieldset disabled={locked}>
          <legend>Punkty do poruszenia</legend>
          {points.map((p, i) => (
            <div key={i}>
              <label className="radio">
                <input type="checkbox" checked={chosen.includes(i)} onChange={(e) => setChosen((x) => toggle(x, i, e.target.checked).sort((a, b) => a - b))} />
                <span>
                  {p.point} <span className="muted">({pointLabel(p)})</span>
                </span>
              </label>
              {chosen.includes(i) && variant !== "form" && perPoint[i].length > 0 && (
                <details className="more sub-options">
                  <summary>
                    Przepisy do tego punktu{pointBasis[i]?.length ? `: ${pointBasis[i].length}` : ""}
                  </summary>
                  {perPoint[i].map((s) => (
                    <RuleOption key={s.cite} rule={s} checked={!!pointBasis[i]?.includes(s.cite)} onChange={(on) => setPointBasis((x) => ({ ...x, [i]: toggle(x[i] ?? [], s.cite, on) }))} />
                  ))}
                </details>
              )}
            </div>
          ))}
        </fieldset>
      )}
      {answersBack && found.length > 0 && (
        <fieldset disabled={locked}>
          <legend>Argumenty spółdzielni, na które odpowiem</legend>
          {found.map(({ key, saved }) => {
            const x = excuseByKey(key);
            return (
              <label key={key} className="radio">
                <input type="checkbox" checked={excuses.includes(key)} onChange={(e) => setExcuses((l) => toggle(l, key, e.target.checked))} />
                <span>
                  {x.label}
                  {!saved && <span className="muted"> (rozpoznane, sprawdź)</span>}
                  <span className="muted">: {x.text}</span>
                </span>
              </label>
            );
          })}
        </fieldset>
      )}
      {!PLAIN.includes(variant) && (
        <fieldset disabled={locked}>
          <legend>Podstawa prawna</legend>
          {!c.topic && (
            <div className="muted">
              Temat sprawy nie jest zapisany. Prawdopodobny: {guess.label}.{" "}
              <button type="button" className="btn small" disabled={busy} onClick={confirmTopic}>
                Potwierdź temat
              </button>
            </div>
          )}
          {options.map((s) => (
            <RuleOption key={s.cite} rule={s} checked={isPicked(s)} onChange={(on) => setPicked((x) => ({ ...x, [s.cite]: on }))} />
          ))}
          {!options.length && <div className="muted">Brak przepisów dla tego tematu w bazie. Ustawy pobierzesz w Regulaminach.</div>}
        </fieldset>
      )}
      {canJoin && (
        <fieldset disabled={locked}>
          <legend>Ujmij w tym samym piśmie</legend>
          {joint.map((x) => (
            <label key={x.id} className="radio">
              <input type="checkbox" checked={also.includes(x.id)} onChange={(e) => setAlso((l) => toggle(l, x.id, e.target.checked))} />#{x.id} {x.title}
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
        ) : DAYS_VARIANTS.includes(variant) ? (
          <div className="field-like">
            <span id="reply-days">Mój termin na odpowiedź, w dniach (opcjonalnie)</span>
            <div className="toolbar">
              <input aria-labelledby="reply-days" type="number" min={1} style={{ width: 90 }} value={days} disabled={locked} onChange={(e) => setDays(e.target.value)} />
              {[7, 14, 30].map((n) => (
                <button key={n} type="button" className="btn small" disabled={locked} onClick={() => setDays(String(n))}>
                  {n}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
      {variant !== "outside" && <CcSelect value={cc ?? letter.cc ?? []} to={letter.addressee ?? "board"} disabled={locked} onChange={setCc} />}
      {member && variant !== "outside" && db.people.find((p) => p.id === senderId)?.role !== "member" && <div className="tone-soon">Takie pismo powinien złożyć członek ({member}). Wybierz go jako nadawcę.</div>}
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
        <CancelButton />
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
  const [cc, setCc] = useState<Addressee[]>(d.cc ?? []);
  const [group, setGroup] = useState<string | null>(d.group ? d.group.join("\n") : null);
  const [days, setDays] = useState(d.replyDays ? String(d.replyDays) : "");
  const { busy, error, run } = useSubmit();
  const patch = { title, body, kind, addressee, group: groupOf(group), cc: addressee === "external" ? [] : ccFor(cc, addressee), authority: addressee === "external" ? authority : "", senderId, replyDays: Number(days) > 0 ? Number(days) : 0 };
  const checks = presend(db, c, { ...d, ...patch, group: patch.group ?? undefined, replyDays: patch.replyDays || undefined, editedAt: today }, today).filter((x) => x.level !== "ok");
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
      {addressee !== "external" && (
        <CcSelect
          value={cc}
          to={addressee}
          onChange={(x) => {
            setCc(x);
            setBody((b) => withCc(b, ccFor(x, addressee)));
          }}
        />
      )}
      <GroupField
        value={group}
        onChange={(x) => {
          setGroup(x);
          setBody((b) => withGroup(b, x !== null, addressee === "external" ? [] : ccFor(cc, addressee)));
        }}
      />
      <label className="field">
        <span>Termin podany w piśmie, w dniach (po wysłaniu Cerber będzie go pilnował)</span>
        <input type="number" min={1} style={{ width: 90 }} value={days} onChange={(e) => setDays(e.target.value)} />
      </label>
      <label className="field">
        <span>Treść</span>
        <textarea className="letter" rows={18} value={body} onChange={(e) => setBody(e.target.value)} />
      </label>
      <Checks items={checks} />
      <Citations body={body} rules={db.rules} />
      {error && <div className="error">{error}</div>}
      <div className="actions">
        <CancelButton />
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

/** The last look before a letter leaves: who gets it, what is attached, what is still doubtful. Nothing goes out before the click here. */
function SendForm({ db, c, d, today, from, onClose, onSent }: { db: Db; c: Case; d: Draft; today: string; from: string; onClose: () => void; onSent: () => void }) {
  const [seen] = useState(d); // the version on the screen is the one that goes out
  const known = emailOf(db, seen);
  const cc = ccEmails(db, seen);
  const [typed, setTyped] = useState("");
  const [sure, setSure] = useState(false);
  const { busy, error, run } = useSubmit();
  const plan = packagePlan(db, c, seen);
  const files = [...plan.files, ...plan.apart];
  const checks = presend(db, c, seen, today).filter((x) => x.level !== "ok");
  const to = known ?? typed.trim();
  return (
    <Modal title="Wyślij e-mailem" onClose={onClose}>
      <dl className="send-info">
        <dt>Od</dt>
        <dd>{from}</dd>
        <dt>Do</dt>
        <dd>
          {known ?? <input type="email" aria-label="Adres odbiorcy" placeholder="adres e-mail odbiorcy" value={typed} onChange={(e) => setTyped(e.target.value)} />}
          {!known && seen.addressee !== "external" && <div className="muted">Adres spółdzielni zapiszesz na stałe w Regulaminach, w danych do nagłówka pism.</div>}
        </dd>
        {cc.length > 0 && (
          <>
            <dt>DW</dt>
            <dd>{cc.join(", ")}</dd>
          </>
        )}
        <dt>Temat</dt>
        <dd>{seen.title}</dd>
        <dt>Załączniki</dt>
        <dd>Pismo w PDF{files.length ? `, a w nim lub obok: ${files.map((f) => f.name).join(", ")}` : ""}{plan.chronologies.length ? ", zestawienie przebiegu sprawy" : ""}</dd>
      </dl>
      <pre className="send-body">{letterBody(seen.body, today)}</pre>
      {checks.length > 0 && <Checks items={checks} />}
      <label className="radio">
        <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />
        <span>Pismo i odbiorcy się zgadzają</span>
      </label>
      {error && <div className="error">{error}</div>}
      <div className="actions">
        <CancelButton />
        <button
          className="btn primary"
          disabled={busy || !sure || !validEmail(to)}
          onClick={() =>
            run(async () => {
              await sendLetter({ caseId: c.id, draftId: seen.id, version: draftVersion(seen), to, cc });
              onSent();
            })
          }
        >
          <I.Send size={14} /> {busy ? "Wysyłanie…" : "Wyślij teraz"}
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
  mailFrom,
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
  mailFrom: string | null;
  onSent: () => void;
  reload: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [sending, setSending] = useState(false);
  const [reading, setReading] = useState(false);
  const { busy, error, run } = useSubmit();
  const checks = d.sentAt || !open ? [] : presend(db, c, d, today);
  const todo = checks.filter((x) => x.level !== "ok").length;
  const body = letterBody(d.body, d.sentAt ?? todayIso());
  const url = `/api/drafts/${c.id}/${d.id}`;
  const blank = !d.sentAt && emptyFields(d.body).length > 0;
  return (
    <>
      <details id={`draft-${d.id}`} className="draft" open={open} onToggle={(e) => onToggle((e.currentTarget as HTMLDetailsElement).open)}>
        <summary>
          <strong style={{ flex: 1 }}>{d.title}</strong>
          <span className={d.sentAt ? "muted" : "tone-soon"} style={{ fontSize: 12 }}>
            {d.sentAt ? `wysłany ${formatDate(d.sentAt)}` : `${formatDate(d.at.slice(0, 10))} · ${d.auto && !d.editedAt ? "przygotowany przez Cerbera, sprawdź" : "do wysłania"}`}
          </span>
        </summary>
        <pre>{body}</pre>
        {!!d.also?.length && <div className="muted">Dotyczy też spraw: {d.also.map((id) => `#${id}`).join(", ")}. Po wysłaniu pismo trafi także tam.</div>}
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
              {mailFrom && !blank && (
                <button className="btn small primary" onClick={() => setSending(true)}>
                  <I.Send size={14} /> Wyślij e-mailem…
                </button>
              )}
              <button className={`btn small${mailFrom && !blank ? "" : " primary"}`} onClick={onSent} title="Pismo wysłane poza Cerberem: trafi na oś czasu">
                {!(mailFrom && !blank) && <I.Send size={14} />} Wysłane
              </button>
              <button className="btn small" onClick={() => setEditing(true)}>
                Edytuj
              </button>
            </>
          )}
          <button className="btn small" onClick={() => setReading(true)}>
            Czytaj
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
        </div>
        <details className="more">
          <summary>Druk, PDF i inne</summary>
          <div className="toolbar" style={{ margin: "6px 0 10px" }}>
            <a className="btn small" href={url} target="_blank" rel="noreferrer" title="Samo pismo, strona do druku">
              Drukuj
            </a>
            {d.group && (
              <a className="btn small" href={`${url}?format=signatures`} target="_blank" rel="noreferrer" title="Arkusz do druku, na podpisy sąsiadów">
                Lista podpisów
              </a>
            )}
            {blank ? (
              <>
                <button className="btn small" disabled title="Najpierw uzupełnij puste miejsca">
                  PDF z załącznikami
                </button>
                <button className="btn small" disabled title="Najpierw uzupełnij puste miejsca">
                  E-mail
                </button>
              </>
            ) : (
              <>
                <a className="btn small" href={`${url}?format=pdf`} title="Pismo i załączniki w jednym pliku; przy skardze także wcześniejsza korespondencja i zestawienie przebiegu sprawy">
                  PDF z załącznikami
                </a>
                <a className="btn small" href={`${url}?format=eml`} title="Gotowy e-mail z tym plikiem, do otwarcia w programie pocztowym">
                  E-mail
                </a>
              </>
            )}
            <a className="btn small" href={`${url}?format=docx`}>
              DOCX
            </a>
            <button className="btn small" onClick={() => copy(body)}>
              <I.Copy size={14} /> {copied === body ? "Skopiowano" : "Kopiuj"}
            </button>
            <button
              className="btn small danger"
              onClick={() =>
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
      </details>
      {reading && (
        <Modal title={d.title} onClose={() => setReading(false)} wide>
          <pre className="reader">{body}</pre>
          <div className="actions">
            <button className="btn" onClick={() => setReading(false)}>
              Zamknij
            </button>
          </div>
        </Modal>
      )}
      {sending && mailFrom && (
        <SendForm
          db={db}
          c={c}
          d={d}
          today={today}
          from={mailFrom}
          onClose={() => setSending(false)}
          onSent={async () => {
            setSending(false);
            await reload();
          }}
        />
      )}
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
