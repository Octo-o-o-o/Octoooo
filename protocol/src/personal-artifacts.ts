/** An artifact is a stable identity; each version binds immutable, authenticated bytes. */
export interface PersonalArtifactOwnerSource {
  kind: "owner_import";
  caseId: string | null;
  threadId: string | null;
  turnId: string | null;
  producer: string;
  sourceId: string;
  control: "unverified";
}
export interface PersonalArtifactAgentSource {
  kind: "agent_output";
  control: "verified";
  caseId: string;
  threadId: string;
  /** Native turn identity; null when the source protocol has no turn IDs. */
  turnId: string | null;
  invocationId: string;
  producer: string;
  sourceId: string;
  connectionId: string;
  instanceId: string;
  connectionEpoch: number;
  accountBindingId: string | null;
  runtimeInstanceEpoch: string;
}
export type PersonalArtifactSource = PersonalArtifactOwnerSource | PersonalArtifactAgentSource;
export interface PersonalArtifactVersion {
  id: string;
  artifactId: string;
  spaceId: string;
  number: number;
  parentVersionId: string | null;
  attachmentId: string;
  attachmentRevision: number;
  fileName: string;
  mimeType: string;
  byteLength: number;
  sha256: string;
  createdAt: number;
  source: PersonalArtifactSource;
  storage: "encrypted_local";
  access: "owner";
  retention: "until_owner_deletion";
}
export interface PersonalArtifact {
  id: string;
  spaceId: string;
  revision: number;
  title: string;
  latestVersionId: string;
  acceptedVersionId: string | null;
  createdAt: number;
  updatedAt: number;
}
export interface PersonalArtifactImport {
  artifactId: string;
  versionId: string;
  spaceId: string;
  title: string;
  expectedRevision: number;
  parentVersionId: string | null;
  attachmentId: string;
  attachmentRevision: number;
  sha256: string;
  source: PersonalArtifactOwnerSource;
}
export interface PersonalArtifactFilter {
  name?: string;
  mimePrefix?: "image/" | "audio/" | "video/" | "text/" | "application/";
  producer?: string;
  caseId?: string;
  threadId?: string;
  createdAfter?: number;
  createdBefore?: number;
}
