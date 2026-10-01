import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

/** Backport only the real NTFS boundary to an archived POSIX-only 1.0 fixture.
 * Historical gateway, store, schema, migrations and authorization stay untouched.
 * POSIX runs continue to exercise the completely unmodified historical source.
 */
export function adaptLegacyWindowsFilesystem(archive: string, root: string): void {
  if(process.platform !== "win32")return;
  for(const name of ["private-fs.ts","windows-private-fs.ts"])copyFileSync(join(root,"apps/gateway/src",name),join(archive,"src",name));
  mkdirSync(join(archive,"artifacts/windows-native"),{recursive:true});
  copyFileSync(join(root,"artifacts/windows-native/anyvia-private-fs.node"),join(archive,"artifacts/windows-native/anyvia-private-fs.node"));
}
