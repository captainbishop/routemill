import type { ChildProcess } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";

export async function waitForSolverAvailability(worker: ChildProcess, name: string, available: () => Promise<boolean>) {
  const deadline = performance.now() + 30_000;
  while (performance.now() < deadline) {
    if (worker.exitCode !== null || worker.signalCode !== null) {
      throw new Error(name + " exited before advertising availability (" + (worker.signalCode ?? "code " + worker.exitCode) + ").");
    }
    if (await available()) return;
    await wait(100);
  }
  throw new Error(name + " did not advertise availability within 30 seconds.");
}
