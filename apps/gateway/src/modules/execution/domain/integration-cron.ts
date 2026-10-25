import { HostError } from '@anyvia/contracts/host';
export interface Cron5 { minute: Set<number>; hour: Set<number>; day: Set<number>; month: Set<number>; weekday: Set<number>; dayWildcard: boolean; weekdayWildcard: boolean }
const formatters = new Map<string, Intl.DateTimeFormat>();
function field(input: string, low: number, high: number, weekday = false): Set<number> {
  const values = new Set<number>();
  for (const piece of input.split(',')) {
    if (!/^(?:\*|\d+(?:-\d+)?)(?:\/\d+)?$/.test(piece)) throw new HostError('INVALID_REQUEST');
    const [range, interval] = piece.split('/'), step = interval ? Number(interval) : 1;
    if (!Number.isInteger(step) || step < 1 || step > high - low + 1) throw new HostError('INVALID_REQUEST');
    const endpoints = range === '*' ? [low, high] : range!.includes('-') ? range!.split('-').map(Number) : [Number(range), interval ? high : Number(range)];
    const [from, to] = endpoints as [number, number];
    if (from < low || to > high || from > to) throw new HostError('INVALID_REQUEST');
    for (let n = from; n <= to; n += step) values.add(weekday && n === 7 ? 0 : n);
  }
  return values;
}
export function parseCron5(input: string): Cron5 {
  const parts = input.trim().split(/\s+/); if (parts.length !== 5) throw new HostError('INVALID_REQUEST');
  return { minute: field(parts[0]!, 0, 59), hour: field(parts[1]!, 0, 23), day: field(parts[2]!, 1, 31), month: field(parts[3]!, 1, 12), weekday: field(parts[4]!, 0, 7, true), dayWildcard: parts[2] === '*', weekdayWildcard: parts[4] === '*' };
}
export function validateTimezone(timezone: string): void {
  if (typeof timezone !== 'string' || timezone.length > 128 || /^[+-]/.test(timezone)) throw new HostError('INVALID_REQUEST');
  try { new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(0); } catch { throw new HostError('INVALID_REQUEST'); }
}
export function localCronParts(instant: number, timezone: string) {
  let formatter = formatters.get(timezone);
  if (!formatter) { validateTimezone(timezone); if (formatters.size >= 128) formatters.delete(formatters.keys().next().value!); formatter = new Intl.DateTimeFormat('en-US', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); formatters.set(timezone, formatter); }
  const parts = Object.fromEntries(formatter.formatToParts(instant).filter(p => p.type !== 'literal').map(p => [p.type, Number(p.value)]));
  const year = parts.year!, month = parts.month!, day = parts.day!, hour = parts.hour!, minute = parts.minute!;
  const naive = Date.UTC(year, month - 1, day, hour, minute);
  return { year, month, day, hour, minute, weekday: new Date(naive).getUTCDay(), naive, slot: `${year}-${month}-${day}T${hour}:${minute}` };
}
export function cronMatches(cron: Cron5, parts: ReturnType<typeof localCronParts>): boolean {
  const day = cron.day.has(parts.day), week = cron.weekday.has(parts.weekday);
  const calendarDay = cron.dayWildcard ? week : cron.weekdayWildcard ? day : day || week;
  return cron.minute.has(parts.minute) && cron.hour.has(parts.hour) && cron.month.has(parts.month) && calendarDay;
}
export interface CronCandidate { scheduledAt: number; dueAt: number; localSlot: string; gap: boolean }
/** UTC scanning makes folds explicit. A missing wall slot is observed at the
 * transition; its distinct localSlot participates in the occurrence identity. */
export function cronCandidates(expression: string, timezone: string, after: number, through: number): CronCandidate[] {
  const cron = parseCron5(expression); validateTimezone(timezone);
  if (!Number.isSafeInteger(after) || !Number.isSafeInteger(through) || through < after || through - after > 32 * 86400000) throw new HostError('CAPACITY_EXHAUSTED');
  const output: CronCandidate[] = [];
  let previous = localCronParts(Math.floor(after / 60000) * 60000, timezone);
  for (let instant = (Math.floor(after / 60000) + 1) * 60000; instant <= through; instant += 60000) {
    const current = localCronParts(instant, timezone), jump = (current.naive - previous.naive) / 60000;
    if (jump > 1 && jump <= 181) {
      for (let offset = 1; offset < jump; offset++) {
        const nominal = new Date(previous.naive + offset * 60000);
        const missing = { year: nominal.getUTCFullYear(), month: nominal.getUTCMonth() + 1, day: nominal.getUTCDate(), hour: nominal.getUTCHours(), minute: nominal.getUTCMinutes(), weekday: nominal.getUTCDay(), naive: nominal.getTime(), slot: `${nominal.getUTCFullYear()}-${nominal.getUTCMonth() + 1}-${nominal.getUTCDate()}T${nominal.getUTCHours()}:${nominal.getUTCMinutes()}` };
        if (cronMatches(cron, missing)) output.push({ scheduledAt: instant, dueAt: instant, localSlot: missing.slot, gap: true });
      }
    }
    if (cronMatches(cron, current)) {
      // Always choose the first UTC mapping of a repeated wall slot, including
      // after a restart/authority transfer that has no in-memory wall-slot cache.
      const prior=localCronParts(instant-36*3600000,timezone),previousOffset=prior.naive-(instant-36*3600000),offset=current.naive-instant;
      const earlier=previousOffset>offset?instant-(previousOffset-offset):instant;
      if(earlier===instant||localCronParts(earlier,timezone).slot!==current.slot)output.push({ scheduledAt: instant, dueAt: instant, localSlot: current.slot, gap: false });
    }
    previous = current;
    if (output.length > 100000) throw new HostError('CAPACITY_EXHAUSTED');
  }
  return output;
}
