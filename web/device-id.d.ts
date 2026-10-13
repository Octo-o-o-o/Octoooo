export const storageKeys: {
  deviceId: string;
  token: string;
};

export const DEVICE_ID_UNAVAILABLE: string;

export interface WebCryptoLike {
  randomUUID?: () => string;
  getRandomValues?: (bytes: Uint8Array) => ArrayBufferView;
}

export interface WebStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function createDeviceId(cryptoImpl?: WebCryptoLike): string;
export function loadOrCreateDeviceId(
  storage: WebStorageLike,
  cryptoImpl?: WebCryptoLike,
): string;
export function clearLocalIdentity(storage: WebStorageLike): void;
