/** A Promise is never authority. Observe its rejection only to avoid a process
 * crash after rejecting the synchronous port contract; never await or replay. */
export function assertOpenClawSynchronous(result:unknown,code:string):void {
 if(result&&(typeof result==='object'||typeof result==='function')&&'then' in result){void Promise.resolve(result).catch(()=>{});throw Error(code);}
}