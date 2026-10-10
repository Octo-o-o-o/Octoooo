// 明确软件host边界故障注入；不打开真实pipe、不读取系统凭据。
import {afterEach,expect,test,vi} from 'vitest';
import {SaydoConnectionRuntime} from '../apps/gateway/src/adapters/saydo/connection-runtime.js';
import * as pipeModule from '../apps/gateway/src/adapters/saydo/windows-pipe.js';
import type {PersonalConnection} from '../apps/gateway/src/modules/shared/connection-types.js';
afterEach(()=>vi.restoreAllMocks());
test('B-LIFE-01 dispose waits pending acquire and must report late owned close rejection',async()=>{
 let release!:(value:Awaited<ReturnType<typeof pipeModule.openWin32PersonalPipe>>)=>void;
 const acquire=new Promise<Awaited<ReturnType<typeof pipeModule.openWin32PersonalPipe>>>(resolve=>{release=resolve;});
 const opened=vi.spyOn(pipeModule,'openWin32PersonalPipe').mockReturnValue(acquire);
 const runtime=new SaydoConnectionRuntime(()=>({keys:{} as never,peers:{read:()=>({revision:1,descriptorDigest:'public',descriptor:{endpoint:'public-software-endpoint'}})} as never}));
 vi.spyOn(runtime,'profile').mockReturnValue({id:'saydo-local-pipe'} as never);
 const diagnosis=runtime.diagnose({id:'public',instanceId:'instance',spaceId:'unified',revision:1,profileId:'saydo-local-pipe',expected:{}} as PersonalConnection,new AbortController().signal);
 void diagnosis.catch(()=>undefined);expect(opened).toHaveBeenCalledTimes(1);
 let disposed=false;const stopping=runtime.dispose().finally(()=>{disposed=true;});void stopping.catch(()=>undefined);
 await Promise.resolve();expect(disposed).toBe(false);
 const close=vi.fn(async()=>{throw Error('PUBLIC late owned close retained');});
 release({close} as unknown as Awaited<ReturnType<typeof pipeModule.openWin32PersonalPipe>>);
 await expect(diagnosis).rejects.toThrow();expect(close).toHaveBeenCalledTimes(1);
 await expect(stopping).rejects.toThrow();
 await expect(runtime.dispose()).rejects.toThrow();
});

test('B-LIFE-02 unknown acquire cleanup failure remains observable to stop and repeated dispose',async()=>{
 let reject!:(reason:unknown)=>void;
 const acquire=new Promise<Awaited<ReturnType<typeof pipeModule.openWin32PersonalPipe>>>((_resolve,rejectPromise)=>{reject=rejectPromise;});
 vi.spyOn(pipeModule,'openWin32PersonalPipe').mockReturnValue(acquire);
 const runtime=new SaydoConnectionRuntime(()=>({keys:{} as never,peers:{read:()=>({revision:1,descriptorDigest:'public',descriptor:{endpoint:'public-software-endpoint'}})} as never}));
 vi.spyOn(runtime,'profile').mockReturnValue({id:'saydo-local-pipe'} as never);
 const diagnosis=runtime.diagnose({id:'public',instanceId:'instance',spaceId:'unified',revision:1,profileId:'saydo-local-pipe',expected:{}} as PersonalConnection,new AbortController().signal);void diagnosis.catch(()=>undefined);
 const stopping=runtime.dispose();void stopping.catch(()=>undefined);
 reject(Error('PUBLIC acquire failed with retained cleanup'));
 await expect(diagnosis).rejects.toThrow('retained');
 await expect(stopping).rejects.toThrow();
 await expect(runtime.dispose()).rejects.toThrow();
});
