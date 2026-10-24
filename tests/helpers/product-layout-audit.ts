import type { Page } from "playwright";

/** Inspect rendered components, including late domain overrides and inherited form fonts. */
export async function auditProductLayout(page: Page, selector = ".product-shell") {
  return page.evaluate(selector => {
    const root = getComputedStyle(document.documentElement), unit = parseFloat(root.fontSize);
    const active = root.getPropertyValue("--ui-design-system").trim() === "1";
    const bodyFont = getComputedStyle(document.body).fontFamily;
    const visible = (node: Element) => { const box = node.getBoundingClientRect(); return box.width > 0 && box.height > 0; };
    const shells = [...document.querySelectorAll<HTMLElement>(selector)].filter(visible);
    const issues: string[] = active ? [] : ["shared design tokens unavailable"], samples: Array<Record<string, unknown>> = [];
    const close = (a: number, b: number) => Math.abs(a - b) < .15;
    const luminance = (color: string) => {
      const channels = color.match(/[\d.]+/g)!.slice(0,3).map(value => { const n=Number(value)/255; return n<=.04045?n/12.92:((n+.055)/1.055)**2.4; });
      return channels[0]!*.2126+channels[1]!*.7152+channels[2]!*.0722;
    };
    for (const shell of shells) {
      for (const node of shell.querySelectorAll<HTMLElement>("h1,h2,h3,h4,p,label,legend,summary,button,input,select,textarea,small,pre,code")) {
        if (!visible(node) || node.closest("svg")) continue;
        const style = getComputedStyle(node), tag = node.tagName.toLowerCase();
        const label = `${tag}.${node.className || ""} ${(node.textContent || node.getAttribute("aria-label") || "").trim().slice(0, 50)}`;
        const size = parseFloat(style.fontSize), line = parseFloat(style.lineHeight), weight = Number(style.fontWeight);
        const box = node.getBoundingClientRect();
        samples.push({ tag, className: node.className, font: style.fontFamily, size, weight, line, letterSpacing: style.letterSpacing, margin: style.margin, padding: style.padding, x: box.x, y: box.y, width: box.width, height: box.height });
        if (!active) continue;
        if (!["pre", "code"].includes(tag) && style.fontFamily !== bodyFont) issues.push(`font family: ${label}`);
        const dialogTitle = tag === "h2" && !!node.closest(".product-dialog");
        if (![unit * .875, unit, unit * 1.5].some(role => close(size, role)) && !node.matches(".pairing-digits,.dashboard-clock")) issues.push(`nonstandard text size: ${label} (${size})`);
        if (![400, 700].includes(weight)) issues.push(`nonstandard weight: ${label} (${weight})`);
        if (tag === "h1" && (!close(size, unit * 1.5) || weight !== 700 || !close(line, size * 1.35))) issues.push(`page title scale: ${label} (${size}/${weight}/${line})`);
        if (tag === "h2" && (!close(size, unit * (dialogTitle ? 1.5 : 1)) || weight !== 700 || !close(line, size * (dialogTitle ? 1.35 : 1.5)))) issues.push(`section title scale: ${label} (${size}/${weight}/${line})`);
        if (["h3", "h4"].includes(tag) && (!close(size, unit) || weight !== 700 || !close(line, size * 1.5))) issues.push(`card title scale: ${label} (${size}/${weight}/${line})`);
        if (["button", "input", "select", "textarea"].includes(tag) && !["checkbox", "radio", "range", "file"].includes((node as HTMLInputElement).type)) {
          // Native select popups retain the OS line metrics in Chromium.
          const nativeSelect = tag === "select" && style.lineHeight === "normal";
          if (!close(size, unit) || !nativeSelect && !close(line, size * 1.5)) issues.push(`control typography: ${label} (${size}/${line})`);
          if (tag !== "button" && weight !== 400) issues.push(`inherited control weight: ${label} (${weight})`);
          if (box.height < Math.max(44, unit * 2.75) - 1) issues.push(`control target: ${label} (${box.height})`);
        }
        const caption = node.matches(".personal-eyebrow,.personal-badge,.activity-meta,.workspace-coverage,.focus-caption,.focus-eyebrow,#connection");
        if(node.matches(".personal-eyebrow,.personal-badge")) {
          const text=luminance(style.color),background=luminance(getComputedStyle(document.body).backgroundColor);
          if((Math.max(text,background)+.05)/(Math.min(text,background)+.05)<4.5)issues.push(`caption contrast: ${label}`);
        }
        if (tag === "p" && !node.matches(".pairing-digits,.dashboard-clock") && (!close(size, unit * (caption ? .875 : 1)) || !close(line, size * (caption ? 1.5 : 1.6)))) issues.push(`body scale: ${label} (${size}/${line})`);
        if (tag === "label" && (!close(size, unit * (node.matches(':has(> input[type="checkbox"]),:has(> input[type="radio"])') ? 1 : .875)) || !close(line, size * 1.5))) issues.push(`label scale: ${label} (${size}/${line})`);
        if (tag === "button" && node.parentElement) {
          const parent = getComputedStyle(node.parentElement), gap = parseFloat(parent.columnGap);
          if (["flex", "inline-flex", "grid", "inline-grid"].includes(parent.display) && gap > 0 && (parseFloat(style.marginLeft) > .1 || parseFloat(style.marginRight) > .1)) issues.push(`gap plus button margin: ${label}; parent=${node.parentElement.className}`);
          const previous = node.previousElementSibling;
          if (previous?.matches("input:not([type=checkbox]),select,textarea") && visible(previous)) {
            const field=previous.getBoundingClientRect(),sameRow=box.bottom>field.top&&box.top<field.bottom;
            if(sameRow?box.left-field.right<unit/2-1:box.top-field.bottom<unit-1)issues.push(`${sameRow?"inline action":"form action"} spacing: ${label}`);
          }
        }
      }
      const main = shell.querySelector<HTMLElement>("main"), title = main?.querySelector<HTMLElement>("h1");
      if (active) for (const node of shell.querySelectorAll<HTMLElement>("a,span,strong,em,dt,dd,li,td,th,div,output")) {
        if (!visible(node) || node.closest('svg,[aria-hidden="true"],.pairing-digits,.dashboard-clock') || !Array.from(node.childNodes).some(child => child.nodeType === Node.TEXT_NODE && child.textContent?.trim())) continue;
        const style = getComputedStyle(node), size = parseFloat(style.fontSize), weight = Number(style.fontWeight);
        if (![unit * .875, unit, unit * 1.5].some(role => close(size, role)) || ![400, 700].includes(weight)) issues.push(`inline typography: ${node.tagName}.${node.className} (${size}/${weight})`);
      }
      const header = shell.querySelector<HTMLElement>(".product-header"), connection = header?.querySelector<HTMLElement>("#connection"), tools = header?.querySelector<HTMLElement>(".header-tools");
      if (active && connection && tools && visible(connection) && visible(tools)) {
        const status = connection.getBoundingClientRect(), action = tools.getBoundingClientRect();
        if (status.bottom > action.top && status.top < action.bottom && Math.abs(status.top + status.height / 2 - action.top - action.height / 2) > 1) issues.push("header status and actions have different vertical centers");
        if (parseFloat(getComputedStyle(connection).marginTop) || parseFloat(getComputedStyle(connection).marginBottom)) issues.push("header status inherits paragraph margins");
      }
      if (active && main && title && visible(title) && !title.closest(".connect-panel") && Math.abs(title.getBoundingClientRect().left - main.getBoundingClientRect().left) > 1) issues.push(`page title inset: ${title.textContent}`);
    }
    return { active, unit, bodyFont, issues, samples };
  }, selector);
}
