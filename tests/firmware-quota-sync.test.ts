import { readFileSync } from "../src/test-support/fs-fixtures.js";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const firmwareMain = join(process.cwd(), "firmware/tab5/main");

describe("Tab5 用量投影", () => {
  const netC = readFileSync(join(firmwareMain, "octo_network.c"), "utf8");
  const uiC = readFileSync(join(firmwareMain, "octo_ui.c"), "utf8");

  it("直接解析 quota.sync/updated，分页无 usage 时不覆盖投影", () => {
    expect(netC).toMatch(/static void parse_quota\s*\(/);
    expect(netC).toMatch(/quota\.sync/);
    expect(netC).toMatch(/octo_ui_quota_update\s*\(\s*&snapshot\s*\)/);
    expect(netC).toMatch(/if\s*\(\s*parse_page_quota\s*\(/);
    expect(netC).toMatch(/\/v1\/quota/);
    expect(netC).toMatch(/octo_ui_quota_forbidden/);
    expect(netC).toMatch(/if \(disconnected\) \{/);
    expect(netC).not.toMatch(
      /quota\.sync[\s\S]{0,200}OCTO_UI_ACTION_PAGE_FIRST/,
    );
    expect(uiC).toMatch(/account_count == 0 && !s_quota\.sampler_configured/);
    expect(uiC).toMatch(/未授予用量查看权限/);
    expect(uiC).toMatch(/s_header_time/);
    expect(uiC).toMatch(/LV_LABEL_LONG_WRAP/);
  });
});
