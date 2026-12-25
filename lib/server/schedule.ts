import "server-only";
/** The daily reminder as a task of the Windows Task Scheduler. It is created only when the user asks for it in the app. */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { OpError } from "../ops";
import { dataDir } from "./db";

export const TASK = "Cerber - przypomnienia";
export const DEFAULT_TIME = "09:00";

export interface ReminderState {
  /** Only Windows has the scheduler and the notification. */
  supported: boolean;
  enabled: boolean;
  time?: string;
}

/** Runs a PowerShell script and gives its output; tests pass their own. */
export type Shell = (script: string) => Promise<string>;

const encoded = (script: string) => Buffer.from(script, "utf16le").toString("base64");

const powershell: Shell = (script) =>
  new Promise((resolve, reject) => {
    const p = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded(script)], { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    p.stdout.on("data", (x) => (out += x));
    p.on("error", reject);
    p.on("close", (code) => (code === 0 ? resolve(out.trim()) : reject(new Error(`PowerShell: ${code}`))));
  });

/** Text as a PowerShell literal; its single quotes include the typographic ones. */
const quoted = (s: string) => `'${s.replace(/['‘’‚‛]/g, "$&$&")}'`;

export function findBun(env: Record<string, string | undefined> = process.env): string | undefined {
  const dirs = [join(homedir(), ".bun", "bin"), ...(env.PATH ?? env.Path ?? "").split(delimiter).filter(Boolean)];
  return dirs.map((d) => join(d, "bun.exe")).find((p) => existsSync(p));
}

/** What the task runs, in a hidden window: the same data and the same watched folder as the open app. */
export function taskCommand(o: { bun: string; root: string; data: string; inbox?: string }): string {
  return [
    `$env:CERBER_DATA_DIR = ${quoted(o.data)}`,
    ...(o.inbox ? [`$env:CERBER_INBOX_DIR = ${quoted(o.inbox)}`] : []),
    `Set-Location -LiteralPath ${quoted(o.root)}`,
    `& ${quoted(o.bun)} ${quoted(join(o.root, "scripts", "remind.ts"))}`,
    "exit $LASTEXITCODE",
  ].join("\n");
}

export function registerScript(time: string, command: string): string {
  return `$ErrorActionPreference = 'Stop'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument '-NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand ${encoded(command)}'
$trigger = New-ScheduledTaskTrigger -Daily -At '${time}'
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
Register-ScheduledTask -TaskName '${TASK}' -Description 'Cerber: co wymaga dzis dzialania. Wylaczysz to w aplikacji.' -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null`;
}

const STATUS = `$t = Get-ScheduledTask -TaskName '${TASK}' -ErrorAction SilentlyContinue
if ($t -and $t.State -ne 'Disabled') { ([datetime]$t.Triggers[0].StartBoundary).ToString('HH:mm', [Globalization.CultureInfo]::InvariantCulture) }
exit 0`;

const REMOVE = `$ErrorActionPreference = 'Stop'
if (Get-ScheduledTask -TaskName '${TASK}' -ErrorAction SilentlyContinue) { Unregister-ScheduledTask -TaskName '${TASK}' -Confirm:$false }`;

interface Deps {
  shell?: Shell;
  platform?: string;
  bun?: string;
}

export async function reminderState({ shell = powershell, platform = process.platform }: Deps = {}): Promise<ReminderState> {
  if (platform !== "win32") return { supported: false, enabled: false };
  const time = await shell(STATUS).catch(() => "");
  return /^\d\d:\d\d$/.test(time) ? { supported: true, enabled: true, time } : { supported: true, enabled: false };
}

/** Turns the reminder on at a time of day; null turns it off. */
export async function setReminder(time: string | null, deps: Deps = {}): Promise<ReminderState> {
  const { shell = powershell, platform = process.platform, bun = findBun() } = deps;
  if (platform !== "win32") throw new OpError("Codzienne przypomnienie działa tylko w Windows. Gdzie indziej uruchamiaj „bun run remind --print” z crona.");
  if (time !== null) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new OpError("Podaj godzinę, np. 09:00.");
    if (!bun) throw new OpError("Nie znaleziono programu Bun, który uruchamia przypomnienie. Zainstaluj go ze strony bun.sh.");
  }
  const root = process.cwd();
  const script = time === null ? REMOVE : registerScript(time, taskCommand({ bun: bun!, root, data: dataDir(), inbox: process.env.CERBER_INBOX_DIR?.trim() || undefined }));
  await shell(script).catch(() => {
    throw new OpError(time === null ? "Nie udało się wyłączyć przypomnienia w Harmonogramie zadań." : "Nie udało się dodać przypomnienia do Harmonogramu zadań.", 500);
  });
  return reminderState({ shell, platform });
}
