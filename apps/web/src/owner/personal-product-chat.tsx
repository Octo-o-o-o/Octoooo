import {useEffect, useRef, useState} from 'react';
import type {OwnerClient} from './client.js';
import type {PersonalWriteBoundary, PersonalProductConnectionList, PersonalProductBridgeView, PersonalProductQuestionView} from '@anyvia/contracts/types';
import {t} from '../shared/i18n.js';

/** Parent remounts on node/space/authority changes; secrets live only until configuration submission. */
export function PersonalProductChat({client, spaceId, expected, connections, disabled}: {
  client: OwnerClient; spaceId: string; expected: PersonalWriteBoundary;
  connections: PersonalProductConnectionList['connections']; disabled: boolean;
}) {
  const [view, setView] = useState<PersonalProductBridgeView>({routes: [], requests: []});
  const [connectionId, setConnection] = useState(''), [target, setTarget] = useState('');
  const [url, setUrl] = useState(''), [key, setKey] = useState(''), [routeId, setRoute] = useState('');
  const [question, setQuestion] = useState(''), [requestId, setRequestId] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const alive = useRef(true), working = useRef(false), controllers = useRef(new Set<AbortController>());
  useEffect(() => {alive.current = true; return () => {alive.current = false; for (const c of controllers.current) c.abort();};}, []);
  const selected = connections.find(c => c.connection.id === connectionId);
  const grok = selected?.connection.profileId.startsWith('grok-');
  async function request<T>(body: object) {
    const abort = new AbortController(), timer = setTimeout(() => abort.abort(), 15000); controllers.current.add(abort);
    try {
      const result = await client.request<T>('/v3/owner/personal/product-connections', {method: 'POST', signal: abort.signal, body: JSON.stringify({...body, spaceId, expected})});
      if (!alive.current) throw Error(t('owner.productChat.stale'));
      return result;
    } finally {clearTimeout(timer); controllers.current.delete(abort);}
  }
  async function run(action: () => Promise<void>) {
    if (disabled || working.current) return;
    working.current = true; setBusy(true); setError('');
    try {await action();} catch {if (alive.current) setError(t('owner.productChat.failure'));}
    finally {working.current = false; if (alive.current) setBusy(false);}
  }
  async function refresh() {setView(await request<PersonalProductBridgeView>({action: 'bridge-list'}));}
  function update(value: PersonalProductQuestionView) {setView(old => ({...old, requests: [value, ...old.requests.filter(q => q.id !== value.id)].slice(0, 20)}));}
  return <section aria-label={t('owner.productChat.title')}>
    <h3>{t('owner.productChat.title')}</h3><p>{t('owner.productChat.account')}</p><p>{t('owner.productChat.scope')}</p>
    {error && <p role="alert">{error}</p>}
    <fieldset disabled={disabled || busy} style={{minWidth: 0}}>
      <legend>{t('owner.productChat.configure')}</legend>
      <label>{t('owner.productChat.connection')}<select aria-label={t('owner.productChat.connection')} style={{maxWidth:'100%'}} value={connectionId} onChange={e => {setConnection(e.target.value); setUrl(''); setKey('');}}>
        <option value="">{t('owner.productChat.choose')}</option>
        {connections.filter(c => c.localOAuth.available && !c.quarantined && c.connection.state === 'linked').map(c => <option key={c.connection.id} value={c.connection.id}>{c.connection.label}</option>)}
      </select></label>
      <label>{t('owner.productChat.target')}<input value={target} maxLength={100} onChange={e => setTarget(e.target.value)}/></label>
      {grok && <><label>{t('owner.productChat.url')}<input type="url" value={url} maxLength={2048} autoComplete="off" onChange={e => setUrl(e.target.value)}/></label>
        <label>{t('owner.productChat.key')}<input type="password" value={key} maxLength={4096} autoComplete="new-password" onChange={e => setKey(e.target.value)}/></label></>}
      <button disabled={!connectionId || !target.trim() || !!grok && (!url || !key)} onClick={() => void run(async () => {
        const body = {action: 'bridge-configure', id: crypto.randomUUID(), connectionId, target, ...(grok ? {url, key} : {})};
        setKey(''); setUrl(''); await request(body); await refresh();
      })}>{t('owner.productChat.save')}</button>
      <button onClick={() => void run(refresh)}>{t('owner.productChat.refresh')}</button>
    </fieldset>
    {view.routes.map(r => <article key={r.id}><p>{r.target} · {t(`owner.productChat.mode.${r.mode}`)} · {r.available ? t('owner.productChat.available') : t('owner.productChat.unavailable')}</p>
      {r.mode === 'dot' && <p>{t('owner.productChat.dotSetup', {p0: spaceId, p1: r.id})}</p>}
      {r.mode === 'grok' && <p>{t('owner.productChat.grokSetup')}</p>}
      {r.mode === 'manual' && <p>{t('owner.productChat.manualSetup')}</p>}
      <button disabled={disabled || busy || r.stopped} onClick={() => void run(async () => {await request({action: 'bridge-disable-route', id: r.id}); await refresh();})}>{t('owner.productChat.disableRoute')}</button>
    </article>)}
    <fieldset disabled={disabled || busy} style={{minWidth: 0}}><legend>{t('owner.productChat.ask')}</legend>
      <label>{t('owner.productChat.route')}<select aria-label={t('owner.productChat.route')} style={{maxWidth:'100%'}} value={routeId} onChange={e => setRoute(e.target.value)}><option value="">{t('owner.productChat.choose')}</option>
        {view.routes.filter(r => r.available && !r.stopped).map(r => <option key={r.id} value={r.id}>{r.target}</option>)}
      </select></label>
      <label>{t('owner.productChat.question')}<textarea value={question} maxLength={4000} onChange={e => setQuestion(e.target.value)}/></label>
      <p>{t('owner.productChat.expiry')}</p>
      <button disabled={!routeId || !question.trim()} onClick={() => void run(async () => {
        const id = crypto.randomUUID(); setRequestId(id);
        const text = question; setQuestion('');
        update(await request<PersonalProductQuestionView>({action: 'bridge-ask', id, routeId, question: text, expiresAt: Date.now() + 3600000}));
      })}>{t('owner.productChat.send')}</button>
      <label>{t('owner.productChat.requestId')}<input value={requestId} maxLength={100} onChange={e => setRequestId(e.target.value)}/></label>
      <button disabled={!requestId} onClick={() => void run(async () => update(await request<PersonalProductQuestionView>({action: 'bridge-read', id: requestId})))}>{t('owner.productChat.read')}</button>
    </fieldset>
    {view.requests.map(q => <article key={q.id}><p>{q.id} · {t(`owner.productChat.delivery.${q.delivery}`)} · {q.claimed ? t('owner.productChat.claimed') : t('owner.productChat.unclaimed')}{q.stopped ? ' · ' + t('owner.productChat.stopped') : ''}</p>
      <p>{t('owner.productChat.deadline', {p0: new Date(q.expiresAt).toLocaleString()})}</p>
      {q.delivery === 'manual' && <p>{t('owner.productChat.manualRequest', {p0: spaceId, p1: q.id})}</p>}
      {q.result && <><p>{t('owner.productChat.answerEvidence')} · {q.result.outcome}</p><pre style={{whiteSpace: 'pre-wrap', overflowWrap: 'anywhere'}}>{q.result.text}</pre></>}
      <button disabled={disabled || busy} onClick={() => void run(async () => update(await request<PersonalProductQuestionView>({action: 'bridge-read', id: q.id})))}>{t('owner.productChat.read')}</button>
      <button disabled={disabled || busy || q.stopped || !!q.result} onClick={() => void run(async () => update(await request<PersonalProductQuestionView>({action: 'bridge-stop', id: q.id})))}>{t('owner.productChat.stop')}</button>
    </article>)}
  </section>;
}
