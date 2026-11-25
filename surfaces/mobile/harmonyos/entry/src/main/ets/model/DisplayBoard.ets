import { SyncItem } from './SyncCache';

export class UsageRow {
  label: string = '';
  item: SyncItem = { kind: 'usage', id: '', value: {} };
}

export class UsageCard {
  id: string = '';
  name: string = '';
  account: string = '';
  rows: UsageRow[] = [];
}

export class SaverRow {
  id: string = '';
  name: string = '';
  account: string = '';
  window: string = '';
  item: SyncItem = { kind: 'usage', id: '', value: {} };
}

export class LockTask {
  id: string = '';
  source: string = '';
  name: string = '';
  detail: string = '';
  status: string = '';
  observedAt: string = '';
}

export class SourceTaskGroup {
  parent: SyncItem = { kind: 'source', id: '', value: {} };
  children: SyncItem[] = [];
}

const THIRD_PARTY = ['grok', 'claude', 'gemini', 'gpt', 'openai', 'sonnet', 'haiku', 'opus', 'kimi', 'qwen',
  'deepseek', 'llama', 'mistral', 'fable', 'devin'];
const PRIORITY = ['claude', 'codex', 'antigravity', 'cursor', 'grok', 'kimi', 'glm', 'zai', 'devin', 'grok-bot',
  'dsh', 'deepseek', 'opencode', 'codebuddy', 'qwen', 'qoder', 'workbuddy'];
const SUBSCRIPTION = ['antigravity', 'kimi', 'glm', 'zai', 'claude', 'codex', 'cursor', 'grok', 'devin'];

function text(item: SyncItem, key: string): string {
  const value = item.value;
  if (key === 'title') return value.title ?? '';
  if (key === 'status') return value.status ?? '';
  if (key === 'provider') return value.provider ?? '';
  if (key === 'account') return value.account ?? '';
  if (key === 'account_label') return value.account_label ?? '';
  if (key === 'window') return value.window ?? '';
  if (key === 'resets_at') return value.resets_at ?? '';
  if (key === 'metric') return value.metric ?? '';
  if (key === 'observed_at') return value.observed_at ?? '';
  if (key === 'source_observed_at') return value.source_observed_at ?? '';
  if (key === 'received_at') return value.received_at ?? '';
  if (key === 'availability') return value.availability ?? '';
  if (key === 'source_id') return value.source_id ?? '';
  if (key === 'source') return value.source ?? '';
  if (key === 'native_id') return value.native_id ?? '';
  if (key === 'parent_native_id') return value.parent_native_id ?? '';
  return '';
}

function num(item: SyncItem, key: string): number {
  if (key === 'value' && typeof item.value.value === 'number') return item.value.value;
  if (key === 'window_minutes' && typeof item.value.window_minutes === 'number') return item.value.window_minutes;
  return Number.NaN;
}

function lower(value: string): string {
  return value.toLowerCase();
}

export function displayName(provider: string): string {
  const id = lower(provider);
  if (id === 'antigravity') return 'Antigravity';
  if (id === 'grok') return 'Grok Build';
  if (id === 'glm' || id === 'zai' || id === 'zcode') return 'GLM';
  if (id === 'dsh' || id === 'deepseek') return 'DeepSeek';
  if (id === 'opencode') return 'OpenCode';
  if (id === 'codebuddy') return 'CodeBuddy';
  if (id === 'workbuddy') return 'WorkBuddy';
  if (id === 'qwen') return 'Qwen';
  if (id === 'qoder') return 'Qoder';
  return provider.length === 0 ? '订阅' : provider[0].toUpperCase() + provider.slice(1);
}

export function accountLabel(item: SyncItem): string {
  const labeled = text(item, 'account_label').trim();
  if (labeled.length > 0) return labeled;
  const raw = text(item, 'account').trim();
  if (raw.length === 0 || lower(raw) === 'default' || /^[0-9a-f]{64}$/.test(raw)) return '';
  const cut = raw.split('@')[0];
  const provider = text(item, 'provider');
  if (lower(cut) === lower(provider) || lower(cut) === lower(displayName(provider))) return '';
  return cut;
}

export function windowMinutes(item: SyncItem): number {
  const value = num(item, 'window_minutes');
  return Number.isFinite(value) ? value : -1;
}

export function windowRank(item: SyncItem): number {
  const window = text(item, 'window');
  if (window === 'token:24h' || window === 'primary') return 0;
  if (window === 'token:7d' || window === 'secondary') return 1;
  if (window === 'tertiary') return 2;
  if (window.startsWith('extra:')) return 10;
  return 5;
}

export function minutesLabel(item: SyncItem): string {
  const minutes = windowMinutes(item);
  if (minutes <= 0) return '窗口未知';
  if (minutes === 1440) return '今日';
  if (minutes % 1440 === 0) return `${minutes / 1440} 天`;
  if (minutes < 1440 && minutes % 60 === 0) return `${minutes / 60} 小时`;
  return `${minutes} 分钟`;
}

function humanizeExtra(window: string): string {
  const id = window.startsWith('extra:') ? window.substring(6) : window;
  if (lower(id) === 'mcp') return 'MCP';
  if (id === 'antigravity-3p-5h') return 'Claude/GPT · 5 小时';
  if (id === 'antigravity-3p-weekly') return 'Claude/GPT · 7 天';
  const trimmed = id.replace(/^(antigravity|cursor|codex|claude|kimi|devin|grok)-/, '');
  const words = trimmed.split('-').filter((part: string): boolean => part.length > 0);
  if (words.length === 0) return id.length === 0 ? '窗口未知' : id;
  return words.map((part: string): string => part[0].toUpperCase() + part.substring(1)).join(' ');
}

function isScopedExtra(item: SyncItem): boolean {
  const window = text(item, 'window');
  if (!window.startsWith('extra:')) return false;
  const hay = `${window} ${text(item, 'title')}`.toLowerCase();
  return ['fable', 'scoped', 'spark', 'reserve', 'bot'].some((mark: string): boolean => hay.includes(mark));
}

export function durationLabel(item: SyncItem): string {
  const duration = minutesLabel(item);
  return duration === '窗口未知' ? '额度' : duration;
}

export function windowName(item: SyncItem): string {
  const window = text(item, 'window');
  if (window.startsWith('money:balance:')) return '余额';
  if (window.startsWith('money:today:')) return '今日费用';
  if (window === 'token:24h') return '24 小时';
  if (window === 'token:7d') return '7 天';
  const title = text(item, 'title').trim();
  if (title.length > 0) return title;
  const duration = minutesLabel(item);
  const provider = lower(text(item, 'provider'));
  if (provider === 'antigravity') {
    if (window.startsWith('extra:')) {
      return duration === '窗口未知' ? humanizeExtra(window) : `Claude/GPT · ${duration}`;
    }
    if (window === 'primary' || window === 'secondary') {
      return duration === '窗口未知' ? 'Gemini' : `Gemini · ${duration}`;
    }
  }
  if (window.startsWith('extra:')) return humanizeExtra(window);
  return duration === '窗口未知' ? '额度' : duration;
}

export function resetCountdown(item: SyncItem, now: number = Date.now()): string {
  const stamp = text(item, 'resets_at').trim();
  if (stamp.length === 0) return '';
  const target = Date.parse(stamp);
  if (!Number.isFinite(target)) return '';
  const diffSec = Math.floor((target - now) / 1000);
  if (diffSec <= 0) return '已到期，等待重置';
  const totalHours = Math.floor(diffSec / 3600);
  const minutes = Math.floor((diffSec % 3600) / 60);
  if (totalHours >= 24) {
    const days = Math.floor(totalHours / 24);
    const hours = totalHours % 24;
    return hours > 0 ? `${days} 天 ${hours} 时后重置` : `${days} 天后重置`;
  }
  if (totalHours > 0) return `${totalHours} 时 ${minutes} 分后重置`;
  return `${Math.max(minutes, 1)} 分后重置`;
}

export function isSevenDayWindow(item: SyncItem): boolean {
  if (text(item, 'window') === 'token:7d' || windowMinutes(item) === 10080) return true;
  const name = windowName(item);
  return name === '7 天' || name.endsWith(' · 7 天');
}

export function isShortUsageWindow(item: SyncItem): boolean {
  const minutes = windowMinutes(item);
  return minutes > 0 && minutes < 10080;
}

export function usagePercent(item: SyncItem): number {
  if (text(item, 'metric') === 'token_count') return Number.NaN;
  return num(item, 'value');
}

export function usageValueText(item: SyncItem): string {
  if (text(item, 'window').startsWith('money:')) {
    const amount = num(item, 'value');
    return Number.isFinite(amount) && amount >= 0 ? `${text(item, 'window').endsWith(':usd') ? '$' : '¥'}${amount.toFixed(2)}` : '--';
  }
  if (text(item, 'metric') === 'token_count') {
    const n = Math.round(num(item, 'value'));
    if (!Number.isFinite(n) || n < 0) return '--';
    if (n >= 10000) return `${Math.round(n / 10000)} 万 token`;
    return `${n} token`;
  }
  const value = usagePercent(item);
  return Number.isFinite(value) && value >= 0 ? `${Math.round(value)}%` : '--';
}

export function usageCardValueText(item: SyncItem): string {
  if (text(item, 'window').startsWith('money:') || text(item, 'metric') === 'token_count') {
    return usageValueText(item);
  }
  const value = usagePercent(item);
  if (!Number.isFinite(value) || value < 0) return '未知';
  const rounded = Math.round(value * 10) / 10;
  const formatted = Number.isInteger(rounded) ? `${rounded}` : rounded.toFixed(1);
  return `已用 ${formatted}%`;
}

function cursorThirdParty(item: SyncItem): boolean {
  if (lower(text(item, 'provider')) !== 'cursor') return false;
  const hay = `${text(item, 'window')} ${text(item, 'title')}`.toLowerCase();
  if (text(item, 'window').startsWith('extra:')) return true;
  return THIRD_PARTY.some((mark: string): boolean => hay.includes(mark));
}

function featured(provider: string, windows: SyncItem[]): UsageRow[] {
  if (windows.length === 0) return [];
  if (lower(provider) === 'cursor') {
    const own = windows.filter((item: SyncItem): boolean => !cursorThirdParty(item));
    const pick = own.find((item: SyncItem): boolean => text(item, 'window') === 'primary') ?? own[0];
    if (pick === undefined) return [];
    const row = new UsageRow();
    row.label = '自有';
    row.item = pick;
    return [row];
  }
  return windows
    .filter((item: SyncItem): boolean => !isScopedExtra(item))
    .sort((a: SyncItem, b: SyncItem): number => {
      const rank = windowRank(a) - windowRank(b);
      if (rank !== 0) return rank;
      const av = Number.isFinite(num(a, 'value')) ? num(a, 'value') : -1;
      const bv = Number.isFinite(num(b, 'value')) ? num(b, 'value') : -1;
      return bv - av;
    })
    .slice(0, 2)
    .sort((a: SyncItem, b: SyncItem): number => {
      const left = windowMinutes(a) < 0 ? 1e9 : windowMinutes(a);
      const right = windowMinutes(b) < 0 ? 1e9 : windowMinutes(b);
      return left - right;
    })
    .map((item: SyncItem): UsageRow => {
      const row = new UsageRow();
      row.label = windowName(item);
      row.item = item;
      return row;
    });
}

function boardId(provider: string): string {
  const id = lower(provider);
  if (id === 'glm' || id === 'zai' || id === 'zcode') return 'zai';
  if (id === 'dsh' || id === 'deepseek') return 'deepseek';
  return id;
}

function cardRank(id: string): number {
  const base = lower(id.split(':')[0]);
  const index = PRIORITY.indexOf(base);
  return index >= 0 ? index : 100;
}

export function usageCards(items: SyncItem[]): UsageCard[] {
  const groups = new Map<string, SyncItem[]>();
  items.forEach((item: SyncItem): void => {
    const key = `${boardId(text(item, 'provider') || '订阅')}\0${text(item, 'account')}`;
    const list = groups.get(key) ?? [];
    list.push(item);
    groups.set(key, list);
  });
  const out: UsageCard[] = [];
  groups.forEach((windows: SyncItem[]): void => {
    const provider = boardId(text(windows[0], 'provider') || '订阅');
    const percents = windows.filter((item: SyncItem): boolean => text(item, 'metric') !== 'token_count');
    const tokens = windows.filter((item: SyncItem): boolean =>
      text(item, 'metric') === 'token_count' && !text(item, 'window').startsWith('money:') && SUBSCRIPTION.indexOf(provider) < 0);
    const account = accountLabel(windows[0]);
    if (provider === 'antigravity') {
      const gemini = percents
        .filter((item: SyncItem): boolean => !text(item, 'window').startsWith('extra:'))
        .sort((a: SyncItem, b: SyncItem): number => {
          const left = windowMinutes(a) < 0 ? 1e9 : windowMinutes(a);
          const right = windowMinutes(b) < 0 ? 1e9 : windowMinutes(b);
          return left - right;
        })
        .slice(0, 2);
      const thirdParty = percents
        .filter((item: SyncItem): boolean => text(item, 'window').startsWith('extra:'))
        .sort((a: SyncItem, b: SyncItem): number => {
          const left = windowMinutes(a) < 0 ? 1e9 : windowMinutes(a);
          const right = windowMinutes(b) < 0 ? 1e9 : windowMinutes(b);
          return left - right;
        })
        .slice(0, 2);
      if (gemini.length > 0) {
        const card = new UsageCard();
        card.id = 'antigravity';
        card.name = thirdParty.length === 0 ? displayName('antigravity') : 'Antigravity · Gemini';
        card.account = account;
        card.rows = gemini.map((item: SyncItem): UsageRow => {
          const row = new UsageRow();
          row.label = durationLabel(item);
          row.item = item;
          return row;
        });
        out.push(card);
      }
      if (thirdParty.length > 0) {
        const card = new UsageCard();
        card.id = 'antigravity:3p';
        card.name = 'Antigravity · Claude/GPT';
        card.account = account;
        card.rows = thirdParty.map((item: SyncItem): UsageRow => {
          const row = new UsageRow();
          row.label = durationLabel(item);
          row.item = item;
          return row;
        });
        out.push(card);
      }
    } else if (provider === 'cursor') {
      const rows = featured(provider, percents);
      if (rows.length > 0) {
        const card = new UsageCard();
        card.id = 'cursor';
        card.name = displayName('cursor');
        card.account = account;
        card.rows = rows;
        out.push(card);
      }
      const extras = percents.filter((item: SyncItem): boolean => cursorThirdParty(item));
      extras.forEach((item: SyncItem): void => {
        const name = windowName(item);
        const card = new UsageCard();
        card.id = lower(name) === 'grok bot' ? 'grok-bot' : `cursor:${text(item, 'window')}`;
        card.name = name;
        card.account = account;
        const row = new UsageRow();
        row.label = durationLabel(item);
        row.item = item;
        card.rows = [row];
        out.push(card);
      });
    } else {
      const rows = featured(provider, percents);
      if (rows.length > 0) {
        const card = new UsageCard();
        card.id = provider;
        card.name = displayName(provider);
        card.account = account;
        card.rows = rows;
        out.push(card);
      }
    }
    const money = windows.filter((item: SyncItem): boolean => text(item, 'window').startsWith('money:'));
    if (money.length > 0) {
      const card = new UsageCard();
      card.id = `${provider}:money`; card.name = displayName(provider); card.account = account;
      card.rows = money.sort((a: SyncItem, b: SyncItem): number => text(a, 'window').localeCompare(text(b, 'window'))).map((item: SyncItem): UsageRow => {
        const row = new UsageRow(); row.label = windowName(item); row.item = item; return row;
      });
      out.push(card);
    }
    if (tokens.length > 0) {
      const card = new UsageCard();
      card.id = `${provider}:tokens`;
      card.name = displayName(provider);
      card.account = percents.length > 0 ? '本机 token' : account;
      card.rows = tokens.sort((a: SyncItem, b: SyncItem): number => windowRank(a) - windowRank(b)).slice(0, 2).map((item: SyncItem): UsageRow => {
        const row = new UsageRow();
        row.label = windowName(item);
        row.item = item;
        return row;
      });
      out.push(card);
    }
  });
  return out.sort((a: UsageCard, b: UsageCard): number => {
    const rank = cardRank(a.id) - cardRank(b.id);
    return rank !== 0 ? rank : a.name.localeCompare(b.name);
  });
}

export class CardPack {
  id: string = '';
  cards: UsageCard[] = [];
}

export function packCards(cards: UsageCard[], columns: number = 2): CardPack[] {
  const step = columns <= 1 ? 1 : (columns >= 3 ? 3 : 2);
  const rows: CardPack[] = [];
  for (let index = 0; index < cards.length; index += step) {
    const pack = new CardPack();
    pack.id = `row-${index}`;
    pack.cards = cards.slice(index, index + step);
    rows.push(pack);
  }
  return rows;
}

export function saverRows(cards: UsageCard[], limit: number = 6): SaverRow[] {
  const rows: SaverRow[] = [];
  cards.forEach((card: UsageCard): void => {
    if (rows.length >= limit) return;
    const weekly = card.rows.find((row: UsageRow): boolean => isSevenDayWindow(row.item));
    const picked = weekly ?? card.rows.find((row: UsageRow): boolean => !isShortUsageWindow(row.item));
    if (picked === undefined) return;
    const row = new SaverRow();
    row.id = card.id;
    row.name = card.name;
    row.account = card.account;
    row.window = picked.label;
    row.item = picked.item;
    rows.push(row);
  });
  return rows;
}

export function saverTitle(row: SaverRow, hideAccount: boolean = false): string {
  if (hideAccount) return row.name.length > 0 ? row.name : '用量';
  return [row.name, row.account].filter((part: string): boolean => part.length > 0).join(' · ');
}

function lockTaskTitle(raw: string): string[] {
  const textValue = raw.trim().length > 0 ? raw.trim() : '来源任务';
  const parts = textValue.split(' · ');
  return [parts[0].length > 0 ? parts[0] : '来源任务', parts.length > 1 ? parts[1].trim() : ''];
}

function lockTaskRank(status: string): number {
  if (status === 'needs_attention') return 0;
  if (status === 'running') return 1;
  if (status === 'completed') return 2;
  return 3;
}

export function taskStatusLabel(status: string): string {
  if (status === 'completed') return '已完成';
  if (status === 'needs_attention') return '待确认';
  if (status === 'running') return '进行中';
  if (status === 'idle') return '空闲';
  return status;
}

function sourceIdOf(item: SyncItem): string {
  return text(item, 'source_id') || text(item, 'source');
}

function observedAtOf(item: SyncItem): string {
  return text(item, 'source_observed_at') || text(item, 'received_at');
}

export function sourceTaskGroups(items: SyncItem[]): SourceTaskGroup[] {
  const childIds: string[] = [];
  const children: Record<string, SyncItem[]> = {};
  items.forEach((item: SyncItem): void => {
    const parentNative = text(item, 'parent_native_id');
    if (parentNative.length === 0) return;
    let parent: SyncItem | undefined = undefined;
    items.forEach((candidate: SyncItem): void => {
      if (parent === undefined && sourceIdOf(candidate) === sourceIdOf(item) && text(candidate, 'native_id') === parentNative) {
        parent = candidate;
      }
    });
    if (parent === undefined) return;
    const key = `${sourceIdOf(parent)}:${text(parent, 'native_id')}`;
    if (children[key] === undefined) children[key] = [];
    children[key].push(item);
    childIds.push(item.id);
  });
  const groups: SourceTaskGroup[] = [];
  items.forEach((parent: SyncItem): void => {
    if (childIds.indexOf(parent.id) >= 0) return;
    const kids = (children[`${sourceIdOf(parent)}:${text(parent, 'native_id')}`] ?? []).sort((a: SyncItem, b: SyncItem): number => {
      return observedAtOf(b).localeCompare(observedAtOf(a));
    });
    const group = new SourceTaskGroup();
    group.parent = parent;
    group.children = kids;
    groups.push(group);
  });
  return groups.sort((a: SourceTaskGroup, b: SourceTaskGroup): number => {
    const rank = lockTaskRank(familyStatus(a)) - lockTaskRank(familyStatus(b));
    return rank !== 0 ? rank : familyObservedAt(b).localeCompare(familyObservedAt(a));
  });
}

export function familyObservedAt(group: SourceTaskGroup): string {
  let latest = observedAtOf(group.parent);
  group.children.forEach((child: SyncItem): void => {
    const at = observedAtOf(child);
    if (at > latest) latest = at;
  });
  return latest;
}

export function familyStatus(group: SourceTaskGroup): string {
  let status = text(group.parent, 'status');
  let rank = lockTaskRank(status);
  group.children.forEach((child: SyncItem): void => {
    const next = text(child, 'status');
    const nextRank = lockTaskRank(next);
    if (nextRank < rank) {
      status = next;
      rank = nextRank;
    }
  });
  return status;
}

export function lockTasks(items: SyncItem[], limit: number = 8): LockTask[] {
  const wanted = ['running', 'needs_attention', 'completed'];
  const tasks: LockTask[] = [];
  sourceTaskGroups(items).forEach((group: SourceTaskGroup): void => {
    const family = [group.parent].concat(group.children);
    let visible = false;
    family.forEach((item: SyncItem): void => {
      if (wanted.indexOf(text(item, 'status')) >= 0) visible = true;
    });
    if (!visible) return;
    const parts = lockTaskTitle(text(group.parent, 'title'));
    const task = new LockTask();
    task.id = group.parent.id;
    task.source = sourceIdOf(group.parent);
    task.name = parts[0];
    task.detail = parts[1];
    task.status = familyStatus(group);
    task.observedAt = familyObservedAt(group);
    tasks.push(task);
  });
  return tasks.sort((a: LockTask, b: LockTask): number => {
    const rank = lockTaskRank(a.status) - lockTaskRank(b.status);
    return rank !== 0 ? rank : b.observedAt.localeCompare(a.observedAt);
  }).slice(0, limit);
}

export function sourceRank(item: SyncItem): number {
  if (text(item, 'availability') !== 'healthy') return 3;
  return lockTaskRank(text(item, 'status'));
}

export function activityClosed(item: SyncItem): boolean {
  const status = text(item, 'status');
  return status === 'read' || status === 'dismissed' || (item.value.read_at !== null && item.value.read_at !== undefined);
}

export function waitingActivityCount(activities: SyncItem[], sources: SyncItem[]): number {
  const waitingActs = activities.filter((item: SyncItem): boolean => {
    if (activityClosed(item)) return false;
    const st = text(item, 'status');
    return st === 'waiting' || st === 'needs_attention' || st === 'action_required' || st === 'hitl';
  }).length;
  const waitingSrc = sourceTaskGroups(sources).filter((g: SourceTaskGroup): boolean => {
    const st = familyStatus(g);
    return st === 'needs_attention' || st === 'waiting';
  }).length;
  return Math.max(waitingActs, waitingSrc);
}

export function relativeTime(stamp: string, now: number = Date.now()): string {
  const at = Date.parse(stamp);
  if (!Number.isFinite(at)) return '';
  const minutes = Math.max(0, Math.floor((now - at) / 60000));
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes}分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}小时前`;
  return `${Math.floor(hours / 24)}天前`;
}

export class LockBattery {
  present: boolean = false;
  percent: number = 0;
  charging: boolean = false;
  known: boolean = false;
}

export function lockBatteryText(battery: LockBattery): string {
  if (battery.charging) return `${battery.percent}% 充电`;
  return `${battery.percent}%`;
}

export function lockBatteryTone(battery: LockBattery): string {
  if (battery.charging) return 'charging';
  if (battery.known && battery.present && !battery.charging && battery.percent <= 20) return 'low';
  return 'normal';
}

export function lockBatteryVisible(battery: LockBattery, hide: boolean): boolean {
  return !hide && battery.present && battery.known;
}

export function joinMeta(...parts: string[]): string {
  return parts.map((part: string): string => part.trim()).filter((part: string): boolean => part.length > 0).join(' · ');
}

function clampMetric(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), high);
}

/** Mirrors OctoCore LockCanvas. Inputs are vp, not px. */
export class LockMetrics {
  width: number = 1;
  height: number = 1;
  landscape: boolean = false;
  wide: boolean = false;
  portraitSplit: boolean = false;
  insetX: number = 24;
  insetEnd: number = 24;
  insetTop: number = 20;
  dockBottom: number = 12;
  dockHeight: number = 64;
  usageWidth: number = 300;
  timeWidth: number = 280;
  taskWidth: number = 420;
  clock: number = 96;
  usageLimit: number = 6;
  taskLimit: number = 6;
}

export function lockMetrics(width: number, height: number, avoidLeft: number = 0, avoidTop: number = 0, avoidRight: number = 0, avoidBottom: number = 0): LockMetrics {
  const w = Math.max(width, 1);
  const h = Math.max(height, 1);
  const out = new LockMetrics();
  out.width = w;
  out.height = h;
  out.landscape = w > h;
  const shortSide = Math.min(w, h);
  const aspect = Math.max(w, h) / shortSide;
  out.wide = out.landscape && aspect >= 1.52;
  out.portraitSplit = !out.landscape && w >= 680;
  const start = out.landscape ? clampMetric(shortSide * 0.042, 22, 44) : clampMetric(w * 0.038, 20, 32);
  out.insetX = Math.max(start, avoidLeft + 10);
  out.insetEnd = Math.max(out.wide ? start + 20 : start, avoidRight + 10);
  out.insetTop = out.landscape
    ? Math.max(clampMetric(h * 0.028, 18, 28), avoidTop + 8)
    : Math.max(clampMetric(w * 0.048, 36, 48), avoidTop + 16);
  out.dockBottom = out.landscape ? Math.max(12, avoidBottom + 10) : Math.max(8, Math.min(avoidBottom + 8, 12));
  out.dockHeight = out.landscape ? 64 : 52;
  if (out.portraitSplit) {
    out.timeWidth = clampMetric(w * 0.42, 220, 300);
    const content = w - out.insetX - out.insetEnd;
    out.usageWidth = clampMetric(content - out.timeWidth - 28, 176, 260);
    out.taskWidth = Math.max(200, content);
    out.clock = clampMetric(w * 0.078, 56, 70);
    out.taskLimit = 7;
  } else if (out.landscape) {
    out.usageWidth = clampMetric(w * (out.wide ? 0.26 : 0.28), 260, 380);
    out.timeWidth = out.usageWidth;
    const minGap = Math.max(20, w * (out.wide ? 0.12 : 0.055));
    out.taskWidth = clampMetric(w - out.insetX - out.insetEnd - out.usageWidth - minGap, 360, 720);
    out.clock = clampMetric(h * 0.122, 72, 116);
    out.taskLimit = h >= 780 ? 8 : 6;
  } else {
    out.usageWidth = clampMetric(w * 0.88, 240, 420);
    out.timeWidth = out.usageWidth;
    out.taskWidth = Math.max(200, w - out.insetX * 2);
    out.clock = clampMetric(w * 0.14, 56, 86);
    out.taskLimit = 6;
  }
  return out;
}

export function stacksPortraitUsage(metrics: LockMetrics, taskCount: number, usageCount: number): boolean {
  if (!metrics.portraitSplit) return !metrics.landscape;
  const timeH = metrics.clock + 58;
  const usageH = 22 + Math.max(usageCount, 1) * 30;
  const taskH = 56 + Math.max(taskCount, 0) * 46;
  const chrome = metrics.insetTop + metrics.dockHeight + metrics.dockBottom + 40;
  const leftover = metrics.height - timeH - usageH - taskH - chrome;
  return leftover >= Math.max(72, metrics.height * 0.10);
}

export function portraitUsageWidth(metrics: LockMetrics, stacked: boolean): number {
  const content = metrics.width - metrics.insetX - metrics.insetEnd;
  if (stacked) return clampMetric(content * 0.64, 248, 400);
  return clampMetric(content - metrics.timeWidth - 28, 176, 260);
}

export function folioUsageWidth(metrics: LockMetrics): number {
  if (metrics.landscape) return Math.round(clampMetric(metrics.width * 0.24, 210, 260));
  return Math.round(portraitUsageWidth(metrics, true));
}

export function folioArtGap(metrics: LockMetrics): number {
  if (!metrics.landscape) return 24;
  return Math.max(24, Math.round(metrics.width * 0.28));
}

export function folioTaskWidth(metrics: LockMetrics): number {
  const content = Math.max(220, metrics.width - metrics.insetX - metrics.insetEnd);
  if (!metrics.landscape) return Math.round(content);
  const avail = content - folioUsageWidth(metrics) - folioArtGap(metrics);
  return Math.round(clampMetric(avail, 220, 360));
}

export function weatherWord(code: number): string {
  if (code === 0 || code === 1) return '晴';
  if (code === 2) return '多云';
  if (code === 3) return '阴';
  if (code === 45 || code === 48) return '雾';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return '雨';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return '雪';
  if (code >= 95 && code <= 99) return '雷';
  return '风';
}

export function weatherText(code: number, temp: number): string {
  if (!Number.isFinite(temp)) return '';
  return `${weatherWord(code)} ${Math.round(temp)}度`;
}

export function idleLabel(sec: number): string {
  if (sec === 30) return '30秒';
  if (sec === 90) return '90秒';
  if (sec === 0) return '常亮';
  return '60秒';
}

export function cycleIdle(sec: number): number {
  const options = [30, 60, 90, 0];
  const index = options.indexOf(sec);
  return options[(index >= 0 ? index + 1 : 1) % options.length];
}

export function formatPairingCode(code: string): string {
  const digits = code.replace(/\D/g, '');
  return digits.length === 6 ? `${digits.slice(0, 3)}  ${digits.slice(3)}` : code;
}

export function clockSynced(now: Date = new Date()): boolean {
  return now.getFullYear() >= 2025;
}

export function nowClock(now: Date = new Date()): string {
  if (!clockSynced(now)) return '--:--';
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

export function nowDate(now: Date = new Date()): string {
  if (!clockSynced(now)) return '等待校时';
  return `${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function nowLockDate(now: Date = new Date()): string {
  if (!clockSynced(now)) return '等待校时';
  return `${now.getMonth() + 1}月${now.getDate()}日`;
}

export function nowWeekday(now: Date = new Date()): string {
  if (!clockSynced(now)) return '';
  return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][now.getDay()];
}

export function headerStatus(connected: boolean, lastSync: string): string {
  if (connected && lastSync.length > 0) return '已同步';
  if (connected) return '已连接';
  return '未连接';
}

export function isLanHttpHost(host: string): boolean {
  if (host === 'localhost' || host === '127.0.0.1') return true;
  const parts = host.split('.');
  if (parts.length !== 4) return false;
  const oct = parts.map((part: string): number => Number.parseInt(part, 10));
  if (oct.some((value: number): boolean => !Number.isInteger(value) || value < 0 || value > 255)) return false;
  return oct[0] === 10 || oct[0] === 127 || (oct[0] === 172 && oct[1] >= 16 && oct[1] <= 31) ||
    (oct[0] === 192 && oct[1] === 168) || (oct[0] === 169 && oct[1] === 254);
}
