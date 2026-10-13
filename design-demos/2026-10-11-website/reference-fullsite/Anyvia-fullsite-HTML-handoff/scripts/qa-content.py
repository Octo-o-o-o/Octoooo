#!/usr/bin/env python3
"""Static content/accessibility/reference QA. Requires preinstalled lxml.
Does not replace browser rendering, accessibility-tree, or assistive-tech QA.
Use --allow-missing-assets while artwork/fonts are still being packaged.
"""
import argparse
import base64
import json
import re
from collections import Counter
from copy import deepcopy
from pathlib import Path
from urllib.parse import urlparse, unquote
from lxml import html

parser=argparse.ArgumentParser()
parser.add_argument('--allow-missing-assets',action='store_true')
args=parser.parse_args()
root=Path(__file__).resolve().parent.parent
source=html.fromstring((root/'source/original-v6.html').read_text())
target=html.fromstring((root/'editable.html').read_text())
checks=[]
def check(name, condition, detail=''):
    checks.append({'name':name,'passed':bool(condition),'detail':detail})
    print(('PASS ' if condition else 'FAIL ')+name+(f': {detail}' if detail else ''))
def norm(el):
    el=deepcopy(el)
    for decorative in el.xpath('.//*[@aria-hidden="true"]'):
        decorative.drop_tree()
    return re.sub(r'\s+','', ''.join(el.itertext()))
def cls(name): return f'contains(concat(" ",normalize-space(@class)," ")," {name} ")'
def first(doc, query):
    values=doc.xpath(query)
    assert values, query
    return values[0]
def same(name, query):
    a=source.xpath(query);b=target.xpath(query)
    check(name,len(a)==len(b) and [norm(x) for x in a]==[norm(x) for x in b],f'{len(b)} item(s)')

check('Chinese document language',target.get('lang')=='zh-CN')
check('one main landmark and one H1',len(target.xpath('//main'))==1 and len(target.xpath('//h1'))==1)
check('seven named content sections', [e.get('id') for e in target.xpath('//main/section')]==['home','agents','story','memory','reach','privacy','start'])
same('four event labels, times and statuses preserved','//*[@data-event]')
same('initial full record preserved',f'//*[{cls("paper-record")}]')
same('memory headings, dossier and management promise preserved',f'//*[{cls("memory-copy")}]')
same('memory end statement preserved',f'//*[{cls("memory-end")}]')
same('reach introduction preserved',f'//*[@id="reach"]//*[{cls("section-heading")}]')
same('remote reach conditions preserved',f'//*[{cls("reach-foot")}]')
same('all privacy content including target-design qualification preserved','//*[@id="privacy"]')
same('three complete start steps preserved',f'//*[{cls("start-steps")}]/li')
same('five full FAQ questions and answers preserved',f'//*[{cls("faq")}]//details')
check('exactly five FAQ entries',len(target.xpath(f'//*[{cls("faq")}]//details'))==5)
check('privacy disclosure and target-design caveat both present',len(target.xpath('//*[@id="privacy"]//details'))==1 and '目标设计' in norm(first(target,'//*[@id="privacy"]')))
agents=target.xpath(f'//*[{cls("agent-grid")}]/article')
names=['ChatGPT','MetaMuse','ClaudeCode','WorkBuddy']
check('four principal Agents have only icon and name',len(agents)==4 and [norm(x) for x in agents]==names and all(len(a.xpath('./img'))==1 and len(a.xpath('./h3'))==1 and len(a)==2 for a in agents))
purposes=['通用 · 提问、研究与写作','个人 · 生活安排与事务','开发 · 编码、修复与测试','办公 · 文档、表格与交付','四种日常用途，只是几个例子。']
check('old Agent purpose/descriptions removed',not any(re.sub(r'\s+','',p) in norm(target) for p in purposes))
same('ecosystem names retained',f'//*[{cls("ecosystem-names")}]')
same('account, history and records caveats retained',f'//*[{cls("agent-continuity")}]')
check('footer signature and proposal date present',all(x in norm(first(target,'//footer')) for x in ['任何来路，通向你。','2026.10.11']))
check('design explanation modal and trigger present',bool(target.xpath('//dialog[@id="review"]')) and bool(target.xpath('//*[@data-review]')) and bool(target.xpath('//*[@id="close-review"]')))
check('design modal retains simulation, provenance and verification scope',all(x in norm(first(target,'//dialog')) for x in ['虚构示例','不产生真实授权','标志','未部署','真实浏览器渲染']))

id_list=[x.get('id') for x in target.xpath('//*[@id]')]
counts=Counter(id_list)
check('all IDs unique',not [x for x,n in counts.items() if n>1],f'{len(id_list)} IDs')
broken=[]
for a in target.xpath('//*[@href]'):
    href=a.get('href')
    if href.startswith('#') and href!='#' and unquote(href[1:]) not in counts: broken.append(href)
check('fragment links resolve',not broken,str(broken) if broken else '')
broken=[]
for element in target.xpath('//*[@aria-labelledby or @aria-describedby or @aria-controls]'):
    for attr in ['aria-labelledby','aria-describedby','aria-controls']:
        for value in element.get(attr,'').split():
            if value not in counts: broken.append(f'{attr}={value}')
check('ARIA ID references resolve',not broken,str(broken) if broken else '')
check('all image elements declare alt text',not target.xpath('//img[not(@alt)]'),f'{len(target.xpath("//img"))} images')
check('external new-tab link has noopener and noreferrer',all({'noopener','noreferrer'} <= set(e.get('rel','').split()) for e in target.xpath('//a[@target="_blank"]')))
check('record updates are announced politely',bool(target.xpath('//*[@aria-live="polite" and @aria-atomic="true"]')))
check('modal has accessible label and close button label',bool(target.xpath('//dialog[@aria-labelledby="review-title"]')) and bool(target.xpath('//*[@id="close-review" and @aria-label]')))
css=(root/'styles.css').read_text()
check('keyboard focus-visible styles present',':focus-visible' in css)
check('reduced motion preference handled','prefers-reduced-motion:reduce' in css)
check('hidden controls are force-hidden','[hidden]{display:none!important}' in css)
check('mobile breakpoint reflows major content',all(s in css for s in ['@media(max-width:680px)','@media(max-width:370px)','.theatre-story{display:block','.privacy-layout{grid-template-columns:1fr','.faq{grid-template-columns:1fr']))
local=[]
for e in target.xpath('//*[@src or @href]'):
    for attr in ['src','href']:
        p=e.get(attr,'')
        if p and not p.startswith('#') and not urlparse(p).scheme: local.append(p)
local += re.findall(r'url\([\'"]?([^\)\'\"]+)',css)
local=[unquote(x.split('#')[0].split('?')[0]) for x in local if not urlparse(x).scheme]
missing=sorted(set(x for x in local if not (root/x).is_file()))
check('all local linked assets exist',not missing or args.allow_missing_assets,json.dumps(missing,ensure_ascii=False) if missing else f'{len(set(local))} references')
if missing and args.allow_missing_assets: print('WARNING asset omissions are temporarily allowed; rerun without the flag for packaging.')
standalone=root/'index.html'
if standalone.is_file():
    page=html.fromstring(standalone.read_text())
    def public_body(doc):
        node=deepcopy(first(doc,'//body'))
        for e in node.xpath('.//script | .//style'): e.drop_tree()
        return norm(node)
    check('standalone body content matches editable version',public_body(page)==public_body(target))
    scripts=page.xpath('//script')
    check('standalone embeds current tested app.js',len(scripts)==1 and not scripts[0].get('src') and (scripts[0].text or '').strip()==(root/'app.js').read_text().strip())
    data_urls=[]; dependencies=[]
    for e in page.xpath('//*[@src or @href]'):
        for attr in ['src','href']:
            value=e.get(attr,'')
            if value.startswith('data:'): data_urls.append(value)
            elif value and not value.startswith('#') and not (e.tag=='a' and urlparse(value).scheme in ['http','https']): dependencies.append(value)
    for style in page.xpath('//style'):
        for value in re.findall(r'url\([\'"]?([^\)\'\"]+)',style.text or ''):
            if value.startswith('data:'): data_urls.append(value)
            elif not value.startswith('#'): dependencies.append(value)
    check('standalone has no linked runtime asset dependencies',not dependencies,str(dependencies) if dependencies else f'{len(data_urls)} embedded assets')
    valid=True
    for value in data_urls:
        try:
            header,payload=value.split(',',1)
            raw=base64.b64decode(payload,validate=True) if ';base64' in header else unquote(payload).encode()
            if not raw: valid=False
        except Exception: valid=False
    check('all standalone embedded asset payloads decode',valid)
failed=[x for x in checks if not x['passed']]
print(f'\n{len(checks)-len(failed)}/{len(checks)} static checks passed. Browser rendering remains untested.')
raise SystemExit(bool(failed))
