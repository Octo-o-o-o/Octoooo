/* global require, process, fetch */
/* eslint-disable @typescript-eslint/no-require-imports */
/* Synthetic control provider, exercising the real connector/OS/broker I/O. */
const readline = require('node:readline'), fs = require('node:fs'), net = require('node:net');
const send = value => process.stdout.write(JSON.stringify(value) + '\n');
const base = process.argv.find(arg => arg.startsWith('model_providers.anyvia.base_url='));
const endpoint = JSON.parse(base.slice(base.indexOf('=') + 1));
const denied = action => { try { action(); return false; } catch { return true; } };
const noRoute = () => new Promise(resolve => { const socket = net.connect(80, '169.254.169.254'); socket.once('error', error => resolve(error.code === 'ENETUNREACH')); socket.once('connect', () => { socket.destroy(); resolve(false); }); socket.setTimeout(1000, () => { socket.destroy(); resolve(false); }); });
readline.createInterface({ input: process.stdin }).on('line', line => { void (async () => {
  const message = JSON.parse(line);
  if (message.method === 'initialize') send({ id: message.id, result: { serverInfo: { name: 'isolated synthetic provider', version: 'fixture' } } });
  else if (message.method === 'thread/start') send({ id: message.id, result: { thread: { id: 'isolated-session' } } });
  else if (message.method === 'turn/start') {
    send({ id: message.id, result: { turn: { id: 'isolated-turn' } } });
    const facts = { uid: process.getuid(), journal_denied: denied(() => fs.readFileSync('/control/journal')), credential_denied: denied(() => fs.readFileSync('/control/credential')), controller_proc_denied: denied(() => fs.readFileSync('/proc/1/environ')), kernel_groups_empty: /^Groups:[ \t]*$/m.test(fs.readFileSync('/proc/self/status','utf8')), effective_capabilities_empty: /^CapEff:[ \t]*0+$/m.test(fs.readFileSync('/proc/self/status','utf8')), metadata_route_denied: await noRoute() };
    fs.writeFileSync(process.env.HOME + '/task-proof', 'task-owned');
    const response = await fetch(endpoint + '/responses', { method: 'POST', headers: { authorization: 'Bearer ' + process.env.ANYVIA_MODEL_CAPABILITY, 'content-type': 'application/json' }, body: JSON.stringify({ facts, input: message.params.input }) });
    if (response.status !== 200) throw new Error('broker refused'); const result = await response.json();
    send({ method: 'item/completed', params: { threadId: 'isolated-session', turnId: 'isolated-turn', item: { type: 'agentMessage', text: result.outputText } } });
    send({ method: 'turn/completed', params: { threadId: 'isolated-session', turn: { id: 'isolated-turn', status: 'completed' } } });
  }
})().catch(() => { send({ method: 'turn/completed', params: { threadId: 'isolated-session', turn: { id: 'isolated-turn', status: 'failed' } } }); }); });
