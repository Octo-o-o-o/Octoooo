import { readFileSync } from "../src/test-support/fs-fixtures.js";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const firmwareMain = join(process.cwd(), "firmware/tab5/main");

const ACTIONS = [
  { name: "read", enumName: "OCTO_UI_ACTION_READ", button: "s_read_button" },
  { name: "dismiss", enumName: "OCTO_UI_ACTION_DISMISS", button: "s_dismiss_button" },
] as const;

function extractCFunction(source: string, name: string): string {
  const marker = new RegExp(
    String.raw`(?:^|\n)(?:static\s+)?(?:void|esp_err_t|bool|int)\s+${name}\s*\(`,
  );
  const match = marker.exec(source);
  if (match === null) {
    throw new Error(`未找到函数 ${name}`);
  }
  const brace = source.indexOf("{", match.index);
  if (brace < 0) {
    throw new Error(`函数 ${name} 无函数体`);
  }
  let depth = 0;
  for (let index = brace; index < source.length; index += 1) {
    const ch = source[index];
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return source.slice(brace, index + 1);
      }
    }
  }
  throw new Error(`函数 ${name} 大括号不配对`);
}

function matchingDelimiter(
  source: string,
  openIndex: number,
  open: string,
  close: string,
): number | null {
  let depth = 0;
  for (let index = openIndex; index < source.length; index += 1) {
    const ch = source[index];
    if (ch === open) depth += 1;
    else if (ch === close) {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return null;
}

function skipWs(source: string, index: number): number {
  let cursor = index;
  while (cursor < source.length && /\s/.test(source[cursor] ?? "")) cursor += 1;
  return cursor;
}

function extractIfStatements(source: string): Array<{ condition: string; body: string }> {
  const results: Array<{ condition: string; body: string }> = [];
  const ifRe = /\bif\s*\(/g;
  let match: RegExpExecArray | null;
  while ((match = ifRe.exec(source)) !== null) {
    const open = match.index + match[0].length - 1;
    const close = matchingDelimiter(source, open, "(", ")");
    if (close === null) continue;
    const condition = source.slice(open, close + 1);
    const bodyStart = skipWs(source, close + 1);
    if (source[bodyStart] === "{") {
      const bodyEnd = matchingDelimiter(source, bodyStart, "{", "}");
      if (bodyEnd === null) continue;
      results.push({ condition, body: source.slice(bodyStart, bodyEnd + 1) });
    } else {
      const semi = source.indexOf(";", bodyStart);
      if (semi >= 0) {
        results.push({ condition, body: source.slice(bodyStart, semi + 1) });
      }
    }
  }
  return results;
}

function innermostMatching(
  statements: Array<{ condition: string; body: string }>,
  predicate: (body: string) => boolean,
): Array<{ condition: string; body: string }> {
  const matching = statements.filter((statement) => predicate(statement.body));
  return matching.filter(
    (statement) =>
      !matching.some(
        (other) =>
          other !== statement &&
          statement.body.includes(other.body) &&
          other.body.length < statement.body.length,
      ),
  );
}

function conditionHoldsForAction(condition: string, actionConst: string): boolean {
  const equal = new RegExp(`==\\s*${actionConst}`);
  const notEqual = new RegExp(`!=\\s*${actionConst}`);
  if (equal.test(condition)) return !notEqual.test(condition);
  const mentionsRead = /==\s*OCTO_UI_ACTION_READ/.test(condition);
  const mentionsDismiss = /==\s*OCTO_UI_ACTION_DISMISS/.test(condition);
  return !mentionsRead && !mentionsDismiss;
}

function restoreCallReachesAction(fn: string, actionConst: string): boolean {
  if (!/octo_ui_restore_action\s*\(\s*action/.test(fn)) return false;
  const guards = innermostMatching(extractIfStatements(fn), (body) =>
    /octo_ui_restore_action\s*\(\s*action/.test(body),
  );
  if (guards.length === 0) return true;
  return guards.some((statement) => conditionHoldsForAction(statement.condition, actionConst));
}

function failCallReachesAction(fn: string, actionConst: string): boolean {
  if (!/fail_action\s*\(\s*action/.test(fn)) return false;
  const guards = innermostMatching(extractIfStatements(fn), (body) =>
    /fail_action\s*\(\s*action/.test(body),
  );
  if (guards.length === 0) return true;
  return guards.some((statement) => conditionHoldsForAction(statement.condition, actionConst));
}

function switchCaseBody(fn: string, actionConst: string): string {
  const marker = new RegExp(String.raw`case\s+${actionConst}\s*:`);
  const match = marker.exec(fn);
  if (match === null) {
    throw new Error(`缺少 case ${actionConst}`);
  }
  const start = match.index + match[0].length;
  const rest = fn.slice(start);
  const next = rest.search(/\bcase\s+[A-Z0-9_]+\s*:|\bdefault\s*:/);
  return next < 0 ? rest : rest.slice(0, next);
}

function afterSwitch(fn: string): string {
  const match = /\bswitch\s*\(/.exec(fn);
  if (match === null) {
    throw new Error("缺少 switch");
  }
  const condClose = matchingDelimiter(fn, match.index + match[0].length - 1, "(", ")");
  if (condClose === null) {
    throw new Error("switch 条件括号不配对");
  }
  const braceStart = skipWs(fn, condClose + 1);
  if (fn[braceStart] !== "{") {
    throw new Error("switch 无函数体");
  }
  const braceEnd = matchingDelimiter(fn, braceStart, "{", "}");
  if (braceEnd === null) {
    throw new Error("switch 大括号不配对");
  }
  return fn.slice(braceEnd + 1);
}

function requireIf(
  fn: string,
  conditionNeedle: RegExp,
): { condition: string; body: string } {
  const hit = extractIfStatements(fn).find((statement) => conditionNeedle.test(statement.condition));
  if (hit === undefined) {
    throw new Error(`缺少 if ${conditionNeedle.source}`);
  }
  return hit;
}

function enclosingIfs(
  all: Array<{ condition: string; body: string }>,
  inner: { condition: string; body: string },
): Array<{ condition: string; body: string }> {
  return all.filter(
    (statement) =>
      statement.body.includes(inner.body) && statement.body.length > inner.body.length,
  );
}

describe("Tab5 read/dismiss 失败后可重试", () => {
  const uiH = readFileSync(join(firmwareMain, "octo_ui.h"), "utf8");
  const uiC = readFileSync(join(firmwareMain, "octo_ui.c"), "utf8");
  const netC = readFileSync(join(firmwareMain, "octo_network.c"), "utf8");
  const restore = extractCFunction(uiC, "octo_ui_restore_action");
  const buttonEvent = extractCFunction(uiC, "button_event");
  const failAction = extractCFunction(netC, "fail_action");
  const actionTask = extractCFunction(netC, "action_task");
  const submit = extractCFunction(netC, "octo_network_submit_action");
  const unauthIf = requireIf(actionTask, /!s_authenticated/);
  const sendJsonIf = requireIf(actionTask, /send_json\s*\(\s*message\s*\)\s*!=\s*ESP_OK/);
  const submitIfs = extractIfStatements(submit);
  const queueIfs = submitIfs.filter(
    (statement) =>
      /xQueueSend/.test(statement.condition) && /fail_action\s*\(\s*action/.test(statement.body),
  );
  const queueNonBackIfs = queueIfs.filter(
    (statement) =>
      !enclosingIfs(submitIfs, statement).some((parent) =>
        /OCTO_UI_ACTION_BACK/.test(parent.condition),
      ),
  );

  it("UI API 在 display lock 内分别恢复 read 与 dismiss 按钮并显示失败状态", () => {
    expect(uiH).toMatch(
      /void\s+octo_ui_restore_action\s*\(\s*octo_ui_action_t\s+action\s*,\s*const\s+char\s*\*\s*\w+\s*\)\s*;/,
    );
    expect(restore).toMatch(/bsp_display_lock/);
    expect(restore).toMatch(/bsp_display_unlock/);
    expect(restore).not.toMatch(/s_reply_button/);
    for (const action of ACTIONS) {
      const guards = innermostMatching(extractIfStatements(restore), (body) =>
        new RegExp(
          String.raw`lv_obj_clear_state\s*\(\s*${action.button}\s*,\s*LV_STATE_DISABLED\s*\)`,
        ).test(body),
      );
      expect(guards.length, `${action.name} 必须在独立分支恢复 ${action.button}`).toBeGreaterThan(
        0,
      );
      expect(
        guards.some((statement) => conditionHoldsForAction(statement.condition, action.enumName)),
        `${action.name} 的恢复分支必须由其自身动作常量守卫`,
      ).toBe(true);
      expect(buttonEvent).toMatch(
        new RegExp(
          String.raw`lv_obj_add_state\s*\(\s*${action.button}\s*,\s*LV_STATE_DISABLED\s*\)`,
        ),
      );
    }
  });

  it("network task 不直接操作 LVGL，失败只走 UI restore API", () => {
    expect(netC).not.toMatch(/\blv_/);
    expect(failAction).toMatch(/octo_ui_restore_action\s*\(\s*action/);
    for (const action of ACTIONS) {
      expect(
        restoreCallReachesAction(failAction, action.enumName),
        `fail_action 删除 ${action.name} 后不得再恢复该按钮`,
      ).toBe(true);
    }
  });

  it.each(ACTIONS)(
    "$name 在未认证、send_json 失败、队列入队失败三条路径都能恢复",
    (action) => {
      const beforeAuth = actionTask.slice(0, actionTask.search(/!s_authenticated/));
      expect(beforeAuth).not.toMatch(new RegExp(action.enumName));
      expect(unauthIf.body).toMatch(/fail_action\s*\(\s*action\.action/);
      expect(
        failCallReachesAction(`${unauthIf.condition}${unauthIf.body}`, action.enumName),
        `未认证路径必须恢复 ${action.name}`,
      ).toBe(true);

      const caseBody = switchCaseBody(actionTask, action.enumName);
      expect(caseBody).toMatch(/message_type\s*=/);
      expect(caseBody).not.toMatch(/\bcontinue\s*;/);
      const sharedSendFail = afterSwitch(actionTask);
      const sendFailInCase = /send_json[\s\S]*fail_action\s*\(\s*action\.action/.test(caseBody);
      const sendFailShared = /send_json\s*\(\s*message\s*\)\s*!=\s*ESP_OK[\s\S]*fail_action\s*\(\s*action\.action/.test(
        sharedSendFail,
      );
      expect(
        sendFailInCase || sendFailShared,
        `${action.name} 必须在 send_json 失败后走 fail_action`,
      ).toBe(true);
      expect(sendJsonIf.body).toMatch(/fail_action\s*\(\s*action\.action/);
      expect(
        failCallReachesAction(`${sendJsonIf.condition}${sendJsonIf.body}`, action.enumName),
        `send_json 失败路径必须恢复 ${action.name}`,
      ).toBe(true);

      expect(queueNonBackIfs.length, "非 BACK 队列失败必须调用 fail_action").toBeGreaterThanOrEqual(
        1,
      );
      expect(
        queueNonBackIfs.some((statement) =>
          failCallReachesAction(`${statement.condition}${statement.body}`, action.enumName),
        ),
        `队列入队失败路径必须恢复 ${action.name}`,
      ).toBe(true);
    },
  );
});
