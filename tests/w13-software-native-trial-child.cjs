// Public software protocol peer for integration tests, not an official provider.
const http=require('node:http'),readline=require('node:readline');
const port=Number(process.argv[2]);if(!Number.isInteger(port)||port<1||port>65535)process.exit(2);
const send=value=>process.stdout.write(JSON.stringify(value)+'\n');
readline.createInterface({input:process.stdin}).on('line',line=>{
 if(Buffer.byteLength(line)>65536)process.exit(3);const frame=JSON.parse(line);
 if(frame.method==='initialize')send({id:frame.id,result:{userAgent:'anyvia_control/public-software-fixture'}});
 else if(frame.method==='initialized')return;
 else if(frame.method==='thread/start')send({id:frame.id,result:{thread:{id:'public-native-thread',cwd:'/workspace',status:{type:'idle'}},model:frame.params.model,approvalPolicy:'never',sandbox:{type:'readOnly',networkAccess:false}}});
 else if(frame.method==='turn/start'){
  const request=http.request({host:'127.0.0.1',port,path:'/responses',method:'POST',headers:{Host:'127.0.0.1:46123','Content-Length':6}},response=>{response.resume();response.once('end',()=>{if(response.statusCode===200)send({id:frame.id,result:{turn:{id:'public-native-turn'}}});else send({id:frame.id,error:{code:-32001,message:'Local test transport rejected'}});});});
  request.once('error',()=>send({id:frame.id,error:{code:-32002,message:'Local test transport failed'}}));request.end('public');
 }else send({id:frame.id,error:{code:-32601,message:'Unsupported public software fixture operation'}});
});
