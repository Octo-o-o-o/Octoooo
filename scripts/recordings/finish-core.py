from pathlib import Path
import os,subprocess,json
skill=Path(os.environ.get('REPO_DEMO_RECORDER_SKILL','repo-demo-recorder/scripts'));out=Path('docs/recordings')
def run(tool,*args): subprocess.run(['node',str(Path('scripts/recordings/tools')/tool) if tool=='generate-video-cover.mjs' else str(skill/tool),*map(str,args)],check=True)
args=['--out',out/'core-full-source.mp4','--report',out/'core-full-assembly.json','--combined-report',out/'core-full-report.json','--transition-duration-ms','2400']
for i,title in enumerate(['事项投递与处理','完整找回与隐私','设备管理与断线恢复'],1):args+=['--segment',out/f'core-{i}-narrated.mp4','--segment-title',title,'--segment-report',out/f'core-{i}-report.json']
run('assemble-segmented-video.mjs',*args)
a=json.loads((out/'core-full-assembly.json').read_text());r=json.loads((out/'core-full-report.json').read_text())
r['qualityGates']={'maxOverflow':0,'allowPageErrors':False,'allowedResponseErrors':[],'allowedConsoleErrors':json.loads((out/'core-3-report.json').read_text())['qualityGates']['allowedConsoleErrors'],'requireApiSuccess':True,'requireDbAssertions':False}
r['demoData']={'mode':'mock','production':False,'backend':'real Gateway and temporary SQLite; API readback assertions','secondBrowser':'independent Chromium context, checked offscreen'}
r['stateAssertions']=[dict(x,segment=i) for i in range(1,4) for x in json.loads((out/f'core-{i}-report.json').read_text())['stateAssertions']]
(out/'core-full-report.json').write_text(json.dumps(r,ensure_ascii=False,indent=2))
cues=[]
for segment in a['segments']:
 n=json.loads((out/f"core-{segment['index']+1}-narrated-narration-report.json").read_text())
 for c in n['cues']:
  for k in ['startMs','endMs','windowEndMs']:c[k]+=segment['startMs']
  cues.append(c)
probe=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_format','-of','json',str(out/'core-full-source.mp4')]))
duration=round(float(probe['format']['duration'])*1000)
n={'engine':'macos-say','voice':'Tingting (Chinese (China mainland))','cues':cues,'padMode':'none','timeline':{'sourceDurationMs':duration,'outputDurationMs':duration,'expectedDurationMs':duration,'totalPaddingMs':0,'paddedCues':0}}
(out/'core-full-narration-report.json').write_text(json.dumps(n,ensure_ascii=False,indent=2))
run('generate-video-cover.mjs','--video',out/'core-full-source.mp4','--report',out/'core-full-report.json','--out',out/'core-full-cover.png','--title','Octoooo','--subtitle','日用事项闭环','--line','投递 · 处理 · 找回 · 恢复','--badge','内部对齐 · 演示数据','--theme','proof','--timestamp','5','--candidates-dir',out/'core-full-cover-candidates')
run('embed-video-cover.mjs','--video',out/'core-full-source.mp4','--cover',out/'core-full-cover.png','--out',out/'core-full-demo.mp4','--intro-duration-ms','2000','--narration-report',out/'core-full-narration-report.json','--report',out/'core-full-cover-embed.json')
r['video']=str(out/'core-full-demo.mp4');r['mp4']=r['video']
for c in r['captions']:
 for k in ['startMs','endMs']:
  if k in c:c[k]+=2000
for x in r['steps']:
 if 'atMs' in x:x['atMs']+=2000
r['coverIntroMs']=2000
(out/'core-full-report.json').write_text(json.dumps(r,ensure_ascii=False,indent=2))
run('validate-recording-report.mjs',out/'core-full-report.json','--video',out/'core-full-demo.mp4','--source-video',out/'core-full-source.mp4','--narration-report',out/'core-full-narration-report.json','--require-audio','--require-cover-art','--expect-width','1440','--expect-height','960','--write-media-report',out/'core-full-media-report.json','--write-frame-review',out/'core-full-frame-review')
run('generate-review-page.mjs','--report',out/'core-full-report.json','--video',out/'core-full-demo.mp4','--media-report',out/'core-full-media-report.json','--narration-report',out/'core-full-narration-report.json','--cover',out/'core-full-cover.png','--cover-candidates',out/'core-full-cover-candidates','--frame-review',out/'core-full-frame-review','--out',out/'core-full-review.html')
