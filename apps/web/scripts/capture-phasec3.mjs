import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { setRestart } from "./radar-journey.mjs";
const root = fileURLToPath(new URL("../../../", import.meta.url));
const tmp = await mkdtemp(join(tmpdir(), "gt-c3-qa-"));
let proc;
const url = "http://127.0.0.1:8000/api/account/radar";
async function stop() {
  if (proc && proc.exitCode === null && proc.signalCode === null) {
    const finished = once(proc, "exit");
    proc.stdin.end("stop\n");
    await finished;
  }
}
async function restart() {
  await stop();
  if (await fetch(url).catch(() => null)) throw Error("Local test port 8000 already occupied");
  proc = spawn("python", ["-m", "scripts.radar_qa", tmp], {
    cwd: root,
    windowsHide: true,
    stdio: ["pipe", "inherit", "inherit"],
  });
  for (let i = 0; i < 160 && proc.exitCode === null; i++) {
    await delay(200);
    if ((await fetch(url).catch(() => null))?.status === 405) return;
  }
  throw Error("Isolated radar server failed to start");
}
try {
  await restart();
  setRestart(restart);
  process.env.GT_C3_CAPTURE = "yes";
  await import("./capture-phasec2.mjs");
} finally {
  await stop();
}
