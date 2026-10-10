"""Validate documentation packaging, not product implementation or acceptance."""
from pathlib import Path
import hashlib
import json
import re
import zipfile
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parents[1]

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def main():
    docs = sorted(ROOT.glob('*.md'))
    for path in docs:
        content = path.read_text(encoding='utf-8-sig')
        assert content.strip() and '\ufffd' not in content, path
        for target in re.findall(r'\]\(([^)]+)\)', content):
            if '://' not in target and not target.startswith('#'):
                assert (path.parent / target.split('#')[0]).exists(), (path, target)
    text = '\n'.join(p.read_text(encoding='utf-8-sig') for p in docs)
    for prefix, start, stop in [('R', 1, 23), ('W', 0, 18), ('T', 1, 17)]:
        for i in range(start, stop):
            assert f'{prefix}{i:02d}' in text
    for i in range(1, 11):
        assert f'SEC-{i:02d}' in text
    reviews = sorted((ROOT / 'reviews').glob('*.md'))
    assert len(reviews) >= 8, 'Four initial and four revised reviews required'
    for p in (ROOT / 'research').rglob('*.json'):
        json.loads(p.read_text(encoding='utf-8-sig'))
    sources = [
        (ROOT / 'inputs/01-Saydo建议.txt', Path(r'C:\Users\satan\.codex\attachments\c7b5f7ad-11f2-49bc-b99d-f0ab91b05ca6\已粘贴的文本.txt')),
        (ROOT / 'inputs/02-OctoAgent建议.txt', Path(r'C:\Users\satan\.codex\attachments\d28e2724-3dc7-4755-af91-2bb695533848\已粘贴的文本.txt')),
    ]
    for copy, original in sources:
        assert digest(copy) == digest(original), copy
    previous = ROOT / 'inputs/此前完整研究.zip'
    assert digest(previous) == '40833138114f5dd74358bdbfaffe3263f73c137dfaac7d8d010702edada40ded'
    with zipfile.ZipFile(previous) as z:
        assert z.testzip() is None
        historical_files = sum(not x.is_dir() for x in z.infolist())
    result = {
        'checked_at_utc': datetime.now(timezone.utc).isoformat(),
        'scope': 'Documentation encoding, relative links, identifiers, source copies, JSON, archive integrity only; not product test results or semantic proof.',
        'root_markdown_files': len(docs),
        'review_files': len(reviews),
        'historical_archive_files': historical_files,
        'source_copies_identical': True,
        'identifiers_present': 'R01-R22 W00-W17 T01-T16 SEC-01-10',
        'result': 'pass',
    }
    (ROOT / 'validation.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    files = sorted(p for p in ROOT.rglob('*') if p.is_file() and p.name != 'MANIFEST.sha256')
    (ROOT / 'MANIFEST.sha256').write_text(''.join(f'{digest(p)}  {p.relative_to(ROOT).as_posix()}\n' for p in files), encoding='utf-8')
    files.append(ROOT / 'MANIFEST.sha256')
    output = ROOT.with_suffix('.zip')
    with zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED) as z:
        for p in files:
            z.write(p, ROOT.name + '/' + p.relative_to(ROOT).as_posix())
    with zipfile.ZipFile(output) as z:
        assert z.testzip() is None
        assert len(z.namelist()) == len(files)
        for p in files:
            assert z.read(ROOT.name + '/' + p.relative_to(ROOT).as_posix()) == p.read_bytes()
    output.with_suffix('.zip.sha256').write_text(digest(output) + '  ' + output.name + '\n', encoding='utf-8')
    print(json.dumps({**result, 'packaged_files': len(files), 'zip': str(output), 'bytes': output.stat().st_size, 'sha256': digest(output)}, ensure_ascii=False, indent=2))

if __name__ == '__main__':
    main()
