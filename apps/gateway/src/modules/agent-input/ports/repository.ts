import type { ControlProject, ControlMessage, Session } from "../domain/records.js";
/** The existing tables and transition writes remain the rollback boundary. */
export interface InputRepositoryPort {
  recoverOrphanedDispatches?(now?: number): void;
    completedMessageIds(device: string): string[];
    inTransaction(): boolean;
    restrictDevice(device: string): void;
    restricted(device: string): boolean;
    grantRows(device: string, identity: string | null): unknown[];
    ownsNative(project: string, native: string): boolean;
    project(id: string): ControlProject;
    session(id: string): Session;
    row(id: string): ControlMessage;
    creationLocked(sessionId: string): boolean;
    update(id: string, state: string, reason?: string, nativeTurn?: string, result?: string): void;
    queue(sessionId: string): ControlMessage[];
    blocked(sessionId: string): boolean;
    hasDelivered(sessionId: string): boolean;
    pendingSessions(): Session[];
    bind(sessionId: string, nativeId: string): void;
    commitCreatedSession?(messageId: string, sessionId: string, nativeId: string): void;
    pause(sessionId: string): void;
    result(id: string, result: string): void;
    reason(id: string, reason: string): void;
    projects(): ControlProject[];
    sessions(): Session[];
    nativeHumanTargets?(after:string,limit:number):Array<{projectId:string;threadId:string;sessionId:string;projectName:string;title:string}>;
    grant(device: string, project: string): {
        identity: string;
        expires_at: number;
        steer: number;
    } | undefined;
    existingProject(project: ControlProject): ControlProject | undefined;
    projectPending(id: string): boolean;
    reviseProject(id: string, project: ControlProject): void;
    insertProject(project: ControlProject): void;
    revoke(device: string, project: string): void;
    saveGrant(device: string, project: string, identity: string, steer: boolean, expires: number): void;
    nativeSession(endpoint: string, nativeId: string): Session | undefined;
    source(id: string, source: string): void;
    insertSession(row: Session): void;
    findMessage(id: string): ControlMessage | undefined;
    deviceMessages(sessionId: string, device: string, identity: string | null): ControlMessage[];
    deviceMessage(id: string, device: string): ControlMessage | undefined;
    action(id: string): {
        request_hash: string;
        device_id: string;
    } | undefined;
    enqueue(device: string, identity: string, id: string, text: string, fingerprint: string, project: ControlProject, session: Session | null): ControlMessage;
    queueAction(id: string, device: string, digest: string, message: ControlMessage, session: Session, action: unknown): void;
    abandon(message: ControlMessage, session: Session): void;
    unknowns(): Array<Record<string, unknown>>;
}
