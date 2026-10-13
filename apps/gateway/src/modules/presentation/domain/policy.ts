export interface PolicyInput {
  configured: boolean;
  desired: boolean;
  active: boolean;
  parentActive: boolean;
  presentation: "silent" | "summary" | "full";
  profileUse: boolean;
  egress: boolean;
  budget: boolean;
  quiet: boolean;
  manualObeysQuiet: boolean;
  trigger: "auto" | "manual" | "preview" | "hitl";
  platform: boolean;
}

export interface PolicyDecision {
  configured: boolean;
  desired_enabled: boolean;
  effective_enabled: boolean;
  reason: string;
}

function blocked(input: PolicyInput, ignoreDesired: boolean): string | null {
  if (!input.configured) return "not_configured";
  if (!ignoreDesired && !input.desired) return "disabled";
  if (!input.active || !input.parentActive) return "device_inactive";
  if (input.presentation === "silent") return "presentation_silent";
  if (!input.profileUse) return "profile_use_denied";
  if (!input.egress) return "egress_denied";
  if (!input.budget) return "budget_exhausted";
  if (!input.platform) return "platform_blocked";
  const manual = input.trigger === "manual" || input.trigger === "preview";
  if (input.quiet && (!manual || input.manualObeysQuiet) && input.trigger !== "preview") return "quiet_hours";
  if (input.trigger === "preview" && input.quiet && input.manualObeysQuiet) return "quiet_hours";
  return null;
}

/** 常驻开关与一次试听分开。试听不把 desired 改成开。 */
export function decide(input: PolicyInput): PolicyDecision {
  const action = blocked(input, input.trigger === "preview");
  return {
    configured: input.configured,
    desired_enabled: input.desired,
    effective_enabled: action === null,
    reason: action === null ? "ready" : action,
  };
}

export interface QuietRule {
  timezone: string;
  days: number[];
  start: string;
  end: string;
}

function localParts(nowMs: number, timezone: string): { day: number; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(nowMs));
  const weekday = parts.find((part) => part.type === "weekday")?.value ?? "";
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? "0");
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(weekday);
  if (day < 0 || !Number.isInteger(hour) || !Number.isInteger(minute)) throw new Error("安静时段时区无效");
  return { day, minutes: hour * 60 + minute };
}

function clock(value: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (match === null) throw new Error("安静时段格式无效");
  return Number(match[1]) * 60 + Number(match[2]);
}

export function isQuiet(nowMs: number, rule: QuietRule | null): boolean {
  if (rule === null) return false;
  if (!rule.days.every((day) => day >= 0 && day <= 6)) throw new Error("安静时段星期无效");
  const local = localParts(nowMs, rule.timezone);
  const start = clock(rule.start);
  const end = clock(rule.end);
  if (start === end) return false;
  if (start < end) return rule.days.includes(local.day) && local.minutes >= start && local.minutes < end;
  if (local.minutes >= start) return rule.days.includes(local.day);
  return rule.days.includes((local.day + 6) % 7) && local.minutes < end;
}
