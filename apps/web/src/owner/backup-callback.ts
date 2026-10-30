let callback: { state: string; code: string; error: string | null } | null = null;

// This tiny entry dependency must run before navigation, even when the backup UI is lazy.
// Keep the OAuth result in memory and remove it from the URL before rendering any page.
if (typeof window !== "undefined" && location.pathname === "/owner") {
  const query = new URLSearchParams(location.search);
  if (query.has("state") && (query.has("code") || query.has("error"))) {
    callback = { state: query.get("state") ?? "", code: query.get("code") ?? "", error: query.get("error") };
    history.replaceState(null, "", location.pathname + "#backup");
  }
}

export function takeBackupCallback() {
  const saved = callback;
  callback = null;
  return saved;
}
