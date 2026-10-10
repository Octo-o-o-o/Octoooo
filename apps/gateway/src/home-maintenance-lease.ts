import {join,resolve} from "node:path";
import {realpathSync} from "node:fs";
import {RuntimeWriterLease} from "./runtime-writer-lease.js";
import {ensurePrivateDirectory} from "./private-fs.js";

/** Shared process exclusion for restore and upgrade *selection* commands.
 * This sentinel contains no business records and is not a stopped-writer
 * proof. Every mutating command takes it before reading either journal and
 * keeps it until its final durable transition. The business writer lease is
 * separately acquired only after the native original handle actually exits. */
export function acquireHomeMaintenanceLease(home:string):RuntimeWriterLease {
 const root=resolve(home);ensurePrivateDirectory(root);
 const lease=RuntimeWriterLease.acquire(join(root,"runtime-maintenance-lock.sqlite"));
 if(!lease)throw Error("Persistent local maintenance lease required");
 return lease;
}

/** Internal nested supervisor steps may reuse the same live native lease;
 * neither a boolean nor a structurally similar caller object is accepted. */
export function useHomeMaintenanceLease(home:string,existing?:RuntimeWriterLease):RuntimeWriterLease {
 if(!existing)return acquireHomeMaintenanceLease(home);
 if(!(existing instanceof RuntimeWriterLease)||existing.databasePath!==realpathSync(join(resolve(home),"runtime-maintenance-lock.sqlite")))throw Error("Maintenance lease belongs to a different home");
 existing.assertCurrent();return existing;
}
