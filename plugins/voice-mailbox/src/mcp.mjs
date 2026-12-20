import { createInterface } from 'node:readline';
import { openMailbox } from './library.mjs';
import { callTool,specs } from './tools.mjs';
import { safeMessage } from './common.mjs';

const versions=['2025-11-25','2025-06-18','2025-03-26','2024-11-05'];
const io=createInterface({input:process.stdin,crlfDelay:Infinity,terminal:false});
let box;
function send(id,result,error){
  process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,...(error?{error}:{result})})+'\n');
}
async function handle(line) {
  let msg;
  try{msg=JSON.parse(line);}catch{send(null,null,{code:-32700,message:'Parse error'});return;}
  if(!msg || msg.jsonrpc!=='2.0'||typeof msg.method!=='string'){send(null,null,{code:-32600,message:'Invalid request'});return;}
  const {method,params,id}=msg;
  if(id===undefined)return;
  if(method==='initialize')return send(id,{
    protocolVersion:versions.includes(params?.protocolVersion)?params.protocolVersion:versions[0],
    capabilities:{tools:{listChanged:false}},serverInfo:{name:'voice-mailbox',version:'0.1.2'}});
  if(method==='ping')return send(id,{});
  if(method==='tools/list')return send(id,{tools:specs});
  if(method!=='tools/call')return send(id,null,{code:-32601,message:'Unknown method'});
  try {
    box??=openMailbox();
    const result=await callTool(box,params?.name,params?.arguments);
    send(id,{content:[{type:'text',text:JSON.stringify(result)}],structuredContent:result});
  } catch(err) {send(id,{isError:true,content:[{type:'text',text:safeMessage(err)}]});}
}
const inflight=new Set();
for await (const line of io) {
  if(line.length>131072){send(null,null,{code:-32600,message:'Request too large'});continue;}
  const work=handle(line).finally(()=>inflight.delete(work));
  inflight.add(work);
}
await Promise.allSettled(inflight);
box?.close();
