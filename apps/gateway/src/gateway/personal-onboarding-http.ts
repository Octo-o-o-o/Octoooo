import type {PersonalOnboarding} from "../adapters/sqlite/personal-onboarding.js";
import type {PersonalOnboardingChange} from "@anyvia/contracts/types";
import {parsePersonalWriteBoundary} from "./personal-write-boundary-http.js";
import {assertOnlyKeys,requireObject,requireText,HttpError} from "./validation.js";
export async function personalOnboardingHttp(method:string,url:URL,context:{onboarding:PersonalOnboarding|null;owner():void;readJson():Promise<unknown>;reply(status:number,value:unknown):void}){
 if(url.pathname==="/v3/owner/personal/onboarding-trials"){context.owner();if(method!=="GET")throw new HttpError(405,"试运行列表只允许读取");if([...url.searchParams.keys()].some(key=>key!=="cursor")||url.searchParams.getAll("cursor").length>1)throw new HttpError(400,"试运行查询无效");if(!context.onboarding)throw new HttpError(503,"首次设置服务尚未接通");context.reply(200,context.onboarding.listTrials(url.searchParams.get("cursor")??undefined));return true;}
 if(url.pathname!=="/v3/owner/personal/onboarding")return false;context.owner();if(url.search)throw new HttpError(400,"首次设置不接受额外查询参数");if(!context.onboarding)throw new HttpError(503,"首次设置服务尚未接通");
 if(method==="GET"){context.reply(200,context.onboarding.get());return true;}
 if(method!=="POST")throw new HttpError(405,"首次设置更新需要 POST");
 const body=requireObject(await context.readJson());assertOnlyKeys(body,["expected","revision","mutationId","change"]);if(!Number.isSafeInteger(body.revision)||(body.revision as number)<0)throw new HttpError(400,"首次设置版本无效");
 const value=context.onboarding.change(parsePersonalWriteBoundary(body.expected),body.revision as number,requireText(body.mutationId,"mutationId",200),requireObject(body.change) as unknown as PersonalOnboardingChange);context.reply(200,value);return true;
}
