"""Foreground Gateway or Host supervisor for one separately approved window.

This does not manufacture a permit or choose a start time. The normal Gateway
loads its existing .env itself, so Node execArgv stays empty for candidate checks.
"""
import hashlib
import json
import os
from pathlib import Path
import signal
import stat
import subprocess
import sys
import time


class SupervisionFailure(RuntimeError):
    """Keep all shutdown evidence without requiring Python 3.11 ExceptionGroup."""
    def __init__(self, role, failures):
        super().__init__(role+' supervision requires exit and operation accounting')
        self.failures = tuple(failures)


def ordinary(path, maximum=16777216):
    path = Path(path)
    before = path.lstat()
    if not path.is_absolute() or path.resolve() != path or not stat.S_ISREG(before.st_mode) or before.st_nlink != 1 or before.st_size > maximum:
        raise RuntimeError('ordinary pinned file required')
    if hasattr(os, 'getuid') and (before.st_uid != os.getuid() or before.st_mode & 0o022):
        raise RuntimeError('private owner file required')
    with path.open('rb') as stream:
        opened = os.fstat(stream.fileno())
        if (opened.st_dev, opened.st_ino) != (before.st_dev, before.st_ino):
            raise RuntimeError('file replaced')
        return stream.read()


def sha(value):
    return hashlib.sha256(value).hexdigest()


def exclusive(path, value):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, 'O_NOFOLLOW', 0), 0o600)
    try:
        os.write(fd, (json.dumps(value, ensure_ascii=False) + '\n').encode('utf-8'))
        os.fsync(fd)
    finally:
        os.close(fd)


def launch(window_file, expected, role='gateway'):
    if role not in ('gateway','host'):
        raise RuntimeError('explicit supported process role required')
    window_file = Path(window_file)
    raw_bytes = ordinary(window_file, 262144)
    if sha(raw_bytes) != expected:
        raise RuntimeError('window digest changed')
    window = json.loads(raw_bytes)
    # Reject inactive templates before touching any existing personal home.
    if window.get('format') != 'anyvia.owner-test-window/1' or window.get('ownerStartAuthorized') is not True:
        raise RuntimeError('fresh explicit owner window required')
    start, hard = window['startAtMs'], window['hardStopAtMs']
    if type(start) is not int or type(hard) is not int or not 0 < hard-start <= 2700000:
        raise RuntimeError('invalid absolute window')
    wall, monotonic = time.time()*1000, time.monotonic()
    if not start <= wall <= start+120000:
        raise RuntimeError('first admission missed')
    normal = min(start+2400000, hard-300000)
    c = window['gatewayAutomation' if role=='gateway' else 'hostAutomation']
    fields = {'format','runtimeRoot','nodePath','home','homeIdentity','environmentSha256','databaseIdentities','launcherSha256'} if role=='gateway' else {'format','runtimeRoot','hostHome','nativeDirectory','originalConfigPath','originalConfigSha256','nodePath','helperSha256','launcherSha256','supervisorSha256'}
    if set(c) != fields or c['format'] != 'anyvia.successor-'+role+'-operations/1':
        raise RuntimeError('operator shape changed')
    if c['launcherSha256' if role=='gateway' else 'supervisorSha256'] != sha(ordinary(Path(__file__).resolve())):
        raise RuntimeError('launcher changed')
    runtime, node, home = (Path(c[k]) for k in ('runtimeRoot','nodePath','home' if role=='gateway' else 'hostHome'))
    for p in (runtime, node, home):
        if not p.is_absolute() or p.resolve() != p:
            raise RuntimeError('exact operation paths required')
    if role=='gateway':
        state = home.stat()
        if [state.st_dev, state.st_ino] != c['homeIdentity'] or not home.is_dir() or sha(ordinary(home/'.env')) != c['environmentSha256']:
            raise RuntimeError('original Gateway home changed')
        for item in c['databaseIdentities']:
            file = Path(item['path'])
            if file.resolve() != file or not file.is_file() or [file.stat().st_dev,file.stat().st_ino] != item['identity']:
                raise RuntimeError('original database identity changed')
    elif Path(c['originalConfigPath']).parent != home or sha(ordinary(c['originalConfigPath'])) != c['originalConfigSha256']:
        raise RuntimeError('original Host configuration changed')
    source_manifest = Path(window['successorCandidateFiles']['sourceManifest'])
    manifest_file = Path(window['successorCandidateFiles']['runtimeManifest'])
    candidate = window['boundedTestAuthorization']['successor']['candidate']
    manifest_bytes = ordinary(manifest_file)
    if 'sha256:'+sha(manifest_bytes) != candidate['anyviaRuntimeDigest'] or 'sha256:'+sha(ordinary(source_manifest)) != candidate['anyviaSourceDigest']:
        raise RuntimeError('candidate manifest changed')
    manifest = json.loads(manifest_bytes)
    if Path(manifest['root']) != runtime:
        raise RuntimeError('runtime root changed')
    pinned = {row['path']:row for row in manifest['files']}
    entry = runtime/('apps/gateway/dist/index.js' if role=='gateway' else 'scripts/bounded-successor-host-launch.mjs')
    for file in (node, entry):
        relative = file.relative_to(runtime).as_posix()
        row, content = pinned[relative], ordinary(file, 268435456)
        if row['bytes'] != len(content) or row['sha256'] != 'sha256:'+sha(content):
            raise RuntimeError('entry runtime changed')
    base = manifest_file.parent/('.anyvia-owner-window-'+window['windowId'])
    base_identity = (base.parent.stat().st_dev, base.parent.stat().st_ino)
    # A second parent cannot reopen this window even if the first child failed.
    exclusive(str(base)+'.'+role+'-parent.json', {'format':'anyvia.successor-'+role+'-parent/1','windowId':window['windowId'],'windowSha256':expected,'pid':os.getpid()})
    env = {k:v for k,v in os.environ.items() if not k.upper().startswith(('OCTO_','OCTODESK_','DOTENV_','NODE_OPTIONS','NODE_PATH','NODE_DEBUG','ANYVIA_HOME'))}
    env['OCTO_BOUNDED_OWNER_TEST_WINDOW_FILE'], env['OCTO_BOUNDED_OWNER_TEST_WINDOW_SHA256'] = str(window_file), expected
    child = None
    stopping = False
    stop_mono = None
    escalated = False
    failures = []
    originals = {}
    last_wall, last_mono = wall, monotonic
    def stop(*_):
        nonlocal stopping, stop_mono
        if not stopping:
            stopping = True
            stop_mono = time.monotonic()
            try:
                parent = base.parent.lstat()
                if base.parent.resolve() != base.parent or not stat.S_ISDIR(parent.st_mode) or (parent.st_dev,parent.st_ino) != base_identity:
                    raise RuntimeError('stop directory replaced')
                exclusive(str(base)+'.stopped.json', {'format':'anyvia.owner-test-window-stopped/1','windowId':window['windowId'],'windowSha256':expected,'closedAt':int(time.time()*1000)})
            except FileExistsError:
                pass
            except Exception as error:
                failures.append(error)
            finally:
                if child is not None and child.poll() is None:
                    try:
                        child.send_signal(signal.SIGINT)
                    except Exception as error:
                        failures.append(error)
    def enforce_exit():
        """Own child handle only; escalation never counts as normal shutdown."""
        nonlocal escalated
        if child is None or child.poll() is not None:
            return
        now, mono = time.time()*1000, time.monotonic()
        elapsed = (mono-monotonic)*1000
        after_stop = (mono-stop_mono)*1000 if stop_mono is not None else 0
        if now >= hard or elapsed >= hard-wall or after_stop >= 300000:
            escalated = True
            print(json.dumps({'event':'successor_process_hard_stop','role':role,'normalExitConfirmed':False,'automaticRetry':False}),flush=True)
            child.kill()
            child.wait(timeout=5)
        elif stopping and not escalated and (now >= hard-60000 or elapsed >= hard-wall-60000 or after_stop >= 240000):
            escalated = True
            print(json.dumps({'event':'successor_process_term_escalation','role':role,'normalExitConfirmed':False,'automaticRetry':False}),flush=True)
            child.terminate()
    try:
        for sig in (signal.SIGINT,signal.SIGTERM,getattr(signal,'SIGHUP',signal.SIGTERM)):
            if sig not in originals:
                originals[sig] = signal.signal(sig, stop)
        if sha(ordinary(window_file)) != expected or time.time()*1000 > start+120000:
            raise RuntimeError('first admission changed')
        child_args = [str(node),str(entry)] + ([str(window_file),expected] if role=='host' else [])
        child = subprocess.Popen(child_args,cwd=home,env=env,stdin=subprocess.DEVNULL)
        while child.poll() is None:
            now, mono = time.time()*1000, time.monotonic()
            external = Path(str(base)+'.stopped.json').exists() or (window_file.parent/'exchange'/window['windowId']/'owner-stop.request.json').exists() or (window_file.parent/'exchange'/window['windowId']/'native-stop-result.json').exists()
            if external or now < last_wall or mono < last_mono or now >= normal or (mono-monotonic)*1000 >= normal-wall or sha(ordinary(window_file)) != expected:
                stop()
            enforce_exit()
            last_wall, last_mono = now, mono
            time.sleep(0.25)
        if not stopping or child.returncode != 0 or escalated:
            failures.append(RuntimeError(role+' exit was not a confirmed normal stop; no automatic restart'))
    except Exception as error:
        failures.append(error)
    finally:
        try:
            stop()
            # A failed observation or stop-latch write cannot orphan this child.
            while child is not None and child.poll() is None:
                enforce_exit()
                time.sleep(0.25)
        finally:
            for sig, previous in originals.items():
                signal.signal(sig, previous)
    if len(failures) == 1:
        raise failures[0]
    if failures:
        raise SupervisionFailure(role,failures) from failures[0]


if __name__ == '__main__':
    try:
        if len(sys.argv) not in (3,4):
            raise RuntimeError('explicit window file and digest required')
        launch(sys.argv[1],sys.argv[2],sys.argv[3] if len(sys.argv)==4 else 'gateway')
    except Exception:
        print(json.dumps({'event':'successor_gateway_supervision_stopped','automaticRetry':False,'requiresExitAccounting':True}),file=sys.stderr)
        raise SystemExit(1)
