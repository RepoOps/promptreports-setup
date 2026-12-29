// 20.5: the nightly pass as a background job the operating system runs: Task Scheduler,
// launchd or a systemd user timer. `undo` removes it. The command comes from the engine.
import { join } from "node:path";

export const JOB_NAME = "promptreports-nightly";

function q(s) { return `"${String(s).replace(/"/g, "")}"`; }

export function jobFor({ platform = process.platform, home, command }) {
  const cmdline = command.map(q).join(" ");
  if (platform === "win32") {
    return { platform, name: JOB_NAME, install: ["schtasks", "/Create", "/F", "/SC", "DAILY", "/ST", "03:30", "/TN", JOB_NAME, "/TR", cmdline], remove: ["schtasks", "/Delete", "/F", "/TN", JOB_NAME], files: [] };
  }
  if (platform === "darwin") {
    const plist = join(home, "Library", "LaunchAgents", `ai.promptreports.nightly.plist`);
    const args = command.map((c) => `    <string>${String(c).replace(/[<>&]/g, "")}</string>`).join("\n");
    const text = `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict>\n  <key>Label</key><string>ai.promptreports.nightly</string>\n  <key>ProgramArguments</key><array>\n${args}\n  </array>\n  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>3</integer><key>Minute</key><integer>30</integer></dict>\n</dict></plist>\n`;
    return { platform, name: JOB_NAME, files: [{ path: plist, text }], install: ["launchctl", "load", plist], remove: ["launchctl", "unload", plist] };
  }
  const dir = join(home, ".config", "systemd", "user");
  return {
    platform, name: JOB_NAME,
    files: [
      { path: join(dir, `${JOB_NAME}.service`), text: `[Unit]\nDescription=PromptReports nightly brain pass\n[Service]\nType=oneshot\nExecStart=${cmdline}\n` },
      { path: join(dir, `${JOB_NAME}.timer`), text: `[Unit]\nDescription=PromptReports nightly brain pass\n[Timer]\nOnCalendar=*-*-* 03:30:00\nPersistent=true\n[Install]\nWantedBy=timers.target\n` },
    ],
    install: ["systemctl", "--user", "enable", "--now", `${JOB_NAME}.timer`],
    remove: ["systemctl", "--user", "disable", "--now", `${JOB_NAME}.timer`],
  };
}
