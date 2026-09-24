import { requestPage } from '../../common/bridge.js';
import { applyFontStep, fontMap, dimMap } from '../../common/fontstep.js';

var EXTRA_FONTS = { title: 24, meta: 17, row: 23, detail: 20, input: 18 };
var EXTRA_DIMS = { title: 38, meta: 42, rows: 140, row: 44, detail: 140, nav: 52, input: 46 };

export default {
  data: {
    fontStep: 0, fontStepLabel: '0', fonts: fontMap(0), dims: dimMap(0),
    status: '只读桥接 · 未连接', pageLabel: '', rows: [], page: 0, pages: 1, detail: '', expiry: 0 },
  onShow() {
    applyFontStep(this, EXTRA_FONTS, EXTRA_DIMS, { header: 174, list: 140 });
    this.load(0);
  },
  onHide() { if (this.expiry) clearTimeout(this.expiry); this.rows = []; this.detail = ''; },
  load(index) {
    var self = this;
    requestPage(index, function (value) {
      self.page = value.page; self.pages = value.pages;
      self.pageLabel = String(value.page + 1) + '/' + String(value.pages) + ' · 共 ' + String(value.total) + ' 项';
      self.rows = value.rows; self.detail = '';
      self.status = value.connected ? '桥接只读 · 收包不等于已读' : '宿主已断开，内容已清除';
      if (self.expiry) clearTimeout(self.expiry);
      self.expiry = setTimeout(function () { self.rows = []; self.detail = ''; self.status = '连接已过期，请刷新'; }, Math.max(0, value.expires_at - Date.now()));
    }, function (reason) { self.rows = []; self.detail = ''; self.status = reason; });
  },
  next() { if (this.page + 1 < this.pages) this.load(this.page + 1); },
  previous() { if (this.page > 0) this.load(this.page - 1); },
  refresh() { this.load(0); },
  open(index) {
    var row = this.rows[index]; if (!row) return;
    var usage = typeof row.usage_label === 'string' ? row.usage_label : row.value === null ? '' : '已用 ' + String(row.value) + '%';
    this.detail = row.title + (usage ? ' · ' + usage : '') + '\n采集时间：' + (row.observed_at || '未知') + '\n请在手机查看和处理';
  }
};
