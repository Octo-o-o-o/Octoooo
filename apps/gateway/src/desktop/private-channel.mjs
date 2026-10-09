import { createRequire } from 'node:module';
import { Socket } from 'node:net';
import { createDesktopChannel } from './desktop-channel.mjs';
// Fixed package member, authenticated by the signed outer application resource seal.
// Do this before accessing process.stdin/stdout or importing application code.
export function openPrivateChannel(options) {
  const { readFd, writeFd } = createRequire(import.meta.url)('./desktop-private-fds.node').take();
  const input = new Socket({ fd: readFd, readable: true, writable: false });
  const output = new Socket({ fd: writeFd, readable: false, writable: true });
  const channel = createDesktopChannel(input, output.write.bind(output), options);
  output.on('error', () => channel.dispose());
  return { ...channel, dispose() { channel.dispose(); input.destroy(); output.destroy(); } };
}
