import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// Fixed-candidate, synthetic-only review fixture. No product source is edited.
const candidate = 'c94bff678b3eb39e50b0563bfe00e78972770d9c';
const path = 'surfaces/mobile/harmonyos/entry/src/main/ets/pages/Index.ets';
const source = execFileSync('git', ['show', `${candidate}:${path}`], { encoding: 'utf8' });
const method = name => {
  const found = source.match(new RegExp('  private ' + name + '\\([\\s\\S]*?\\n  }'));
  if (!found) throw Error(`Missing candidate method ${name}`);
  return found[0];
};
let serial = 0;
const shared = `
voiceEpoch=1;queueEpoch=1;voiceAttemptCancelled=false;voiceAttempt='old';voiceTurn='old-turn';
voiceCapture={cancel:async()=>{}};voiceTimer=-1;queueTimer=-1;voiceText='local draft';
voiceProjects=[{id:'project-B',workspace_revision:'rev-B'}];voiceSessions=[];voiceQueue=[];voiceLines=[];
voiceCatalogNote='';voiceSession='';voiceTargetId='anyvia';voiceTargetLabel='';voiceConfirmId='confirmation';
voiceConfirmPrompt='private prompt';voicePicker=false;voicePhase='ready';voiceElapsed=0;voiceLevel=0;
voiceSteer=false;voiceConversation='conversation';voiceStatus='';client;prefStore;foreground=true;
pushVoiceLine(role,text,source){this.voiceLines.push({role,text,source});}
armQueuePoll(){};submitAssistant(){throw Error('Unexpected assistant submission');}
`;
const code = `class Candidate {${shared}
${['voiceConfirm', 'invalidateVoice', 'voicePick', 'voiceProject', 'submitProject', 'voiceSend'].map(method).join('\n')}
} exports.Candidate=Candidate;`;
const exports = {};
vm.runInNewContext(ts.transpileModule(code, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText, {
  exports, clearInterval, clearTimeout,
  util: { generateRandomUUID: () => `synthetic-${++serial}` },
});
const results = { candidate, path, cases: [] };

let resolve;
const response = new Promise(done => { resolve = done; });
const confirmation = new exports.Candidate();
confirmation.client = { assistantConfirm: () => response };
confirmation.voiceConfirm('confirm');
confirmation.foreground = false;
confirmation.invalidateVoice();
resolve({ text: 'OLD AUTHORIZED PRIVATE REPLY' });
await new Promise(setImmediate);
results.cases.push({
  name: 'confirmation response after background/revocation invalidation',
  expected: 'voiceLines remains empty after invalidateVoice',
  actual: { epoch: confirmation.voiceEpoch, foreground: confirmation.foreground,
    voiceLines: confirmation.voiceLines, voicePhase: confirmation.voicePhase },
  defectReproduced: confirmation.voiceLines.length === 1,
});

const switched = new exports.Candidate();
switched.voiceSession = 'session-A'; switched.voiceTargetId = 'project-A';
switched.voiceText = 'Confidential Project B instruction';
const submitted = [];
switched.prefStore = { putSync() {}, flush() {} };
switched.client = { agentPost: (_, body) => { submitted.push(JSON.parse(body)); return new Promise(() => {}); } };
switched.voicePick('project-B', 'Project B', true); switched.voiceSend();
results.cases.push({
  name: 'select Project B new conversation after prior Project A session',
  expected: 'request targets project-B with rev-B; old session-A is cleared',
  actual: { displayedTarget: switched.voiceTargetLabel, selected: switched.voiceTargetId, submitted },
  defectReproduced: submitted[0]?.session_id === 'session-A',
});

const unknown = new exports.Candidate();
unknown.voiceTargetId = 'project-B'; unknown.voiceText = 'Same instruction';
const retries = []; let stored = '';
unknown.prefStore = { putSync: (_, value) => { stored = value; }, flush() {} };
unknown.client = { agentPost: (_, body) => {
  retries.push(JSON.parse(body)); return Promise.reject(Error('accepted request, response lost'));
} };
unknown.voiceSend(); await new Promise(setImmediate);
const firstLedger = JSON.parse(stored);
unknown.voiceText = 'Same instruction'; unknown.voiceSend(); await new Promise(setImmediate);
results.cases.push({
  name: 'unknown accepted request followed by explicit same-text retry',
  expected: 'original request identity retained; no second independent dispatch identity',
  actual: { firstLedger, submitted: retries, remainingLedger: JSON.parse(stored), status: unknown.voiceStatus },
  defectReproduced: retries.length === 2 && retries[0].request_id !== retries[1].request_id,
});

const json = JSON.stringify(results, null, 2) + '\n';
if (process.argv[2]) writeFileSync(process.argv[2], json);
process.stdout.write(json);
if (results.cases.some(item => !item.defectReproduced)) process.exitCode = 1;
