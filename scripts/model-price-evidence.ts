import {createHash} from "node:crypto";
import {writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {pinnedPriceEvidence,assertPinnedPriceEvidence,verifyOfficialPriceText,modelPriceSourceUrl} from "../apps/gateway/src/modules/shared/model-price-evidence.js";
const args=process.argv.slice(2);if(args.length>1||args.some(a=>a!=="--refresh"))throw Error("Use --refresh or no arguments");
if(args.includes("--refresh")){
 const response=await fetch(modelPriceSourceUrl,{redirect:"error",signal:AbortSignal.timeout(30000)});if(!response.ok)throw Error("Official pricing fetch failed");const text=await response.text();if(Buffer.byteLength(text)>1048576)throw Error("Official pricing document exceeds bound");verifyOfficialPriceText(text);
 const checkedAt=Date.now(),validFrom=Math.floor(checkedAt/86400000)*86400000,version="anthropic-haiku-4.5-standard-global-"+new Date(validFrom).toISOString().slice(0,10);
 const next={...pinnedPriceEvidence,version,sourceSha256:createHash("sha256").update(text).digest("hex"),checkedAt,validFrom,expiresAt:validFrom+30*86400000};assertPinnedPriceEvidence(next,checkedAt,8*86400000);
 writeFileSync(resolve("apps/gateway/src/modules/shared/anthropic-price-evidence.json"),JSON.stringify(next,null,2)+"\n");console.log("Official pricing verified; source evidence renewed. Rebuild and revalidate before deployment.");
}else{
 const now=Date.now();assertPinnedPriceEvidence(pinnedPriceEvidence,now,8*86400000);
 console.log("Pinned model price evidence covers the release acceptance window; gate rejects from "+new Date(pinnedPriceEvidence.expiresAt-8*86400000).toISOString()+"; evidence expires "+new Date(pinnedPriceEvidence.expiresAt).toISOString());
 if(pinnedPriceEvidence.expiresAt-now<=14*86400000)console.warn("Model price evidence is approaching the eight-day acceptance boundary. Review official evidence with pnpm refresh:model-prices, then rebuild and revalidate.");
}
