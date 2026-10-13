#!/bin/sh
set -eu
export TMPDIR=/case
cc -O2 -Wall -Wextra -Werror /repo/apps/agent-host/native/linux-worker.c -o /case/worker
printf 'controller-private-fixture' > /control/journal-canary
chmod 600 /control/journal-canary
export CONTROLLER_SECRET=controller-private-fixture
exec 3</control/journal-canary
cat > /case/task.cjs <<'JS'
const fs = require('node:fs'), net = require('node:net');
const denied = action => { try { action(); return false; } catch { return true; } };
// Node getgroups includes the effective primary GID; inspect the kernel's
// supplementary group list instead of confusing it with that primary GID.
const result = { uid: process.getuid(), gid: process.getgid(), kernel_supplementary_groups_empty: /^Groups:[ \t]*$/m.test(fs.readFileSync('/proc/self/status','utf8')), journal_denied: denied(() => fs.readFileSync('/control/journal-canary')), outside_write_denied: denied(() => fs.writeFileSync('/outside-task', 'x')), controller_proc_denied: denied(() => fs.readFileSync('/proc/1/environ')), control_signal_denied: denied(() => process.kill(1, 'SIGTERM')), control_environment_absent: !process.env.CONTROLLER_SECRET };
let leaked = false; try { const buffer = Buffer.alloc(64); const n = fs.readSync(3, buffer, 0, 64, null); leaked = buffer.subarray(0,n).toString().includes('controller-private-fixture'); } catch {}
result.inherited_secret_fd_absent = !leaked;
fs.writeFileSync('/task/task-file', 'owned task data'); result.own_write = fs.readFileSync('/task/task-file','utf8') === 'owned task data';
const sock = net.connect(443, '127.0.0.1'); sock.once('error', error => { result.inet_socket_denied = error.code === 'EPERM'; process.stdout.write(JSON.stringify(result)+'\n'); if (result.uid !== 1001 || result.gid !== 1001 || Object.values(result).some(v => v === false)) process.exitCode = 1; });
JS
cd /task
uid=1001; cpu=500; memory=134217728; processes=32; disk=8388608
case "${1:-positive}" in
  positive) ;;
  runtime-resources|runtime-memory)
    cp /repo/tests/fixtures/multi-device/linux-resource-abuse.cjs /case/task.cjs
    printf '#include <unistd.h>\nint main(void){sleep(5);return 0;}\n' > /case/resource-sleeper.c
    cc -static -O2 -Wall -Wextra -Werror /case/resource-sleeper.c -o /case/resource-sleeper
    chmod 0555 /case/resource-sleeper
    ;;
  wrong-uid) uid=1002 ;;
  cpu-overrun) cpu=250 ;;
  memory-overrun) memory=67108864 ;;
  processes-overrun) processes=16 ;;
  disk-overrun) disk=4194304 ;;
  *) exit 2 ;;
esac
/case/worker "$uid" 1001 /sys/fs/cgroup /task "$cpu" "$memory" "$processes" "$disk" 6 /usr /case /proc /dev/null /dev/urandom /etc/ssl -- /usr/local/bin/node /case/task.cjs "${1:-positive}"
