import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';

const [root, mode] = process.argv.slice(2);
if (!root || !isAbsolute(root) || (mode !== undefined && mode !== '--check') || lstatSync(root).isSymbolicLink() || !lstatSync(root).isDirectory()) throw new Error('Absolute ordinary stage directory required');
const name = 'WINDOWS-STAGE-MANIFEST.json', files = [];
function walk(directory) {
  for (const entry of readdirSync(directory).sort()) {
    const path = join(directory, entry), info = lstatSync(path), member = relative(root, path).replaceAll('\\', '/');
    if (info.isSymbolicLink()) throw new Error('Staged links are not permitted');
    if (info.isDirectory()) walk(path);
    else if (info.isFile() && member !== name) files.push({ path: member, bytes: info.size, sha256: createHash('sha256').update(readFileSync(path)).digest('hex') });
    else if (!info.isFile()) throw new Error('Unsupported staged object');
  }
}
walk(root);
const manifest = { version: 1, files };
if (mode === '--check') {
  if (JSON.stringify(JSON.parse(readFileSync(join(root, name), 'utf8'))) !== JSON.stringify(manifest)) throw new Error('Final Windows stage differs from manifest');
} else writeFileSync(join(root, name), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
process.stdout.write(JSON.stringify({ files: files.length, status: mode === '--check' ? 'verified' : 'recorded' }) + '\n');
