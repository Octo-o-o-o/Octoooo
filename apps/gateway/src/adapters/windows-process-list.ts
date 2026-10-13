import { execFileSync } from "node:child_process";
import { join } from "node:path";

// Fixed local query, no user command interpolation. Called only by opt-in
// session observation; command lines are matched in memory and never logged.
export function windowsProcessList(): Array<{ pid: number; command: string }> {
  const executable=join(process.env.SystemRoot ?? "C:\\Windows","System32","WindowsPowerShell","v1.0","powershell.exe");
  const text=execFileSync(executable,["-NoProfile","-NonInteractive","-Command","Get-CimInstance Win32_Process | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress"],{encoding:"utf8",windowsHide:true,timeout:5000,maxBuffer:8*1024*1024});
  const value: unknown=JSON.parse(text);
  if(!Array.isArray(value))throw new Error("Process inventory unavailable");
  return value.flatMap((row: unknown)=>{
    if(typeof row!=="object" || row===null)return [];
    const entry=row as {ProcessId?:unknown;CommandLine?:unknown};
    return typeof entry.ProcessId==="number" && Number.isSafeInteger(entry.ProcessId) && typeof entry.CommandLine==="string" ? [{pid:entry.ProcessId,command:entry.CommandLine}] : [];
  });
}
