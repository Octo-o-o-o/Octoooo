#!/bin/sh
set -eu
export TMPDIR=/case
cp -R /host-package /case/host
cp /repo/tests/fixtures/multi-device/linux-native-model.cjs /case/native-model.cjs
cp /repo/tests/fixtures/multi-device/linux-native-broker.mjs /case/controller.mjs
cp /tls/server.key /tls/server.crt /tls/ca.crt /tls/client.key /tls/client.crt /control/
chmod 600 /control/client.key
printf '#!/bin/sh\nexec /usr/local/bin/node /case/native-model.cjs "$@"\n' > /case/codex-fixture
chmod 755 /case/codex-fixture
cc -O2 -Wall -Wextra -Werror /repo/apps/agent-host/native/linux-worker.c -o /case/worker
node /case/controller.mjs
