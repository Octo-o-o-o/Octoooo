import { afterEach, expect, it, vi } from "vitest";
import { defaultHttpInstance } from "@larksuiteoapi/node-sdk";
import { feishuTransport } from "../src/channels/feishu/transport.js";
import { digest } from "../src/channels/feishu/protocol.js";
afterEach(()=>vi.restoreAllMocks());
it("real locked SDK serializes anchored messages; definitive rejection and ambiguous loss never retry",async()=>{
  const create=defaultHttpInstance.create.bind(defaultHttpInstance);
  const requests:Array<{url:string;data:unknown}>=[];
  let mode="success";
  vi.spyOn(defaultHttpInstance,"create").mockImplementation((config)=>create({...config,adapter:async(request)=>{
    const url=request.url??"";requests.push({url,data:typeof request.data==="string"?JSON.parse(request.data):request.data});
    const auth=url.includes("auth/");
    if(!auth && mode==="lost")throw new Error("response lost fixture");
    return {config:request,headers:{},status:200,statusText:"OK",data:auth?{code:0,tenant_access_token:"synthetic-token",expire:3600}:mode==="bad-id"?{code:0,data:{message_id:123}}:mode==="malformed"?{data:{message_id:"ambiguous"}}:mode==="denied"?{code:99991672}:mode==="limited"?{code:99991400}:{code:0,data:{message_id:"reply-id"}}};
  }}));
  const transport=await feishuTransport({appId:"synthetic-transport",tenant:"test",appSecret:"synthetic-secret",audiences:[{actor:"a",chat:"chat"}]});
  try {
    expect(await transport.send("chat","anchor-id","first\nsecond","stable-id")).toEqual({state:"confirmed",messageId:"reply-id"});
    const reply=requests.find(item=>item.url.includes("/reply"));expect(reply?.url).toBe("https://open.feishu.cn/open-apis/im/v1/messages/anchor-id/reply");
    expect(reply?.data).toMatchObject({msg_type:"text",uuid:digest("stable-id").slice(0,32),content:JSON.stringify({text:"first\nsecond"})});
    mode="denied";expect(await transport.send("chat",null,"denied","request-2")).toEqual({state:"rejected",reason:"platform_code_99991672"});
    mode="limited";expect(await transport.send("chat",null,"limited","request-3")).toEqual({state:"rejected",reason:"platform_code_99991400"});
    mode="malformed";expect(await transport.send("chat",null,"unknown","malformed-id")).toEqual({state:"unknown",reason:"invalid_platform_code"});
    mode="bad-id";expect(await transport.send("chat",null,"unknown","bad-id")).toEqual({state:"unknown",reason:"missing_message_id"});
    mode="lost";expect(await transport.send("chat",null,"unknown","request-4")).toEqual({state:"unknown",reason:"transport_result_unknown"});
    expect(requests.filter(item=>item.url.includes("/im/v1/messages"))).toHaveLength(6);
  } finally {transport.close();}
});
