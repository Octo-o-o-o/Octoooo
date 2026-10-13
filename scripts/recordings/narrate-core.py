from pathlib import Path
import os,subprocess
skill=Path(os.environ.get('REPO_DEMO_RECORDER_SKILL','repo-demo-recorder/scripts'))
out=Path('docs/recordings')
for i in range(1,4):
 name=f'core-{i}'
 subprocess.run(['node','scripts/recordings/tools/add-tts-narration.mjs','--video',str(out/f'{name}.mp4'),'--report',str(out/f'{name}-report.json'),'--out',str(out/f'{name}-narrated.mp4'),'--scenario',str(out/'core-walkthrough.scenario.json')],check=True)
 subprocess.run(['node',str(skill/'validate-recording-report.mjs'),str(out/f'{name}-report.json'),'--video',str(out/f'{name}-narrated.mp4'),'--source-video',str(out/f'{name}.mp4'),'--narration-report',str(out/f'{name}-narrated-narration-report.json'),'--require-audio','--expect-width','1440','--expect-height','960','--write-media-report',str(out/f'{name}-media-report.json')],check=True)
