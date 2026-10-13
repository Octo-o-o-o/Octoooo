#!/usr/bin/env python3
"""Replay the exact synthetic HTTP projection into existing Q10/round renderers."""
import argparse
import json
import sys
from datetime import datetime
from pathlib import Path
parser = argparse.ArgumentParser()
parser.add_argument('--platform', required=True, choices=['q10', 'round'])
parser.add_argument('--candidate', required=True)
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
out = root / 'artifacts/r6/weak-surfaces'
snapshot = json.loads((out / 'projection.json').read_text())
now = datetime.fromisoformat(snapshot['generated_at'].replace('Z', '+00:00'))
if args.platform == 'q10':
    sys.path.insert(0, str(Path(args.candidate) / 'ai-terminal'))
    import q10_monitor as q
    model = q.adapt(snapshot, now=now.replace(tzinfo=None))
    assert model['schema_ok'] and len(model['attention']) == 51
    for page in ['quota', 'tasks', 'ask']:
        result = q.render_page(model, page, width=36, height=24)
        (out / ('q10-' + page + '.txt')).write_text(result)
    assert '132%' in q.render_page(model, 'quota', width=36)
    assert '0%' not in q.render_page(model, 'quota', width=36)
    assert not q.mark_offline(model)['attention']
    pages = [q.render_page(model, 'ask', width=36, height=24, offset=i) for i in range(51)]
    (out / 'q10-attention-pages.txt').write_text('\n'.join(pages))
    print(json.dumps({'platform': 'q10', 'activities': 51, 'rendered_offsets': 51, 'automatic_read': False}))
else:
    sys.path.insert(0, str(Path(args.candidate) / 'mini/host'))
    from adapter import adapt, mark_offline
    from render import render_page
    from nav import browsing_items
    from protocol import PAGE_ATTENTION
    model = adapt(snapshot, now=now)
    assert model.schema_ok and len(browsing_items(model, PAGE_ATTENTION)) == 51
    for page in ['quota', 'tasks', 'attention']:
        result = render_page(model, page)
        result.image.save(out / ('round-' + page + '.png'))
        assert not result.hits
    for i, item in enumerate(browsing_items(model, PAGE_ATTENTION)):
        result = render_page(model, 'attention', item_id=item.id)
        assert result.item_id == item.id and not result.hits
        if i == 50: result.image.save(out / 'round-attention-last.png')
    assert not mark_offline(model).attention
    print(json.dumps({'platform': 'round', 'activities': 51, 'rendered_items': 51, 'execution_hits': 0}))
