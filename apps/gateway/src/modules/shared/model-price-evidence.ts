import evidence from "./anthropic-price-evidence.json" with {type:"json"};
export const pinnedPriceEvidence=Object.freeze(evidence);
export const modelPriceSourceUrl="https://platform.claude.com/docs/en/models/haiku-4-5/overview.md";
const day=86400000;
/** Offline evidence is packaged into the signed release. Owner input never renews it. */
export function assertPinnedPriceEvidence(value:typeof evidence,time:number,remaining=0):void {
 if(!Number.isSafeInteger(time)||time<0||!Number.isSafeInteger(remaining)||remaining<0||value.modelId!=="claude-haiku-4-5-20251001"||value.sourceUrl!==modelPriceSourceUrl||! /^[a-f0-9]{64}$/.test(value.sourceSha256)||! /^anthropic-haiku-4\.5-standard-global-\d{4}-\d{2}-\d{2}$/.test(value.version)||!Number.isSafeInteger(value.checkedAt)||!Number.isSafeInteger(value.validFrom)||!Number.isSafeInteger(value.expiresAt)||value.validFrom<0||value.checkedAt<value.validFrom||value.checkedAt>=value.validFrom+day||value.expiresAt!==value.validFrom+30*day||time<value.validFrom||time+remaining>=value.expiresAt||value.maxInputTokens!==200000||value.maxOutputTokens!==64000||value.inputMicrosPerToken!==2||value.outputMicrosPerToken!==5)throw Error("Pinned model price evidence unavailable or expiring; refresh official evidence and rebuild the release");
}
/** Exact conservative rates only. Format, model or price changes require a code review. */
export function verifyOfficialPriceText(text:string):void {
 const pricing=text.split("### Pricing\n")[1]?.split("### Capabilities")[0];
 if(!pricing||!text.includes("Model ID: `claude-haiku-4-5-20251001`")||!text.includes("Context window: 200K tokens · Max output: 64K tokens")||! /\| Input +\| \$1 \/ MTok +\|/.test(pricing)||! /\| Output +\| \$5 \/ MTok +\|/.test(pricing)||! /\[1h cache write\]\([^\n]+\) *\| \$2 \/ MTok +\|/.test(pricing))throw Error("Official model or conservative prices changed; do not renew without review");
}
