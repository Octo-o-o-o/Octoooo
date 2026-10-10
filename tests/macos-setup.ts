import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";

// macOS exposes TMPDIR through /var, a symlink to /private/var. Create test
// fixtures under its canonical path so production no-symlink checks stay strict.
if (process.platform === "darwin") process.env.TMPDIR = realpathSync(tmpdir());
