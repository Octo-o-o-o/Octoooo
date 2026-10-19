"""Volatile native display projections. Reading a reminder never approves a tool."""
from __future__ import annotations
import time
import uuid
from companion import Image, ImageDraw, ImageFont, INK, PAPER, COPPER, wrapped, STATES


def read_views(gateway):
    summary=gateway.pages()
    activities=gateway.request('/v1/activities').get('activities')
    quota=gateway.request('/v1/quota').get('quota')
    if not isinstance(activities,list) or len(activities)>256 or not isinstance(quota,dict):
        raise ValueError('Invalid device projection')
    reminders=[]
    for item in activities:
        if item.get('status')!='unread':continue
        identity=item.get('id')
        if str(uuid.UUID(identity))!=identity or not isinstance(item.get('title'),str) or not isinstance(item.get('body'),str):
            raise ValueError('Invalid reminder')
        reminders.append({'id':identity,'title':item['title'],'body':item['body']})
    return {'summary':summary,'attention':reminders,'quota':quota,'checked':time.monotonic()}


def content_pages(view, snapshot, font):
    result=[]
    if view==1:
        for item in snapshot.get('summary',[]):
            if item['expiresAt']<=time.time()*1000:raise ValueError('Shared permission expired')
            result.append((item['label'],f"{STATES[item['state']]} · 原版本 v{item['revision']}",None))
    elif view==2:
        for item in snapshot.get('attention',[]):
            result.append((item['title']+'\n'+item['body'],'阅读提醒不代表工具审批',item['id']))
    else:
        quota=snapshot.get('quota',{})
        for account in quota.get('accounts',[]):
            lines=[account.get('label') or account.get('account') or account.get('provider','用量')]
            for window in account.get('windows',[]):
                value=window.get('used_percent')
                title=window.get('title') or window.get('key') or '用量'
                lines.append(f"{title}：{value:g}%"+('（已过期）' if window.get('stale') else '') if isinstance(value,(int,float)) else '暂无可靠读数')
            result.append(('\n'.join(lines),'已授权用量 · 以采样时刻为准',None))
    pages=[]
    for text,caption,action in result:
        lines=wrapped(text,font,300)
        for start in range(0,len(lines),5):
            pages.append({'lines':lines[start:start+5],'caption':caption,'readId':action if start+5>=len(lines) else None})
    return pages


def render_view(font_path,view,snapshot,page=0):
    image=Image.new('RGB',(466,466),INK);draw=ImageDraw.Draw(image)
    small=ImageFont.truetype(str(font_path),19);body=ImageFont.truetype(str(font_path),27)
    fresh=snapshot and time.monotonic()-snapshot.get('checked',0)<12
    try:pages=content_pages(view,snapshot,body) if fresh else []
    except ValueError:pages=[];fresh=False
    page=max(0,min(page,len(pages)-1));entry=pages[page] if pages else None
    draw.text((233,72),{1:'个人事项摘要',2:'HITL · 待处理提醒',3:'用量'}[view],font=body,fill=COPPER,anchor='mm')
    lines=entry['lines'] if entry else wrapped('暂无共享摘要' if view==1 and fresh else '当前没有未读提醒' if view==2 and fresh else '等待用量采样' if fresh else '连接或许可不可用\n旧内容已清除',body,290)
    for i,line in enumerate(lines):draw.text((233,132+i*31),line,font=body,fill=PAPER,anchor='mm')
    caption=entry['caption'] if entry else '在本机授权后自动更新'
    draw.text((233,291),caption,font=small,fill=COPPER,anchor='mm')
    read_id=entry['readId'] if entry else None
    if read_id:
        draw.rounded_rectangle((100,316,366,397),radius=35,fill=COPPER)
        draw.text((233,356),'标记已读',font=body,fill=INK,anchor='mm')
    draw.text((233,414),f'{page+1}/{max(1,len(pages))} · 轻点左右翻页 / 切功能',font=small,fill=PAPER,anchor='mm')
    draw.text((233,441),'语音 / 摘要 / 提醒 / 用量',font=small,fill=COPPER,anchor='mm')
    return image,16 if read_id else 0,max(1,len(pages)),page,read_id
