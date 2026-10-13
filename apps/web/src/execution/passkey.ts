function bytes(value: string): ArrayBuffer { const text = atob(value.replaceAll("-", "+").replaceAll("_", "/")); return Uint8Array.from(text, c => c.charCodeAt(0)).buffer; }
function encoded(value: ArrayBuffer): string { return btoa(String.fromCharCode(...new Uint8Array(value))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", ""); }
export async function localPasskey(tenant: string, device: string, token: string | null): Promise<void> {
  const ceremony = token === null ? "login" : "register";
  const request = async (action: string, body: unknown) => { const response = await fetch(`/v1/execution/passkey/${ceremony}/${action}`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); const result = await response.json(); if (!response.ok) throw new Error(String(result.error)); return result; };
  const started = await request("options", { tenant, device, token }); const options = started.options;
  const publicKey = { ...options, challenge: bytes(options.challenge), ...(options.user ? { user: { ...options.user, id: bytes(options.user.id) } } : {}), ...(options.allowCredentials ? { allowCredentials: options.allowCredentials.map((row: { id: string }) => ({ ...row, id: bytes(row.id) })) } : {}) };
  const credential = await (token === null ? navigator.credentials.get({ publicKey }) : navigator.credentials.create({ publicKey })) as PublicKeyCredential | null; if (!credential) throw new Error("未完成本人认证");
  const response = credential.response; const serialized: Record<string, unknown> = { clientDataJSON: encoded(response.clientDataJSON) };
  if (response instanceof AuthenticatorAssertionResponse) { serialized.authenticatorData = encoded(response.authenticatorData); serialized.signature = encoded(response.signature); serialized.userHandle = response.userHandle ? encoded(response.userHandle) : null; }
  else if (response instanceof AuthenticatorAttestationResponse) { serialized.attestationObject = encoded(response.attestationObject); serialized.transports = response.getTransports(); }
  await request("finish", { tenant, id: started.id, response: { id: credential.id, rawId: encoded(credential.rawId), type: credential.type, response: serialized, clientExtensionResults: credential.getClientExtensionResults(), authenticatorAttachment: credential.authenticatorAttachment } });
}
