"""Explicit project voice mode. Paired device credentials only; every send needs a screen tap."""
from __future__ import annotations
import argparse
import base64
import hashlib
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import queue
import shutil
import struct
import subprocess
import threading
from datetime import datetime
import time
from urllib.error import HTTPError
from urllib.request import Request
import uuid
import zlib
from companion import (
    CENTER, COPPER, Gateway, INK, INSET, MUTED, PAPER, SIZE, TONAL_BG, TONAL_INK,
    Image, ImageDraw, ImageFont, draw_mic_icon, draw_pill, draw_polar_dots, frame, load_bold_font, resolve_theme, truncate_line, wrap_clamped, wrapped,
)

from device_views import read_views, render_view
from ambient import load as load_ambient, mix as mix_rgb, palette as ambient_palette, render as render_ambient

RECORD, SEND = 4, 16

class AgentGateway(Gateway):
    def request(self, path, body=None):
        allowed = path in ('/v1/activities','/v1/quota','/v2/agent-input/catalog') or path.startswith('/v2/agent-input/request?request_id=')
        if body is not None:
            allowed = path == '/v2/agent-input/requests' or (path.startswith('/v1/activities/') and path.endswith('/read') and str(uuid.UUID(path.split('/')[3]))==path.split('/')[3] and body=={})
        if not allowed: raise ValueError('Not a device project-input path')
        headers = {**self.headers, 'Content-Type': 'application/json'}
        data = json.dumps(body).encode() if body is not None else None
        with self.transport.open(Request(self.origin+path, headers=headers, data=data), timeout=8) as response:
            raw = response.read(131073)
        if len(raw)>131072: raise ValueError('Response exceeds bound')
        return json.loads(raw)

    def project(self, project_id):
        result = self.request('/v2/agent-input/catalog')
        matches = [p for p in result.get('projects',[]) if p.get('id')==project_id]
        if len(matches)!=1 or not matches[0].get('workspace_revision'): raise ValueError('Project permission unavailable')
        return matches[0]

class Recording:
    """Reject stale epochs, gaps, duplicates, oversize data, and corrupt recordings."""
    def __init__(self, event, epoch):
        if event.get('epoch')!=epoch or type(event.get('id')) is not int: raise ValueError('Stale recording')
        self.id, self.epoch = event['id'], epoch
        self.data = bytearray(); self.expected = None; self.sequence = 0; self.streaming = False

    def feed(self, event):
        if event.get('id')!=self.id or event.get('epoch')!=self.epoch: raise ValueError('Recording changed')
        kind = event['type']
        if kind=='voice_pcm_begin':
            size=event.get('bytes')
            self.streaming=event.get('streaming') is True
            if self.streaming: size=event.get('max_bytes')
            if self.expected is not None or type(size) is not int or not 8000<=size<=5760000 or size%2 or event.get('sample_rate')!=16000 or event.get('channels')!=1: raise ValueError('Invalid PCM header')
            self.expected=size
        elif kind=='voice_pcm_chunk':
            if self.expected is None or event.get('seq')!=self.sequence: raise ValueError('Missing or duplicate audio chunk')
            chunk=base64.b64decode(event.get('data',''),validate=True)
            if not 0<len(chunk)<=1024 or len(self.data)+len(chunk)>self.expected: raise ValueError('Audio overflow')
            self.data.extend(chunk); self.sequence+=1
        elif kind=='voice_pcm_end':
            size=len(self.data)
            if self.expected is None or not 8000<=size<=self.expected or size%2 or event.get('bytes')!=size or (not self.streaming and size!=self.expected) or event.get('crc32')!=zlib.crc32(self.data)&0xffffffff: raise ValueError('Incomplete PCM or checksum mismatch')
            return bytes(self.data)
        else: raise ValueError('Unknown recording event')
        return None

    def clear(self):
        self.data[:]=b'\0'*len(self.data); self.data.clear()

def transcribe(args, pcm):
    command=[args.node,str(Path(__file__).with_name('transcribe.mjs')),'--identity',str(args.identity)]
    if args.ca: command+=['--ca',args.ca]
    result=subprocess.run(command,input=pcm,capture_output=True,timeout=95,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    if result.returncode: raise ValueError('语音识别失败，请重新录音')
    value=json.loads(result.stdout)
    if not isinstance(value.get('text'),str) or not 0<len(value['text'].encode())<=4000: raise ValueError('识别文字无效')
    return value

def save_request(path, body, device):
    temporary=path.with_name(path.name+'.'+uuid.uuid4().hex)
    with temporary.open('x',encoding='utf8') as stream:
        json.dump({'deviceId':device,'request':body},stream,ensure_ascii=False)
    os.replace(temporary,path)

def await_receipt(gateway, request):
    end=time.monotonic()+200
    while time.monotonic()<end:
        result=gateway.request('/v2/agent-input/request?request_id='+str(uuid.UUID(request['request_id'])))
        if result.get('state') in ('completed','failed','expired','delivery_unknown','cancelled'):
            return result
        time.sleep(1)
    raise ValueError('回复仍在等待；保留原请求，不会自动重发')

def submit(gateway, request, project, journal, device):
    current=gateway.project(project['id'])
    if current['workspace_revision']!=project['workspace_revision']: raise ValueError('接收方已变化，文字未发送')
    save_request(journal,request,device)
    # Exactly one POST. A lost receipt is queried by the original UUID, never resubmitted.
    try: gateway.request('/v2/agent-input/requests',request)
    except Exception: pass
    return await_receipt(gateway,request)

OBS_SETTLE_SEC = 300.0
HITL_WAKE_SEC = 15.0


def is_quiet_hours(now_dt: datetime) -> bool:
    hm = (now_dt.hour, now_dt.minute)
    return hm >= (22, 30) or hm < (7, 0)


def standby_counts(views: dict, now: float) -> tuple[int, int, bool, set[str]]:
    fresh = bool(views) and (now - views.get('checked', -999.0) < 12.0)
    if not fresh:
        return 0, 0, False, set()
    attention = views.get('attention', [])
    explicit_waiting = set(views.get('waiting_ids', []))
    waiting_ids: set[str] = set()
    for item in attention:
        iid = str(item.get('id', ''))
        title = str(item.get('title', ''))
        if (
            iid in explicit_waiting
            or item.get('waiting') is True
            or item.get('status') in ('waiting', 'needs_confirmation', 'needs_attention')
            or '等待你确认' in title
            or '等待你处理' in title
        ):
            waiting_ids.add(iid)
    waiting_count = len(waiting_ids)
    unread_count = max(0, len(attention) - waiting_count)
    return waiting_count, unread_count, True, waiting_ids


class StandbyController:
    """Two-stage Sundial / Obsidian standby, E1/E2/E5 presence, and active-work hold."""

    def __init__(self, now: float = 0.0):
        self.last_interaction_ts = float(now)
        self.wake_until_ts = 0.0
        self.seen_waiting_ids: set[str] = set()
        self.baselined = False
        self.pill_sequences: set[int] = set()
        self.cached_key = None
        self.cached_image = None

    def is_obsidian(self, now: float, view: int) -> bool:
        return view == 4 and (now - self.last_interaction_ts >= OBS_SETTLE_SEC) and (now >= self.wake_until_ts)

    def can_auto_standby(self, view: int, phase: str, recording, work, journal_exists: bool, now: float) -> bool:
        if recording is not None or phase not in ('ready', 'reply', 'error') or work is not None or journal_exists:
            self.last_interaction_ts = now
            return False
        return view != 4 and (now - self.last_interaction_ts >= 60.0)

    def on_views_updated(self, views: dict, now: float, now_dt: datetime) -> bool:
        _, _, gateway_ok, waiting_ids = standby_counts(views, now)
        if not gateway_ok:
            return False
        new_waiting = waiting_ids - self.seen_waiting_ids
        was_baselined = self.baselined
        self.seen_waiting_ids = set(waiting_ids)
        self.baselined = True
        if new_waiting and (was_baselined or self.is_obsidian(now, 4)) and not is_quiet_hours(now_dt):
            self.wake_until_ts = max(self.wake_until_ts, now + HITL_WAKE_SEC)
            self.cached_key = None
            return True
        return False

    def on_revoked(self) -> None:
        self.seen_waiting_ids.clear()
        self.baselined = False
        self.pill_sequences.clear()
        self.wake_until_ts = 0.0
        self.cached_key = None
        self.cached_image = None

    def handle_touch(self, event: dict, view: int, views: dict, now: float) -> tuple[str, int]:
        kind = event.get('type', '')
        if self.is_obsidian(now, view):
            self.last_interaction_ts = now
            self.wake_until_ts = 0.0
            self.cached_key = None
            return 'wake_only', view
        self.last_interaction_ts = now
        if view == 4:
            waiting_count, unread_count, gateway_ok, _ = standby_counts(views, now)
            has_pill = gateway_ok and (waiting_count > 0 or unread_count > 0)
            if has_pill:
                seq = event.get('seq')
                x, y = event.get('x'), event.get('y')
                hit_coords = isinstance(x, int) and isinstance(y, int) and 100 <= x <= 366 and 304 <= y <= 386
                if kind == 'standby_pill_tap' or hit_coords or (kind == 'voice_send' and seq in self.pill_sequences):
                    self.pill_sequences.clear()
                    return 'jump_attention', 2
        return 'continue', view

    def render_standby(self, font_path, layout_value, views: dict, now: float, now_dt: datetime, dot_idx: int, dot_count: int):
        obsidian = self.is_obsidian(now, 4)
        waiting_count, unread_count, gateway_ok, _ = standby_counts(views, now)
        has_presence = gateway_ok and (waiting_count > 0 or unread_count > 0)
        synced = now_dt.year >= 2025
        time_key = (now_dt.year, now_dt.month, now_dt.day, now_dt.hour, now_dt.minute) if synced else (0, 0, 0, 0, 0)
        if obsidian:
            key = ('obsidian', synced, time_key, has_presence)
        else:
            key = (
                'sundial',
                json.dumps(layout_value, sort_keys=True),
                synced,
                time_key,
                waiting_count if gateway_ok else 0,
                unread_count if gateway_ok else 0,
                gateway_ok,
                dot_idx,
                dot_count,
            )
        if key != self.cached_key or self.cached_image is None:
            img = render_ambient(
                font_path,
                layout_value,
                now=now_dt,
                waiting_count=waiting_count,
                unread_count=unread_count,
                gateway_ok=gateway_ok,
                obsidian=obsidian,
            )
            if not obsidian:
                m = (now_dt.hour * 60 + now_dt.minute) if synced else 0
                sky, ink_rgb, _ = ambient_palette(m)
                draw_polar_dots(img, dot_idx, dot_count, active_color=ink_rgb, inactive_color=mix_rgb(sky, ink_rgb, 0.32))
            self.cached_key = key
            self.cached_image = img
        flags = SEND if (not obsidian and has_presence) else 0
        return self.cached_image, flags, obsidian

    def register_frame_seq(self, seq: int, view: int, flags: int, obsidian: bool) -> None:
        if view == 4 and not obsidian and (flags & SEND):
            self.pill_sequences.add(seq)
            if len(self.pill_sequences) > 8:
                self.pill_sequences.remove(min(self.pill_sequences))
        else:
            self.pill_sequences.clear()


def active_cycle(views, now, pinned_view=4):
    fresh = bool(views) and now - views.get('checked', 0) < 12
    has_unread = fresh and len(views.get('attention', [])) > 0
    core = [4, 3, 2 if has_unread else 0]
    if pinned_view not in core:
        core.append(pinned_view)
    return tuple(core)


def summarize_reply_lines(text, font, width=336, max_lines=8):
    cleaned = '\n'.join(
        line.lstrip('#*- ').strip()
        for line in str(text or '').splitlines()
        if line.strip()
    ) or str(text or '').strip()
    lines = wrapped(cleaned, font, width)
    if len(lines) <= max_lines:
        return lines
    head = lines[:max_lines - 1]
    tail = truncate_line(''.join(lines[max_lines - 1:]), font, width)
    return head + [tail]


def render_voice(font_path, project, phase, text, page=0, reminder_count=0, dot_index=2, dot_count=3, theme='light'):
    pal = resolve_theme(theme)
    image = Image.new('RGB', (SIZE, SIZE), pal['canvas']); draw = ImageDraw.Draw(image)
    eyebrow_font = ImageFont.truetype(str(font_path), 22)
    body_font = ImageFont.truetype(str(font_path), 28)
    pill_font, _ = load_bold_font(font_path, 26)
    head = truncate_line(project or 'Anyvia', eyebrow_font, 216)
    draw.text((CENTER, 68), head, font=eyebrow_font, fill=pal['muted'], anchor='mm')
    titles = {
        'ready': '按住麦克风说话',
        'recording': '正在录音',
        'uploading': '正在读取录音',
        'transcribing': '正在转写',
        'draft': '核对文字',
        'submitting': '等待回复',
        'reply': '回复',
        'error': '暂时未完成',
        'checking': '正在核对原请求',
        'unknown': '原请求仍需核对',
    }
    if phase == 'recording':
        lines = wrap_clamped(text, body_font, 320, 2)
        pages = 1; page = 0; visible = lines
    elif phase == 'reply':
        lines = summarize_reply_lines(text, body_font, 336, max_lines=8)
        pages = max(1, (len(lines) + 3) // 4); page = max(0, min(page, pages - 1))
        visible = lines[page * 4 : page * 4 + 4]
    else:
        lines = wrapped(text, body_font, 336)
        pages = max(1, (len(lines) + 3) // 4); page = max(0, min(page, pages - 1))
        visible = lines[page * 4 : page * 4 + 4]

    sub = titles.get(phase, phase)
    if pages > 1:
        sub = f'{sub} · {page + 1}/{pages}'
    elif reminder_count > 0 and phase == 'ready':
        sub = f'{sub} · {reminder_count} 提醒'
    sub_color = pal['on_selection'] if phase in ('recording', 'draft', 'unknown') else pal['muted']
    draw.text((CENTER, 102), truncate_line(sub, eyebrow_font, 252), font=eyebrow_font, fill=sub_color, anchor='mm')

    if phase == 'recording':
        start_y = 164 if len(visible) > 1 else 182
    else:
        start_y = 152 + (4 - len(visible)) * 14
    for i, line in enumerate(visible):
        draw.text((CENTER, start_y + i * 38), line, font=body_font, fill=pal['ink'], anchor='mm')

    if phase in ('ready', 'recording', 'reply', 'error'):
        flags = RECORD
    elif phase == 'draft' and page == pages - 1:
        flags = RECORD | SEND
    elif phase == 'unknown':
        flags = SEND
    else:
        flags = 0

    # Strictly inside x=105..361, y=308..376; zero bottom chord-clipping text.
    if phase == 'recording':
        draw_pill(image, (145, 310, 321, 374), fill=pal['action'], label='松开核对', font=pill_font, text_color=pal['on_action'])
    elif phase == 'draft' and page == pages - 1:
        draw_pill(image, (114, 309, 180, 375), fill=pal['inset'])
        draw_mic_icon(image, 147, 342, color=pal['on_selection'], scale_factor=0.95)
        draw_pill(image, (196, 309, 352, 375), fill=pal['action'], label='发送', font=pill_font, text_color=pal['on_action'])
    elif phase == 'draft':
        draw_pill(image, (145, 312, 321, 372), fill=pal['inset'], label='翻页核对', font=pill_font, text_color=pal['muted'])
    elif phase == 'unknown':
        draw_pill(image, (139, 310, 327, 374), fill=pal['selection'], label='核对原请求', font=pill_font, text_color=pal['on_selection'])
    elif flags & RECORD:
        draw_pill(image, (199, 308, 267, 376), fill=pal['action'])
        draw_mic_icon(image, CENTER, 342, color=pal['on_action'], scale_factor=1.05)
    else:
        draw_pill(image, (153, 314, 313, 370), fill=pal['inset'], label='请稍候', font=pill_font, text_color=pal['muted'])

    draw_polar_dots(image, dot_index, dot_count, active_color=pal['action'], inactive_color=pal['dot_inactive'])
    return image, flags, pages, page

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--identity',type=Path,required=True); parser.add_argument('--port',required=True)
    parser.add_argument('--font',type=Path,required=True); parser.add_argument('--ca')
    parser.add_argument('--agent-project',required=True); parser.add_argument('--node',default=shutil.which('node'))
    parser.add_argument('--evidence',type=Path)
    parser.add_argument('--view',choices=('voice','personal','attention','usage','ambient'),default='ambient')
    parser.add_argument('--theme',choices=('light','dark','auto'),default='auto')
    args=parser.parse_args(); args.agent_project=str(uuid.UUID(args.agent_project))
    if not args.node: parser.error('Node.js with the repository ws dependency is required')
    config=json.loads(args.identity.read_text(encoding='utf-8-sig')); gateway=AgentGateway(config,args.ca)
    journal=args.identity.with_suffix('.voice-request.json')
    import serial
    port=serial.Serial(None,115200,timeout=.1,write_timeout=4); port.dtr=False;port.rts=False;port.port=args.port;port.open()
    incoming=queue.Queue(maxsize=1024); stop=threading.Event()
    def reader():
        line=bytearray()
        try:
            while not stop.is_set():
                for byte in port.read(8192):
                    if byte==10:
                        try:
                            raw=bytes(line).decode('utf8')
                            if raw.startswith('ANYVIA '): incoming.put(json.loads(raw[7:]),timeout=1)
                            elif any(tag in raw for tag in ('ES7210','Adev_Codec','I2S')):
                                incoming.put({'type':'firmware_audio','message':raw[:180]},timeout=1)
                        except (ValueError,UnicodeError): pass
                        line.clear()
                    elif len(line)<2048: line.append(byte)
                    else: line.clear()
        except Exception: stop.set()
    threading.Thread(target=reader,daemon=True).start()
    project=None; checked=0.; epoch=0; uptime=0; ready=False; hidden=False
    phase='ready'; text='先说一句测试话语'; page=0; pages=1; recording=None; captured=None
    sequence=int(time.time())&0xffffffff; last_frame=0.; next_catalog=0.; draft_sequences=set();last_status_log=0.
    work=None; work_kind=''; catalog_work=None; generation=0; work_generation=0
    standby=StandbyController(time.monotonic()); ambient_path=args.identity.with_suffix('.ambient.json')
    initial_view=('voice','personal','attention','usage','ambient').index(args.view)
    view=initial_view; views={}; views_work=None; next_views=0.; read_id=None; view_sequences={};read_work=None
    report={'deviceId':config['deviceId'],'projectId':args.agent_project,'events':[]}
    def log(kind, **values):
        report['events'].append({'at':time.time(),'type':kind,**values}); report['events']=report['events'][-100:]
        print(json.dumps({'state':kind,**{k:v for k,v in values.items() if k not in ('text','result')}}),flush=True)
    def invalidate():
        nonlocal generation,recording,phase,text,captured,page,checked,views,view
        generation+=1; checked=0.; captured=None; views={};view=initial_view;view_sequences.clear(); page=0; draft_sequences.clear()
        standby.on_revoked()
        if recording: recording.clear(); recording=None
        phase='ready'; text='重新核对本机接收方'
    with ThreadPoolExecutor(max_workers=3) as pool:
      try:
        if journal.exists():
            saved=json.loads(journal.read_text(encoding='utf8'))
            if saved.get('deviceId')!=config['deviceId'] or saved.get('request',{}).get('project_id')!=args.agent_project: raise ValueError('Pending receipt belongs to another target')
            work=pool.submit(await_receipt,gateway,saved['request']);work_kind='submit';phase='checking';work_generation=generation
        while not stop.is_set():
            now=time.monotonic()
            # Keep frame renewal running while USB delivers a long audio burst.
            for _ in range(64):
                if incoming.empty(): break
                event=incoming.get_nowait();kind=event.get('type')
                if not isinstance(kind,str): continue
                if kind=='firmware_audio':log('firmware_audio',message=event.get('message',''));continue
                if kind=='ready' and event.get('firmware')=='anyvia-round-175c-v2':
                    if isinstance(event.get('status'),dict) and now-last_status_log>=30:
                        fields=('pmic_known','battery_present','battery_known','battery_percent','charging','usb_connected','gateway_known','gateway_ok','drawn')
                        log('device_status',**{key:event['status'][key] for key in fields if type(event['status'].get(key)) in (bool,int)})
                        last_status_log=now
                    if epoch and epoch!=event.get('epoch'): invalidate()
                    epoch=event.get('epoch',0);uptime=event.get('uptime_ms',0)
                    if type(event.get('private')) is bool: hidden=event['private']
                    ready=type(epoch) is int and epoch>0 and type(uptime) is int and event.get('microphone') is True
                elif kind=='privacy': hidden=True;ready=False;invalidate();log('privacy_cleared')
                elif kind=='resume': hidden=False;ready=False;invalidate();next_catalog=0
                elif kind=='frame':
                    report['lastFrameAccepted']=event.get('accepted')
                    if args.evidence and event.get('accepted'):
                        report['acceptedFrame']=event['seq']
                        matched=next((entry for entry in report.get('frames',[]) if entry['seq']==event['seq']),None)
                        if matched:report['acceptedFrameProof']=matched
                elif not hidden and ready and event.get('epoch')==epoch:
                    if kind in ('previous','next','voice_start','voice_send','touch','standby_pill_tap'):
                        outcome,next_view=standby.handle_touch(event,view,views,now)
                        if outcome=='wake_only':
                            last_frame=0;log('obsidian_woke_to_sundial');continue
                        if outcome=='jump_attention':
                            view=next_view;page=0;view_sequences.clear();next_views=0;last_frame=0;log('standby_pill_to_attention');continue
                    if view==0 and kind=='voice_start' and phase in ('ready','reply','error','draft') and project and now-checked<8 and not journal.exists() and work is None:
                        recording=Recording(event,epoch);captured=dict(project);phase='recording';text='请靠近麦克风说话';page=0;draft_sequences.clear();log('microphone_started',id=recording.id)
                    elif kind=='voice_level' and recording and event.get('id')==recording.id and phase=='recording':
                        peak=event.get('peak',0)
                        text='已收到声音\n松开后核对文字' if peak>=300 else '当前音量较低\n请靠近麦克风说话'
                    elif kind=='voice_capture' and recording and event.get('id')==recording.id:
                        report['capture']={k:event.get(k) for k in ('bytes','peak','codec_ok','lease_valid')};log('microphone_capture',**report['capture'])
                    elif kind.startswith('voice_pcm_') and recording:
                        try:
                            pcm=recording.feed(event)
                            if kind=='voice_pcm_begin' and not recording.streaming: phase='uploading'
                            if pcm is not None:
                                samples=struct.unpack('<'+'h'*(len(pcm)//2),pcm)
                                report['audio']={'bytes':len(pcm),'chunks':recording.sequence,'sampleRate':16000,'channels':1,'crcVerified':True,'peak':max(map(abs,samples)),'rms':round((sum(x*x for x in samples)/len(samples))**.5,2)}
                                log('microphone_upload_verified',**report['audio'])
                                work=pool.submit(transcribe,args,pcm);work_kind='transcribe';work_generation=generation
                                phase='transcribing';text='录音尚未发送给 Agent';recording.clear();recording=None
                        except Exception:
                            recording.clear();recording=None;phase='error';text='录音不完整，请重新按住说话';log('microphone_invalid')
                    elif kind in ('voice_error','voice_cancelled'):
                        if recording: recording.clear();recording=None
                        phase='error';text='录音过短、已取消或麦克风不可用';log(kind)
                    elif view==0 and kind=='voice_send' and phase=='unknown' and event.get('seq') in draft_sequences and work is None and journal.exists():
                        saved=json.loads(journal.read_text(encoding='utf8'))
                        if saved.get('deviceId')!=config['deviceId'] or saved.get('request',{}).get('project_id')!=args.agent_project: raise ValueError('Original request identity changed')
                        work=pool.submit(await_receipt,gateway,saved['request']);work_kind='submit';work_generation=generation
                        phase='checking';page=0;draft_sequences.clear();log('checking_original_receipt')
                    elif view==0 and kind=='voice_send' and phase=='draft' and event.get('seq') in draft_sequences and captured and work is None and not journal.exists():
                        request={'request_id':str(uuid.uuid4()),'project_id':captured['id'],'workspace_revision':captured['workspace_revision'],'text':text}
                        work=pool.submit(submit,gateway,request,captured,journal,config['deviceId']);work_kind='submit';work_generation=generation
                        phase='submitting';page=0;draft_sequences.clear();report['requestId']=request['request_id'];log('confirmed_submit',requestId=request['request_id'])
                    elif view==2 and kind=='voice_send' and read_id and view_sequences.get(event.get('seq'))==read_id and read_work is None and now-views.get('checked',0)<12:
                        read_work=pool.submit(gateway.request,'/v1/activities/'+str(uuid.UUID(read_id))+'/read',{});view_sequences.clear();log('reminder_read_requested',activityId=read_id)
                if kind in ('previous','next') and not hidden and ready and event.get('epoch')==epoch:
                    direction=1 if kind=='next' else -1
                    cycle=active_cycle(views,now,initial_view)
                    if view or phase in ('ready','reply','error'):
                        if direction<0 and page>0:page-=1
                        elif direction>0 and page+1<pages:page+=1
                        else:
                            slot=cycle.index(view) if view in cycle else 2
                            view=cycle[(slot+direction)%len(cycle)];page=0;view_sequences.clear();next_views=0
                        last_frame=0
                    elif phase=='draft':page=max(0,min(pages-1,page+direction));last_frame=0
            if read_work and read_work.done():
                try:read_work.result();log('reminder_read_acknowledged')
                except Exception:log('reminder_read_failed')
                read_work=None;views={};next_views=0;view_sequences.clear();last_frame=0
            if views_work and views_work.done():
                try:
                    value=views_work.result()
                    if value[0]==generation and not hidden:
                        prev_ids=[item['id'] for item in views.get('attention',[])]
                        new_ids=[item['id'] for item in value[1]['attention']]
                        if prev_ids!=new_ids:
                            view_sequences.clear()
                            if view==4:last_frame=0
                        views=value[1]
                        if standby.on_views_updated(views,now,datetime.now()):last_frame=0
                        log('native_views_refreshed',summaries=len(views['summary']),reminders=len(views['attention']),accounts=len(views['quota'].get('accounts',[])))
                except HTTPError as error:
                    try:error.close()
                    except Exception:pass
                    views={};view_sequences.clear();last_frame=0
                    if error.code in (401,403):
                        standby.on_revoked();project=None;checked=0.;log('device_revoked',status=error.code)
                    else:
                        log('native_views_unavailable')
                except Exception:
                    views={};view_sequences.clear();last_frame=0;log('native_views_unavailable')
                views_work=None
            if not hidden and now>=next_views and views_work is None:
                def collect(generation):return generation,read_views(gateway)
                views_work=pool.submit(collect,generation);next_views=now+5
            if catalog_work and catalog_work.done():
                try: project=catalog_work.result();checked=now
                except HTTPError as error:
                    try:error.close()
                    except Exception:pass
                    project=None;checked=0.;text='接收方许可不可用，请在本机核对'
                    if error.code in (401,403):
                        views={};view_sequences.clear();standby.on_revoked();last_frame=0;log('device_revoked',status=error.code)
                    if recording:recording.clear();recording=None
                    if phase in ('ready','reply','error'):captured=None
                except Exception:
                    project=None;checked=0.;text='接收方许可不可用，请在本机核对'
                    if recording:recording.clear();recording=None
                    if phase in ('ready','reply','error'):captured=None
                catalog_work=None
            if work and work.done():
                try:
                    value=work.result()
                    if work_kind=='submit' and value.get('state') in ('completed','failed','expired','cancelled') and journal.exists(): journal.unlink()
                    if work_generation==generation and not hidden:
                        if work_kind=='transcribe': phase='draft';text=value['text'];report['transcript']=text;log('transcript_ready')
                        else:
                            report['receipt']=value
                            if value.get('state')!='completed' or not value.get('result'): raise ValueError('请求结果待核对，请保留原回执')
                            phase='reply';text=value['result'];log('reply_completed',requestId=value['id'],nativeTurn=value.get('native_turn'))
                        page=0
                except Exception as error:
                    if work_generation==generation and not hidden: phase='unknown' if journal.exists() else 'error';text='原请求待核对，不会重发' if journal.exists() else str(error)[:80];log('round_failed')
                work=None
            if not hidden and now>=next_catalog and catalog_work is None:
                catalog_work=pool.submit(gateway.project,args.agent_project);next_catalog=now+3
            if standby.can_auto_standby(view,phase,recording,work,journal.exists(),now):
                view=4;page=0;view_sequences.clear();last_frame=0
            if not hidden and ready and now-last_frame>=2:
                cycle=active_cycle(views,now,initial_view)
                dot_idx=cycle.index(view) if view in cycle else min(2,len(cycle)-1)
                obsidian_frame=False
                if view==4:
                    now_dt=datetime.now()
                    image,flags,obsidian_frame=standby.render_standby(
                        args.font,
                        load_ambient(ambient_path),
                        views,
                        now,
                        now_dt,
                        dot_idx,
                        len(cycle),
                    )
                    pages=1;page=0;read_id=None
                elif view:
                    extra_kw = {'theme': args.theme} if getattr(args, 'theme', 'light') != 'light' else {}
                    image,flags,pages,page,read_id=render_view(args.font,view,views,page,dot_index=dot_idx,dot_count=len(cycle),**extra_kw)
                else:
                    authorized=bool(project and now-checked<8)
                    extra_kw = {'theme': args.theme} if getattr(args, 'theme', 'light') != 'light' else {}
                    image,flags,pages,page=render_voice(
                        args.font,
                        project['name'] if project else 'Anyvia',
                        phase if authorized else 'checking',
                        text if authorized else '正在核对接收方许可',
                        page,
                        len(views.get('attention',[])) if now-views.get('checked',0)<12 else 0,
                        dot_index=dot_idx,
                        dot_count=len(cycle),
                        **extra_kw,
                    )
                    if not authorized:flags=0
                if view and view!=4 and flags&SEND:view_sequences[(sequence+1)&0xffffffff]=read_id
                if len(view_sequences)>8:view_sequences.clear()

                if journal.exists() and phase!='unknown': flags=0
                # USB link metadata is separate from action permission and uses
                # only a fresh successful authenticated device projection.
                flags |= 0x20
                if views and now-views.get('checked',0)<12: flags |= 0x40
                sequence=(sequence+1)&0xffffffff
                standby.register_frame_seq(sequence,view,flags,obsidian_frame)
                packet=bytearray(frame(image,sequence,epoch,uptime+8000));struct.pack_into('<H',packet,6,flags);struct.pack_into('<I',packet,len(packet)-4,zlib.crc32(packet[:-4])&0xffffffff)
                port.write(packet);last_frame=now
                report.setdefault('frames',[]).append({'seq':sequence,'view':view,'crc32':struct.unpack_from('<I',packet,len(packet)-4)[0],'imageSha256':hashlib.sha256(image.tobytes()).hexdigest()});report['frames']=report['frames'][-8:]
                if view==0 and flags&SEND:
                    draft_sequences.add(sequence)
                    if len(draft_sequences)>8: draft_sequences.remove(min(draft_sequences))
                if args.evidence:
                    args.evidence.mkdir(parents=True,exist_ok=True);image.save(args.evidence/'round-current.png')
                    report.update(phase=phase,view=view,frameSequence=sequence,epoch=epoch,gatewayOk=bool(flags&0x40),summaryRevisions=[item['revision'] for item in views.get('summary',[])],reminderCount=len(views.get('attention',[])),quotaAccounts=len(views.get('quota',{}).get('accounts',[])))
                    (args.evidence/'round-current.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
            time.sleep(.01)
      finally:
        stop.set()
        if recording: recording.clear()
        port.close()

if __name__=='__main__': main()
