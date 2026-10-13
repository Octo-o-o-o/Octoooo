import { writeFileSync } from 'node:fs';
const [mode, marker, blocked] = process.argv.slice(2);
const payload = 'x'.repeat(32768);
process.on('disconnect', () => {
  if (mode === 'early-disconnect') {
    writeFileSync(blocked, 'alive-after-disconnect');
    setTimeout(() => process.exit(1), 400);
  } else process.exit(1);
});
process.on('message', (frame, handle) => {
  if (frame?.type === 'permit') writeFileSync(marker, 'entry');
  if (frame?.type === 'handle') {
    process.send({type:'handleAck', index:frame.index}, error => {
      if (error) throw error;
      if (handle?.destroy) handle.destroy();
      else handle?.close();
      if (mode === 'socket-eof') process.exit(1);
    });
  }
});
process.send({type:'ready'}, error => {
  if (error) throw error;
  if (mode === 'unack-handle-eof') {
    // 在阻塞标记之后直到直接退出不调度消息，确实不能处理传入句柄或 ACK。
    writeFileSync(blocked, 'blocked-before-handle');
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 350);
    process.exit(1);
  }
  if (mode === 'buffered-fifo') {
    for (let index=0;index<32;index++) process.send({type:'payload',index,payload});
    process.send({type:'last'}, () => process.exit(1));
  }
});
