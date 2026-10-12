import { writeFileSync } from 'node:fs';
const [mode, marker] = process.argv.slice(2);
const payload = 'x'.repeat(32768);
// 只有显式许可才运行入口；断开路径不写入口标记。
process.on('disconnect', () => process.exit(mode === 'normal' ? 0 : 1));
process.on('message', (frame, handle) => {
  if (frame?.type === 'permit') writeFileSync(marker, 'entry');
  if (frame?.type === 'handle') {
    handle?.close();
    if (mode === 'handle-eof') process.exit(1);
  }
  if (frame?.type === 'exit') process.exit(1);
});
process.send({ type: 'ready' }, error => {
  if (error) throw error;
  if (mode === 'peer') { process.disconnect(); return; }
  if (mode === 'normal') return process.exit(0);
  if (mode === 'buffered-eof') {
    for (let index = 0; index < 32; index++) process.send({ type: 'payload', index, payload });
    process.send({ type: 'last' }, () => process.exit(1));
  }
});
