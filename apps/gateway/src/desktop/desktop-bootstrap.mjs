import process from 'node:process';
import { URL } from 'node:url';
import { openPrivateChannel } from './private-channel.mjs';
import { fileURLToPath } from 'node:url';
// Actual fd 0 becomes /dev/null, fd 1 becomes stderr; private pipe copies are
// CLOEXEC. An inherited-stdio provider child cannot read or write this channel.
const host = openPrivateChannel();
const { installManagedDesktopHost } = await import('./managed-desktop-host.mjs');
installManagedDesktopHost(host);
process.once('exit', () => host.dispose());
process.argv[1] = fileURLToPath(new URL('./installer.mjs', import.meta.url));
await import('./installer.mjs');
