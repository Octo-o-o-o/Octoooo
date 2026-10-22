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
import time
from urllib.error import HTTPError
from urllib.request import Request
import uuid
import zlib
from companion import Gateway, frame, wrapped, Image, ImageDraw, ImageFont, INK, PAPER, COPPER

from device_views import read_views, render_view
from ambient import load as load_ambient, render as render_ambient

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

def render_voice(font_path, project, phase, text, page=0, reminder_count=0):
    image=Image.new('RGB',(466,466),INK); draw=ImageDraw.Draw(image)
    small=ImageFont.truetype(str(font_path),19); body=ImageFont.truetype(str(font_path),28)
    for i,line in enumerate(wrapped(project or '本机 Agent',small,210)[:2]): draw.text((215,57+i*25),line,font=small,fill=COPPER,anchor='mm')
    titles={'ready':'按住下方按钮说话','recording':'正在录音 · 松开结束','uploading':'正在读取麦克风录音','transcribing':'正在转写','draft':'核对文字后确认发送','submitting':'等待 Agent 回复','reply':'Agent 回复','error':'暂时未完成','checking':'正在核对原请求','unknown':'原请求仍需核对'}
    draw.text((233,116),titles.get(phase,phase),font=small,fill=COPPER,anchor='mm')
    lines=wrapped(text,body,300); pages=max(1,(len(lines)+4)//5); page=min(page,pages-1)
    for i,line in enumerate(lines[page*5:page*5+5]): draw.text((233,151+i*30),line,font=body,fill=PAPER,anchor='mm')
    if pages>1: draw.text((233,291),f'{page+1}/{pages} · 轻点左右翻页',font=small,fill=COPPER,anchor='mm')
    flags=RECORD if phase in ('ready','recording','reply','error') else SEND if phase=='unknown' or (phase=='draft' and page==pages-1) else 0
    caption='核对原请求' if phase=='unknown' else '确认发送' if flags&SEND else '按住说话' if flags&RECORD else '请稍候'
    draw.rounded_rectangle((100,316,366,397),radius=35,fill=COPPER if flags else '#333833')
    draw.text((233,356),caption,font=body,fill=INK if flags else PAPER,anchor='mm')
    draw.text((233,410),f'待处理提醒 · {reminder_count}',font=small,fill=COPPER,anchor='mm')
    draw.text((233,438),'左右切功能 · 长按隐藏',font=small,fill=COPPER,anchor='mm')
    return image,flags,pages,page

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--identity',type=Path,required=True); parser.add_argument('--port',required=True)
    parser.add_argument('--font',type=Path,required=True); parser.add_argument('--ca')
    parser.add_argument('--agent-project',required=True); parser.add_argument('--node',default=shutil.which('node'))
    parser.add_argument('--evidence',type=Path)
    parser.add_argument('--view',choices=('voice','personal','attention','usage','ambient'),default='ambient')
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
    last_interaction=time.monotonic(); ambient_path=args.identity.with_suffix('.ambient.json')
    view=('voice','personal','attention','usage','ambient').index(args.view); views={}; views_work=None; next_views=0.; read_id=None; view_sequences={};read_work=None
    report={'deviceId':config['deviceId'],'projectId':args.agent_project,'events':[]}
    def log(kind, **values):
        report['events'].append({'at':time.time(),'type':kind,**values}); report['events']=report['events'][-100:]
        print(json.dumps({'state':kind,**{k:v for k,v in values.items() if k not in ('text','result')}}),flush=True)
    def invalidate():
        nonlocal generation,recording,phase,text,captured,page,checked,views,view
        generation+=1; checked=0.; captured=None; views={};view=0;view_sequences.clear(); page=0; draft_sequences.clear()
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
                    if view==0 and kind=='voice_start' and phase in ('ready','reply','error') and project and now-checked<8 and not journal.exists() and work is None:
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
                if kind in ('previous','next','voice_start','voice_send') and event.get('epoch')==epoch: last_interaction=now
                if kind in ('previous','next') and not hidden and ready and event.get('epoch')==epoch:
                    direction=1 if kind=='next' else -1
                    if view or phase in ('ready','reply','error'):
                        if direction<0 and page>0:page-=1
                        elif direction>0 and page+1<pages:page+=1
                        else:view=(view+direction)%5;page=0;view_sequences.clear();next_views=0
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
                        if [item['id'] for item in views.get('attention',[])]!=[item['id'] for item in value[1]['attention']]:view_sequences.clear()
                        views=value[1];log('native_views_refreshed',summaries=len(views['summary']),reminders=len(views['attention']),accounts=len(views['quota'].get('accounts',[])))
                except Exception:views={};view_sequences.clear();log('native_views_unavailable')
                views_work=None
            if not hidden and now>=next_views and views_work is None:
                def collect(generation):return generation,read_views(gateway)
                views_work=pool.submit(collect,generation);next_views=now+5
            if catalog_work and catalog_work.done():
                try: project=catalog_work.result();checked=now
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
            if view!=4 and phase in ('ready','reply','error') and work is None and not journal.exists() and now-last_interaction>=60:
                view=4;page=0;view_sequences.clear()
            if not hidden and ready and now-last_frame>=2:
                if view==4:
                    image=render_ambient(args.font,load_ambient(ambient_path));flags=0;pages=1;page=0;read_id=None
                elif view:
                    image,flags,pages,page,read_id=render_view(args.font,view,views,page)
                else:
                    image,flags,pages,page=render_voice(args.font,project['name'] if project else '本机 Agent',phase if project and now-checked<8 else 'error',text if project and now-checked<8 else '正在核对接收方许可',page,len(views.get('attention',[])) if now-views.get('checked',0)<12 else 0)
                    if not project or now-checked>=8:flags=0
                if view and flags&SEND:view_sequences[(sequence+1)&0xffffffff]=read_id
                if len(view_sequences)>8:view_sequences.clear()

                if journal.exists() and phase!='unknown': flags=0
                # USB link metadata is separate from action permission and uses
                # only a fresh successful authenticated device projection.
                flags |= 0x20
                if views and now-views.get('checked',0)<12: flags |= 0x40
                sequence=(sequence+1)&0xffffffff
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
