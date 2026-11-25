"""Volatile native display projections. Reading a reminder never approves a tool."""
from __future__ import annotations
import re
import time
import uuid
from urllib.error import HTTPError
from companion import (
    AMBER, CENTER, COPPER, FAINT, INK, INSET, MUTED, PAPER, SIZE, STATES, TONAL_BG, TONAL_INK,
    Image, ImageDraw, ImageFont, draw_pill, draw_polar_dots, draw_ring_gauge, load_bold_font, resolve_theme, truncate_line, wrap_clamped,
)

TRIAD_CENTERS = ((233, 148), (150, 286), (316, 286))
PROVIDER_NAMES = {
    'claude': 'Claude', 'anthropic': 'Claude', 'codex': 'Codex', 'openai': 'OpenAI',
    'gemini': 'Gemini', 'antigravity': 'Gemini', 'google': 'Gemini', 'cursor': 'Cursor',
    'kimi': 'Kimi', 'moonshot': 'Kimi', 'glm': 'GLM', 'zai': 'GLM', 'zhipu': 'GLM',
    'grok': 'Grok', 'xai': 'Grok', 'devin': 'Devin', 'opencode': 'OpenCode',
    'copilot': 'Copilot', 'deepseek': 'DeepSeek',
}
_OPAQUE_RE = re.compile(r'^(?:(?:sha256:|0x|acct_|id_)?[0-9a-fA-F]{16,}|[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12})$')


def is_opaque_hash(value) -> bool:
    if not isinstance(value, str):
        return True
    token = value.strip()
    if not token or token.lower() in ('default', 'unknown', 'opaque', 'none', 'null'):
        return True
    return bool(_OPAQUE_RE.match(token))


def short_provider_label(account: dict) -> str | None:
    raw_provider = str(account.get('provider') or '').strip()
    raw_label = str(account.get('label') or '').strip()
    raw_acct = str(account.get('account') or '').strip()
    clean_parts = [
        p.strip() for p in re.split(r'[·/|:\s]+', raw_label)
        if p.strip() and not is_opaque_hash(p)
    ]
    provider_clean = '' if is_opaque_hash(raw_provider) else raw_provider
    acct_clean = '' if is_opaque_hash(raw_acct) else raw_acct
    if not clean_parts and not provider_clean and not acct_clean:
        return None
    mapped = PROVIDER_NAMES.get(provider_clean.lower())
    if mapped:
        return mapped
    if clean_parts:
        joined = ' '.join(clean_parts)
        return PROVIDER_NAMES.get(joined.lower(), joined[:10])
    if provider_clean:
        return provider_clean[:10]
    return PROVIDER_NAMES.get(acct_clean.lower(), acct_clean[:10])


def usage_triad_accounts(quota: dict) -> list[dict]:
    ranked = []
    for idx, account in enumerate((quota or {}).get('accounts', [])):
        if not isinstance(account, dict):
            continue
        label = short_provider_label(account)
        if not label:
            continue
        windows = [w for w in account.get('windows', []) if isinstance(w, dict)]
        numeric = [
            w for w in windows
            if isinstance(w.get('used_percent'), (int, float)) and not isinstance(w.get('used_percent'), bool)
        ]
        fresh_numeric = [w for w in numeric if not w.get('stale')]
        chosen = max(fresh_numeric or numeric, key=lambda w: float(w['used_percent']), default=None)
        pct = float(chosen['used_percent']) if chosen is not None else None
        stale = bool(chosen.get('stale')) if chosen is not None else any(w.get('stale') for w in windows)
        ranked.append((pct is not None, not stale, pct if pct is not None else -1.0, -idx, {
            'label': label, 'percent': pct, 'stale': stale,
        }))
    ranked.sort(reverse=True)
    return [entry[-1] for entry in ranked[:3]]


def read_views(gateway):
    personal_locked=False
    try:summary=gateway.pages()
    except HTTPError as error:
        error.close()
        if error.code!=423:raise
        # Vault lock affects personal summaries; independently authorized
        # reminders and quota remain readable through their own endpoints.
        summary=[];personal_locked=True
    activities=gateway.request('/v1/activities').get('activities')
    quota=gateway.request('/v1/quota').get('quota')
    if not isinstance(activities,list) or len(activities)>256 or not isinstance(quota,dict):
        raise ValueError('Invalid device projection')
    reminders=[]
    waiting_ids=[]
    for item in activities:
        status=item.get('status')
        if status not in ('unread','waiting','needs_confirmation','needs_attention'):continue
        identity=item.get('id')
        if str(uuid.UUID(identity))!=identity or not isinstance(item.get('title'),str) or not isinstance(item.get('body'),str):
            raise ValueError('Invalid reminder')
        reminders.append({'id':identity,'title':item['title'],'body':item['body']})
        if status in ('waiting','needs_confirmation','needs_attention') or item.get('requires_confirmation') is True or '等待你确认' in item['title'] or '等待你处理' in item['title']:
            waiting_ids.append(identity)
    return {'summary':summary,'personal_locked':personal_locked,'attention':reminders,'waiting_ids':waiting_ids,'quota':quota,'checked':time.monotonic()}


def content_pages(view, snapshot, font):
    pages = []
    if view == 1:
        items = snapshot.get('summary', [])
        for idx, item in enumerate(items):
            if item['expiresAt'] <= time.time() * 1000:
                raise ValueError('Shared permission expired')
            nxt = items[(idx + 1) % len(items)]['label'] if len(items) > 1 else ''
            pages.append({
                'eyebrow': f"{STATES[item['state']]} · v{item['revision']}",
                'lines': wrap_clamped(item['label'], font, 340, 3),
                'subtitle': '',
                'preview': nxt,
                'caption': f"{STATES[item['state']]} · 原版本 v{item['revision']}",
                'readId': None,
            })
    elif view == 2:
        items = snapshot.get('attention', [])
        for idx, item in enumerate(items):
            lines = wrap_clamped(item['title'], font, 340, 3)
            body = ' '.join(str(item.get('body') or '').split())
            subtitle = body if body and len(lines) <= 2 else ''
            nxt = items[(idx + 1) % len(items)]['title'] if len(items) > 1 else ''
            eyebrow = '待处理提醒' if len(items) <= 1 else f'待处理提醒 · {idx + 1}/{len(items)}'
            pages.append({
                'eyebrow': eyebrow,
                'lines': lines,
                'subtitle': subtitle,
                'preview': nxt,
                'caption': '阅读提醒不代表工具审批',
                'readId': item['id'],
            })
    else:
        accounts = usage_triad_accounts(snapshot.get('quota', {}))
        if accounts:
            pages.append({
                'eyebrow': '用量',
                'lines': [a['label'] for a in accounts],
                'accounts': accounts,
                'caption': '已授权用量 · 以采样时刻为准',
                'readId': None,
            })
    return pages


def render_view(font_path, view, snapshot, page=0, dot_index=None, dot_count=3, theme='light'):
    pal = resolve_theme(theme)
    image = Image.new('RGB', (SIZE, SIZE), pal['canvas']); draw = ImageDraw.Draw(image)
    eyebrow_font = ImageFont.truetype(str(font_path), 22)
    title_font, has_bold = load_bold_font(font_path, 34)
    pct_font, _ = load_bold_font(font_path, 30)
    pill_font, _ = load_bold_font(font_path, 26)
    sw = 0 if has_bold else 1
    fresh = bool(snapshot) and time.monotonic() - snapshot.get('checked', 0) < 12
    try:
        pages = content_pages(view, snapshot, title_font) if fresh else []
    except ValueError:
        pages = []; fresh = False
    page = max(0, min(page, len(pages) - 1))
    entry = pages[page] if pages else None
    read_id = entry['readId'] if entry else None

    if view == 3:
        draw.text((CENTER, 66), '用量', font=eyebrow_font, fill=pal['muted'], anchor='mm')
        if entry and entry.get('accounts'):
            accounts = entry['accounts']
            for idx, (cx, cy) in enumerate(TRIAD_CENTERS):
                if idx < len(accounts):
                    acct = accounts[idx]
                    pct = acct['percent']
                    ring_color = pal['stale_ring'] if acct['stale'] else (pal['amber'] if pct is not None and pct >= 90 else pal['action'])
                    draw_ring_gauge(image, cx, cy, r=46, width=9, percent=pct, track_color=pal['inset'], fill_color=ring_color)
                    pct_text = f"{round(pct)}%" if pct is not None else '—'
                    pct_ink = pal['muted'] if acct['stale'] or pct is None else (pal['amber'] if pct >= 90 else pal['ink'])
                    draw.text((cx, cy), pct_text, font=pct_font, fill=pct_ink, anchor='mm', stroke_width=sw if pct is not None else 0)
                    draw.text((cx, cy + 64), truncate_line(acct['label'], eyebrow_font, 112), font=eyebrow_font, fill=pal['muted'], anchor='mm')
                else:
                    draw_ring_gauge(image, cx, cy, r=46, width=9, percent=None, track_color=pal['inset'], fill_color=pal['action'])
        else:
            empty = '等待用量采样' if fresh else '连接或许可不可用'
            draw.text((CENTER, 206), empty, font=title_font, fill=pal['ink'], anchor='mm', stroke_width=sw)
            if not fresh:
                draw.text((CENTER, 254), '旧内容已清除', font=eyebrow_font, fill=pal['muted'], anchor='mm')
    else:
        default_head = '事项摘要' if view == 1 else '待处理提醒'
        head = entry['eyebrow'] if entry else default_head
        draw.text((CENTER, 78), truncate_line(head, eyebrow_font, 224), font=eyebrow_font, fill=pal['muted'], anchor='mm')
        if entry:
            lines = entry['lines'][:3]
            base_y = (176 if view == 2 else 194) - (len(lines) - 1) * 22
            for i, line in enumerate(lines):
                draw.text((CENTER, base_y + i * 44), line, font=title_font, fill=pal['ink'], anchor='mm', stroke_width=sw)
            if entry.get('subtitle'):
                sub_y = base_y + len(lines) * 44 - 2
                draw.text((CENTER, sub_y), truncate_line(entry['subtitle'], eyebrow_font, 316), font=eyebrow_font, fill=pal['muted'], anchor='mm')
            if entry.get('preview'):
                preview_y = 284 if view == 2 else 306
                draw.text((CENTER, preview_y), truncate_line(entry['preview'], eyebrow_font, 248), font=eyebrow_font, fill=pal['faint'], anchor='mm')
            if read_id:
                draw_pill(image, (143, 316, 323, 376), fill=pal['selection'], label='标已读', font=pill_font, text_color=pal['on_selection'], bold=False)
        else:
            if view == 1 and fresh and snapshot.get('personal_locked'):
                msg, sub = '请在可信设备解锁', '个人摘要已保护'
            elif view == 1 and fresh:
                msg, sub = '暂无共享摘要', ''
            elif view == 2 and fresh:
                msg, sub = '当前没有未读提醒', ''
            else:
                msg, sub = '连接或许可不可用', '旧内容已清除'
            draw.text((CENTER, 206 if sub else 220), msg, font=title_font, fill=pal['ink'], anchor='mm', stroke_width=sw)
            if sub:
                draw.text((CENTER, 256), sub, font=eyebrow_font, fill=pal['muted'], anchor='mm')

    active_dot = ({4: 0, 3: 1}.get(view, 2)) if dot_index is None else dot_index
    draw_polar_dots(image, active_dot, dot_count, active_color=pal['action'], inactive_color=pal['dot_inactive'])
    return image, 16 if read_id else 0, max(1, len(pages)), page, read_id
