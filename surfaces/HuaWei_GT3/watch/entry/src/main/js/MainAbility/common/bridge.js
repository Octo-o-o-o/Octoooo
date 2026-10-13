var transport = null;
var current = null;
var pending = null;
var generation = 0;
var sequence = 0;
var timer = null;

export function attachBridge(next) {
  clearBridge();
  transport = next;
  var epoch = generation;
  transport.start(function (text) { if (epoch === generation) receive(text); });
}
export function clearBridge() {
  generation++;
  if (timer !== null) clearTimeout(timer);
  timer = null;
  if (transport) transport.stop();
  transport = null;
  current = null;
  var waiting = pending;
  pending = null;
  if (waiting) waiting.fail('桥接已停止');
}
export function requestPage(page, success, fail) {
  if (!transport) { fail('Wear Engine 未配置；需要官方 Lite SDK 与匹配签名'); return; }
  if (pending) { fail('正在读取，请稍后'); return; }
  if (page !== 0 && (!current || current.expires_at <= Date.now())) { current = null; fail('页面已过期，请刷新第一页'); return; }
  var id = String(generation) + '-' + String(++sequence);
  pending = { id: id, page: page, success: success, fail: fail };
  timer = setTimeout(function () {
    var waiting = pending; pending = null; current = null; timer = null;
    if (waiting) waiting.fail('桥接超时，未确认新鲜内容');
  }, 10000);
  transport.send(JSON.stringify({ type: 'view.request', request_id: id, page: page, snapshot: current ? current.snapshot : '' }));
}
export function receive(text) {
  if (!pending || typeof text !== 'string' || text.length > 2048) return false;
  var value;
  try { value = JSON.parse(text); } catch (_) { return false; }
  if (value.schema !== 'octoooo.gt3.v1' || value.type !== 'view.page' || value.request_id !== pending.id ||
      value.page !== pending.page || typeof value.snapshot !== 'string' || !value.snapshot ||
      !Array.isArray(value.rows) || value.rows.length > 3 ||
      typeof value.total !== 'number' || value.total < 0 || value.total % 1 !== 0 ||
      value.pages !== Math.max(1, Math.ceil(value.total / 3)) || value.page >= value.pages ||
      value.rows.length !== Math.min(3, Math.max(0, value.total - value.page * 3)) ||
      !(value.expires_at > Date.now()) || value.expires_at > Date.now() + 60000 ||
      (value.page > 0 && (!current || value.snapshot !== current.snapshot))) return false;
  if (timer !== null) clearTimeout(timer);
  timer = null;
  current = value;
  var waiting = pending; pending = null;
  transport.send(JSON.stringify({ type: 'receipt', request_id: value.request_id, snapshot: value.snapshot, page: value.page }));
  waiting.success(value);
  return true;
}
