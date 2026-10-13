import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const output = process.argv[2];
assert(output && !existsSync(output), '拒绝覆盖已有矩阵证据');
const childPath = fileURLToPath(new URL('./ipc-matrix-child.mjs', import.meta.url));
const modes = ['parent', 'peer', 'normal', 'buffered-eof', 'handle-disconnect', 'handle-eof'];
const results = [];
for (const serialization of ['json', 'advanced']) for (const pipes of [false, true]) for (const mode of modes) {
  const root = mkdtempSync(join(tmpdir(), 'av12-ipc-matrix-'));
  const marker = join(root, 'entry');
  const events = [], errors = [];
  let closeCount = 0, exitSeen = false, nativeClosedAtClose = false;
  let forcedCleanup = false, server, received = 0, finalFrame = false;
  const child = spawn(process.execPath, [childPath, mode, marker], {
    stdio: ['ignore', pipes ? 'pipe' : 'ignore', pipes ? 'pipe' : 'ignore', 'ipc'], serialization,
    env: Object.fromEntries(['SystemRoot','WINDIR','TEMP','TMP'].filter(key => process.env[key]).map(key => [key, process.env[key]])),
  });
  const started = performance.now();
  const add = name => events.push({ name, ms: Math.round(performance.now() - started) });
  child.on('exit', () => { exitSeen = true; add('exit'); });
  child.on('error', error => errors.push({ code: error.code, message: error.message }));
  child.on('disconnect', () => add('disconnect'));
  for (const [name, stream] of [['stdout', child.stdout], ['stderr', child.stderr]]) {
    stream?.resume();
    stream?.on('end', () => add(name + ':end'));
    stream?.on('close', () => add(name + ':close'));
  }
  let resolveClose;
  const closed = new Promise(resolve => { resolveClose = resolve; });
  child.on('close', () => {
    closeCount++;
    nativeClosedAtClose = exitSeen && (!child.stdout || child.stdout.closed) && (!child.stderr || child.stderr.closed);
    add('close'); resolveClose();
  });
  child.on('message', async frame => {
    try {
      if (frame?.type === 'payload') received++;
      if (frame?.type === 'last') finalFrame = true;
      if (frame?.type !== 'ready') return;
      add('ready');
      if (mode === 'parent') child.disconnect();
      if (mode.startsWith('handle-')) {
        server = createServer();
        await new Promise((resolve,reject) => { server.once('error', reject); server.listen(0,'127.0.0.1',resolve); });
        child.send({ type: 'handle' }, server, { keepOpen: true }, error => { if (error) errors.push({ code: error.code, message: error.message }); });
        if (mode === 'handle-disconnect') child.disconnect();
      }
    } catch (error) { errors.push({ code: error.code, message: error.message }); }
  });
  let observationTimer;
  try {
    await Promise.race([closed, new Promise((_, reject) => { observationTimer = setTimeout(() => reject(Error('原五秒真实 close 观察期限')), 5000); })]);
    clearTimeout(observationTimer);
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(closeCount, 1, '真实 close 恰一次');
    assert.equal(nativeClosedAtClose, true, '真实 exit 与 stdio 原生关闭先于 close');
    assert.equal(child.exitCode, mode === 'normal' ? 0 : 1);
    assert.equal(existsSync(marker), false, '无许可入口未运行');
    assert.equal(errors.length, 0, JSON.stringify(errors));
    if (mode === 'buffered-eof') { assert.equal(received, 32); assert.equal(finalFrame, true); }
    results.push({ mode, serialization, pipes, status: 'PASS', events, closeCount, nativeClosedAtClose, exitCode: child.exitCode, received, finalFrame, forcedCleanup, errors });
  } catch (error) {
    clearTimeout(observationTimer);
    // 原观察失败先记录；只清理本函数持有的原始 ChildProcess，不能将清理当通过。
    if (child.exitCode === null && child.signalCode === null) { forcedCleanup = true; child.kill('SIGKILL'); }
    results.push({ mode, serialization, pipes, status: 'FAIL', error: String(error), events, closeCount, nativeClosedAtClose, exitCode: child.exitCode, received, finalFrame, forcedCleanup, errors });
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
  }
}
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const record = { node: process.version, executable: process.execPath, executableSHA256: hash(process.execPath), platform: process.platform, deadlineMs: 5000, parentSHA256: hash(fileURLToPath(import.meta.url)), childSHA256: hash(childPath), results };
writeFileSync(output, JSON.stringify(record, null, 2), { flag: 'wx' });
console.log(JSON.stringify({ node: process.version, cases: results.length, PASS: results.filter(row => row.status === 'PASS').length, FAIL: results.filter(row => row.status === 'FAIL').length, output }));
if (results.some(row => row.status !== 'PASS')) process.exitCode = 1;
