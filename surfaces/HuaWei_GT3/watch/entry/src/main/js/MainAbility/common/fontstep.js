import storage from "@system.storage";

/* 字体大小档位：-1 紧凑 / 0 默认 / +1~+3 放大；文字与文本相关尺寸乘同一系数。 */
var SCALE = { "-1": 0.87, "0": 1.0, "1": 1.15, "2": 1.3, "3": 1.45 };

function clampStep(v) {
  v = parseInt(v, 10);
  if (isNaN(v) || v < -1 || v > 3) {
    return 0;
  }
  return v;
}

function fs(base, step) {
  return Math.round(base * (SCALE["" + step] || 1.0));
}

export function stepLabel(step) {
  return step > 0 ? "+" + step : "" + step;
}

export function getStep(cb) {
  storage.get({
    key: "font_step",
    success: function (data) { cb(clampStep(data)); },
    fail: function () { cb(0); }
  });
}

export function setStep(step, cb) {
  storage.set({
    key: "font_step",
    value: "" + step,
    success: function () { if (cb) { cb(true); } },
    fail: function () { if (cb) { cb(false); } }
  });
}

export function cycleStep(current, cb) {
  var next = current >= 3 ? -1 : current + 1;
  setStep(next, function () { cb(next); });
}

/* 与 common/base.css 的类名一一对应的字号基准（0 档）。 */
var FONT_BASE = {
  back: 16, kicker: 16, count: 54, title: 22, meta: 16, warn: 16,
  cellTitle: 18, rowTitle: 18, rowMeta: 14, pct: 48
};

/* 由文字高度决定的容器尺寸基准；list 高度固定，由滚动承接行数变化。 */
var DIM_BASE = {
  kicker: 24, count: 64, back: 28, pct: 72,
  cell: 64, row: 86
};

export function fontMap(step) {
  var map = {};
  for (var key in FONT_BASE) {
    map[key] = fs(FONT_BASE[key], step);
  }
  return map;
}

export function dimMap(step) {
  var map = {};
  for (var key in DIM_BASE) {
    map[key] = fs(DIM_BASE[key], step);
  }
  map.nav = map.cell * 2 + fs(20, step);
  return map;
}

/* 给定 0 档头部总高与 list 高度，按档位缩放头部后推导剩余可用 list 高度，
   保证 0 档与既有布局完全一致：大字少显示几行、小字多显示几行。 */
export function fitListHeight(step, baseHeader, baseList) {
  var scaled = Math.round(baseHeader * (SCALE["" + step] || 1));
  var h = baseList - (scaled - baseHeader);
  return h < 80 ? 80 : h;
}

/* 页面接入：onShow 里调用，按持久化档位刷新 fonts/dims/fontStepLabel 供 hml 行内 style 绑定；
   extraFonts/extraDims 给用自有尺寸表的页面（bridge）按同一系数缩放；
   listFit = { header, list } 让 dims.list 自动适配头部缩放。 */
export function applyFontStep(page, extraFonts, extraDims, listFit) {
  getStep(function (step) {
    page.fontStep = step;
    page.fontStepLabel = stepLabel(step);
    var fonts = fontMap(step);
    if (extraFonts) {
      for (var key in extraFonts) {
        fonts[key] = fs(extraFonts[key], step);
      }
    }
    page.fonts = fonts;
    var dims = dimMap(step);
    if (extraDims) {
      for (var dkey in extraDims) {
        dims[dkey] = fs(extraDims[dkey], step);
      }
    }
    if (listFit) {
      dims.list = fitListHeight(step, listFit.header, listFit.list);
    }
    page.dims = dims;
  });
}
