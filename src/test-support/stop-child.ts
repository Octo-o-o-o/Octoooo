import type { ChildProcess } from "node:child_process";

export function testChildStopper(child: ChildProcess): () => Promise<void> {
  const closed = new Promise<void>(resolve => child.once("close", () => resolve()));
  return async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
      await Promise.race([closed, new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Test child did not close after termination")), 5000);
      })]);
    } finally { clearTimeout(timer); }
  };
}
