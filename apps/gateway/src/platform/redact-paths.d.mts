export function redactPrivateAddresses(text: string): string;
export function redactPaths(text: string): string;
export function redactExactSecrets(text: string, secrets?: readonly string[]): string;
export function redactSensitiveText(text: string, secrets?: readonly string[]): string;
export function redactErrorMessage(
  error: unknown,
  fallback?: string,
  secrets?: readonly string[],
): string;
