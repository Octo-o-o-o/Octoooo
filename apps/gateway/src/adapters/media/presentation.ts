import { createHash, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { lookup } from "node:dns/promises";
import { inspectPersistentPath } from "../../private-fs.js";
import { ClientError } from "../../client-error.js";
import { inspectIsolated } from "../../avatars/isolate.js";
import { SecretStore } from "../../speech/secrets.js";
import { pinEndpoint, pinnedRequest, validateRegistration, type DnsLookup } from "../../speech/endpoint.js";
import { doubaoBody, DoubaoSseDecoder, openAiBody, validateSpeechBytes } from "../../speech/sse.js";
import { energyEnvelope, pcmToWav } from "../../speech/wav.js";
import { DOUBAO_RESOURCE, DOUBAO_VOICE, PCM_SAMPLE_RATE, PROVIDER_TIMEOUT_MS, PROVIDER_MAX_BYTES, type SpeechAdapter } from "../../modules/presentation/domain/contract.js";
import type { JobRow, ProfileRow } from "../../modules/presentation/domain/records.js";
import type { SpeechTransportResult } from "../../modules/presentation/ports/context.js";
import type { PresentationMedia } from "../../modules/presentation/ports/media.js";
export interface PresentationMediaOptions {
  mediaRoot: string;
  lookup?: DnsLookup;
  transport?: (request: { headers: Record<string, string>; body: Buffer; signal: AbortSignal; endpoint: string; adapter: SpeechAdapter }) => Promise<SpeechTransportResult>;
}
export function createPresentationMedia(options: PresentationMediaOptions): PresentationMedia {
  mkdirSync(options.mediaRoot, { recursive: true });
  const secrets = new SecretStore(join(options.mediaRoot, "secrets"));
  if (inspectPersistentPath(join(options.mediaRoot, "secrets", "install-key")).exists) secrets.get("install-key");
  else secrets.put("install-key", randomBytes(32));
  return {
    secrets, inspect: inspectIsolated, validateEndpoint: validateRegistration,
    prepare(job: JobRow, profile: ProfileRow): { endpoint: string; adapter: SpeechAdapter; allowLan: boolean; allowLoopback: boolean; headers: Record<string, string>; body: Buffer } {
    if (profile.credential_ref === null && profile.auth_mode !== "none") throw new ClientError("未保存凭据", 409);
    const secret = profile.credential_ref === null ? "" : secrets.get(profile.credential_ref).toString("utf8");
    const headers: Record<string, string> = { "content-type": "application/json" };
    let body: Buffer;
    if (profile.adapter === "doubao-v3-sse") {
      headers["x-api-key"] = secret;
      headers["x-api-resource-id"] = DOUBAO_RESOURCE;
      headers["x-api-request-id"] = job.id;
      body = doubaoBody(job.spoken_text, profile.voice || DOUBAO_VOICE);
    } else {
      if (profile.auth_mode === "bearer") headers.authorization = `Bearer ${secret}`;
      body = openAiBody(job.spoken_text, profile.model, profile.voice);
    }
    return { endpoint: profile.endpoint, adapter: profile.adapter, allowLan: profile.allow_lan === 1, allowLoopback: profile.allow_loopback === 1, headers, body };
  },
    async exchange(prepared: { endpoint: string; adapter: SpeechAdapter; allowLan: boolean; allowLoopback: boolean; headers: Record<string, string>; body: Buffer }, signal: AbortSignal): Promise<SpeechTransportResult> {
    if (options.transport) return options.transport({ ...prepared, signal });
    const pinned = await pinEndpoint({
      adapter: prepared.adapter,
      endpoint: prepared.endpoint,
      allowLan: prepared.allowLan,
      allowLoopback: prepared.allowLoopback,
    }, options.lookup ?? defaultLookup);
    const response = await pinnedRequest(pinned, {
      method: "POST",
      headers: prepared.headers,
      body: prepared.body,
      timeoutMs: PROVIDER_TIMEOUT_MS,
      maxBytes: PROVIDER_MAX_BYTES,
      signal,
    });
    return { status: response.status, contentType: response.headers["content-type"] ?? "", body: response.body };
  },
    decode(profile: ProfileRow, response: SpeechTransportResult): { wav: Buffer; envelope: ReturnType<typeof energyEnvelope>; sampleRate: number; sampleRateSource: string } {
    let pcm: Buffer;
    let sampleRate = PCM_SAMPLE_RATE;
    let sampleRateSource = "request_contract";
    if (profile.adapter === "doubao-v3-sse") {
      const decoder = new DoubaoSseDecoder();
      if (!decoder.push(response.body) || decoder.finish() === null) throw new ClientError(decoder.reason() || "SSE 无效");
      const done = decoder.finish();
      if (done === null) throw new ClientError("SSE 无效");
      pcm = done;
    } else {
      const validated = validateSpeechBytes(response.contentType, response.body, PCM_SAMPLE_RATE);
      pcm = validated.pcm;
      sampleRate = validated.sampleRate;
      sampleRateSource = validated.sampleRateSource;
    }
    const wav = pcmToWav(pcm, sampleRate);
    const hash = createHash("sha256").update(wav).digest("hex");
    return { wav, envelope: energyEnvelope(pcm, sampleRate, hash), sampleRate, sampleRateSource };
  },
  };
}
async function defaultLookup(hostname: string) {
  const records = await lookup(hostname, { all: true, verbatim: true });
  return records.map(record => ({ address: record.address, family: record.family === 6 ? 6 as const : 4 as const }));
}
