import storage from "@system.storage";

/* 顶层页面注册表：声明顺序即默认导航顺序。
   新页面只需在 PAGE_DEFS 加一行，设置里的「页面」列表会自动出现（默认显示、排在末尾）。
   首页与设置页本身不在此列：首页是入口，设置是兜底，均不可隐藏。 */
var PAGE_DEFS = [
  { id: "inbox", title: "待处理", uri: "pages/inbox/index" },
  { id: "tasks", title: "任务", uri: "pages/tasks/index" },
  { id: "quota", title: "用量", uri: "pages/quota/index" },
  { id: "history", title: "历史", uri: "pages/history/index" }
];

var KEY = "page_cfg";

export function pageDefIndex(id) {
  for (var i = 0; i < PAGE_DEFS.length; i++) {
    if (PAGE_DEFS[i].id === id) {
      return i;
    }
  }
  return -1;
}

function normalize(raw) {
  var order = [];
  var seen = {};
  var stored = raw && raw.order ? raw.order : [];
  for (var i = 0; i < stored.length; i++) {
    var id = stored[i];
    if (pageDefIndex(id) >= 0 && !seen[id]) {
      order.push(id);
      seen[id] = true;
    }
  }
  for (var j = 0; j < PAGE_DEFS.length; j++) {
    if (!seen[PAGE_DEFS[j].id]) {
      order.push(PAGE_DEFS[j].id);
    }
  }
  var hidden = {};
  var hh = raw && raw.hidden ? raw.hidden : [];
  for (var k = 0; k < hh.length; k++) {
    if (pageDefIndex(hh[k]) >= 0) {
      hidden[hh[k]] = true;
    }
  }
  return { order: order, hidden: hidden };
}

export function loadPages(cb) {
  storage.get({
    key: KEY,
    success: function (data) {
      var raw = null;
      try {
        raw = JSON.parse(data);
      } catch (e) {
        raw = null;
      }
      cb(normalize(raw));
    },
    fail: function () {
      cb(normalize(null));
    }
  });
}

export function savePages(cfg, cb) {
  var hidden = [];
  for (var id in cfg.hidden) {
    if (cfg.hidden[id]) {
      hidden.push(id);
    }
  }
  storage.set({
    key: KEY,
    value: JSON.stringify({ order: cfg.order, hidden: hidden }),
    success: function () { if (cb) { cb(true); } },
    fail: function () { if (cb) { cb(false); } }
  });
}

/* 已存顺序 + 注册表新增页补尾，过滤隐藏后才是导航实际顺序。 */
export function pagesEffective(cfg) {
  var out = [];
  for (var i = 0; i < cfg.order.length; i++) {
    var d = PAGE_DEFS[pageDefIndex(cfg.order[i])];
    if (d) {
      out.push(d);
    }
  }
  return out;
}

export function pagesVisible(cfg) {
  var out = [];
  var all = pagesEffective(cfg);
  for (var i = 0; i < all.length; i++) {
    if (!cfg.hidden[all[i].id]) {
      out.push(all[i]);
    }
  }
  return out;
}

export function pageToggle(cfg, id) {
  if (cfg.hidden[id]) {
    delete cfg.hidden[id];
  } else {
    cfg.hidden[id] = true;
  }
  return cfg;
}

export function pageMove(cfg, id, dir) {
  var i = cfg.order.indexOf(id);
  var j = i + dir;
  if (i < 0 || j < 0 || j >= cfg.order.length) {
    return cfg;
  }
  var t = cfg.order[i];
  cfg.order[i] = cfg.order[j];
  cfg.order[j] = t;
  return cfg;
}
