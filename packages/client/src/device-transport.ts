/** Authenticated transport supplied by DeviceClient; feature clients do not own credentials. */
export interface DeviceTransport {
  request<T = unknown>(path: string, options?: RequestInit): Promise<T>;
  media(path: string, options: {
    type: "audio/wav" | "image/png" | "image/webp" | "application/octet-stream";
    maxBytes: number;
    signal?: AbortSignal;
  }): Promise<Blob>;
}
