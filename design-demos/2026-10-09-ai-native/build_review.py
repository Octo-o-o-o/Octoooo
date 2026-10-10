"""Package the local design review without publishing anything."""
from pathlib import Path
import base64
import hashlib
import json
import zipfile

root = Path(__file__).resolve().parent
dist = root / 'frontend' / 'dist'
html = (dist / 'index.html').read_text(encoding='utf-8')
for name in ('style.css', 'native.css', 'workspace.css'):
    html = html.replace(f'<link rel="stylesheet" href="{name}">', '<style>' + (dist / name).read_text(encoding='utf-8') + '</style>')
for name in ('app.js', 'native.js', 'workspace.js'):
    html = html.replace(f'<script src="{name}"></script>', '<script>' + (dist / name).read_text(encoding='utf-8') + '</script>')
for name in ('anyvia-mark.svg', 'anyvia-favicon.svg'):
    html = html.replace('assets/' + name, 'data:image/svg+xml;base64,' + base64.b64encode((dist / 'assets' / name).read_bytes()).decode())
for name, mime in [('homepage-notes.md','text/plain;charset=utf-8'),('comparison.csv','text/csv;charset=utf-8'),('output-illustration.svg','image/svg+xml')]:
    encoded = base64.b64encode((dist / 'assets' / name).read_bytes()).decode()
    expression = "URL.createObjectURL(new Blob([Uint8Array.from(atob('" + encoded + "'),c=>c.charCodeAt(0))],{type:'" + mime + "'}))"
    html = html.replace("'assets/" + name + "'", expression)
(root / 'frontend' / 'Anyvia-AI-Native-Demo.html').write_text(html, encoding='utf-8')
repo = root.parent.parent
sources = [repo / 'docs/brand/README.md', repo / 'docs/brand/design-translation.md', repo / 'docs/brand/chart-style.md', repo / 'anyvia-site/index.html', repo / 'docs/plan/2026-09-21-voice-project-conversations.md', repo / 'apps/gateway/src/modules/usage/domain/quota.ts', repo / 'apps/gateway/src/modules/usage/application/quota-projection.ts']
baseline = Path('C:/Users/satan/Downloads/Anyvia_Complete_Upgrade_2026-10-09')
sources.extend(baseline.glob('*.md'))
(root / 'review/source-manifest.json').write_text(json.dumps([{'path': str(p), 'sha256': hashlib.sha256(p.read_bytes()).hexdigest()} for p in sources], ensure_ascii=False, indent=2), encoding='utf-8')
assert (dist / 'assets/anyvia-mark.svg').read_bytes() == (repo / 'docs/brand/anyvia-mark.svg').read_bytes()
assert (dist / 'assets/anyvia-favicon.svg').read_bytes() == (repo / 'docs/brand/export/anyvia-favicon.svg').read_bytes()
qa = json.loads((root / 'review/qa-results.json').read_text(encoding='utf-8'))
assert all(x['pass'] for x in qa['checks'])
extra_qa = json.loads((root / 'review/qa-spaces-artifacts.json').read_text(encoding='utf-8'))
assert all(x['pass'] for x in extra_qa['checks'])
files = sorted(p for p in root.rglob('*') if p.is_file() and p.name != 'MANIFEST.sha256' and '__pycache__' not in p.parts)
(root / 'MANIFEST.sha256').write_text('\n'.join(hashlib.sha256(p.read_bytes()).hexdigest() + '  ' + p.relative_to(root).as_posix() for p in files) + '\n', encoding='utf-8')
output = Path('C:/Users/satan/Downloads/Anyvia_Spaces_Artifacts_Demo_Review_2026-10-09.zip')
with zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED) as z:
    for p in files + [root / 'MANIFEST.sha256']:
        z.write(p, p.relative_to(root))
with zipfile.ZipFile(output) as z:
    assert z.testzip() is None
print(json.dumps({'archive': str(output), 'files': len(files) + 1, 'bytes': output.stat().st_size, 'sha256': hashlib.sha256(output.read_bytes()).hexdigest(), 'previous_ui_checks': len(qa['checks']), 'new_ui_checks': len(extra_qa['checks']), 'official_brand_assets_exact': True}, ensure_ascii=False))
