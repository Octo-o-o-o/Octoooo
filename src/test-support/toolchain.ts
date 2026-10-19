import { existsSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";

// Launch the actual pnpm JS CLI with Node on Windows, without cmd.exe or shell
// interpolation (arguments in these tests include paths and invalid options).
export function pnpmInvocation(args: string[]): [string, string[]] {
  if (process.platform !== "win32") return ["pnpm",args];
  const directories = [process.env.PNPM_HOME, ...(process.env.PATH ?? "").split(delimiter)].filter((p): p is string => !!p);
  const candidates=[process.env.npm_execpath,process.env.ANYVIA_TEST_PNPM_CLI,
    ...directories.flatMap(p => [join(p, "node_modules/pnpm/bin/pnpm.cjs"),join(p,"node_modules/pnpm/bin/pnpm.mjs"), join(p, "../pnpm/bin/pnpm.cjs"),join(p,"../pnpm/bin/pnpm.mjs")])];
  const script=candidates.find((p): p is string=>!!p && /\.(c?js|mjs)$/i.test(p) && existsSync(p));
  if(script)return [process.execPath,["--",script,...args]];
  const executable=directories.map(p=>join(p,"pnpm.exe")).find(p=>existsSync(p));
  if(executable)return [executable,args];
  throw new Error("Set ANYVIA_TEST_PNPM_CLI to the pinned pnpm.cjs toolchain path");
}

export function npmInvocation(args: string[]): [string, string[]] {
  if (process.platform !== "win32") return ["npm", args];
  return [process.execPath, [join(dirname(process.execPath), "node_modules/npm/bin/npm-cli.js"), ...args]];
}
