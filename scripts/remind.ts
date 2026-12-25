/**
 * Shows what needs doing today as a Windows notification – for the Task Scheduler, so that a deadline does not pass
 * while Cerber is closed. First it does what the open app does by itself (takes in the watched folder, prepares drafts for
 * missed deadlines); it sends nothing. Elsewhere, or with --print, the text goes to the terminal.
 *
 *   bun run remind
 */
import { spawnSync } from "node:child_process";
import { today } from "../lib/dates";
import { reminder } from "../lib/remind";
import { readDb } from "../lib/server/db";
import { routine } from "../lib/server/routine";

// The text travels in environment variables, never as part of the command.
const TOAST = `
$ErrorActionPreference = 'Stop'
[void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
$xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
$text = $xml.GetElementsByTagName('text')
[void]$text.Item(0).AppendChild($xml.CreateTextNode($env:CERBER_TOAST_TITLE))
[void]$text.Item(1).AppendChild($xml.CreateTextNode($env:CERBER_TOAST_BODY))
$app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show([Windows.UI.Notifications.ToastNotification]::new($xml))
`;

await routine();
const r = reminder(await readDb(), today());
if (!r) console.log("Cerber: nic nie wymaga dziś działania.");
else {
  console.log([r.title, ...r.lines].join("\n"));
  if (process.platform === "win32" && !process.argv.includes("--print")) {
    const res = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(TOAST, "utf16le").toString("base64")], {
      env: { ...process.env, CERBER_TOAST_TITLE: r.title, CERBER_TOAST_BODY: r.lines.slice(0, 3).join("\n") },
      stdio: ["ignore", "ignore", "pipe"],
    });
    if (res.status !== 0) {
      console.error("Nie udało się pokazać powiadomienia Windows.");
      process.exitCode = 1;
    }
  }
}
