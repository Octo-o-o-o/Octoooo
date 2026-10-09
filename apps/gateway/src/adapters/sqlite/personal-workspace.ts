import type Database from "better-sqlite3";
import type {PersonalVault} from "./personal-vault.js";
import {PersonalWorkspaceHistory} from "./personal-workspace-history.js";
import {PersonalWorkspacePending} from "./personal-workspace-pending.js";

/** Gateway-owned read projections. Construction never migrates or grants permissions. */
export class PersonalWorkspace {
  readonly history:PersonalWorkspaceHistory;
  readonly pending:PersonalWorkspacePending;
  constructor(db:Database.Database,vault:PersonalVault){
    this.history=new PersonalWorkspaceHistory(db,vault);this.pending=new PersonalWorkspacePending(db,vault);
  }
}
