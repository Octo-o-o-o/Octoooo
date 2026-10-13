import { WebSocket } from "ws";

export async function closeFixtureSocket(socket: WebSocket): Promise<void> {
  if (socket.readyState === WebSocket.CLOSED) return;
  const connecting = socket.readyState === WebSocket.CONNECTING;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Fixture WebSocket did not close")), 5000);
    socket.once("error", error => {
      if (!connecting || error.message !== "WebSocket was closed before the connection was established") {
        clearTimeout(timer); reject(error);
      }
    });
    socket.once("close", () => { clearTimeout(timer); resolve(); });
    socket.terminate();
  });
}
