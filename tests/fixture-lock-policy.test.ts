import { spawnSync } from 'node:child_process';
import { expect, it } from 'vitest';

it('OpenClaw fixture rejects security pin rollbacks before installation', () => {
  const result = spawnSync(process.platform === 'win32' ? 'python' : 'python3', ['-c', `
import copy, importlib.util, json
spec = importlib.util.spec_from_file_location('fixture', 'scripts/prepare-openclaw-tests.py')
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)
lock = json.loads(fixture.LOCK.read_text())
fixture.validate_lock(lock)
mutations = [
    ('node_modules/npm', 'version', '11.20.0'),
    ('node_modules/npm', 'integrity', 'sha512-invalid'),
    ('node_modules/@modelcontextprotocol/sdk', 'version', '1.31.0'),
    ('node_modules/@modelcontextprotocol/sdk', 'integrity', 'sha512-invalid'),
    ('node_modules/npm/node_modules/brace-expansion', 'version', '5.0.9'),
    ('node_modules/npm/node_modules/brace-expansion', 'inBundle', False),
]
for name, field, value in mutations:
    changed = copy.deepcopy(lock)
    changed['packages'][name][field] = value
    try:
        fixture.validate_lock(changed)
    except RuntimeError:
        continue
    raise AssertionError('Accepted fixture rollback: ' + name + ' ' + field)
print('current lock accepted; six rollback/tamper cases rejected')
`], { encoding: 'utf8', timeout: 10_000 });
  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('six rollback/tamper cases rejected');
});
