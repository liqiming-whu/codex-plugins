import { createServer } from 'node:http';
import { readFileSync,createReadStream,statSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { spawn,fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { once } from 'node:events';
import { check,allowed,Notice,safeMessage,audioTypes,limitBytes } from './common.mjs';
import { editNote,filePath,importAudio,listNotes,note } from './library.mjs';
import { publicConfig,updateSettings } from './config.mjs';
import { speak,translate,directions } from './services.mjs';
import { decode } from './transport.mjs';

const files=new Map([['/',['index.html','text/html']],['/app.js',['app.js','text/javascript']],
  ['/style.css',['style.css','text/css']],['/cover.svg',['cover.svg','image/svg+xml']]]);
const json=(res,value,code=200)=>{
  if(res.destroyed || res.headersSent)return;
  res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(value));
};
function panelConfig(db) {
  const cfg=publicConfig(db);
  for(const p of cfg.providers) p.cues=directions(p.id,p.values.model);
  return cfg;
}
async function body(req,limit) {
  check(req.headers['content-type']?.split(';')[0]==='application/json','请使用 JSON');
  check(!(Number(req.headers['content-length'])>limit),'文件过大');
  const chunks=[];
  let size=0;
  for await(const data of req){
    size+=data.length;
    check(size<=limit,'请求过大');
    chunks.push(data);
  }
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
  catch{throw new Notice('无效的请求数据');}
}

export async function startServer(box,{idleMs=30*60*1000,deps={}}={}) {
  const token=randomBytes(32).toString('hex');
  let origin,last=Date.now(),active=0;
  const server=createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('Content-Security-Policy',"default-src 'none'; connect-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    if(!origin || 'http://'+req.headers.host!==origin || (req.headers.origin && req.headers.origin!==origin))
      return json(res,{error:'访问来源无效'},403);
    active++;
    try {
      const route=req.url;
      if(req.method==='GET' && files.has(route)){
        const [filename,mime]=files.get(route);
        const content=readFileSync(new URL('../web/'+filename,import.meta.url));
        res.writeHead(200,{'Content-Type':mime+'; charset=utf-8'});res.end(content);
        return;
      }
      if(req.headers['x-mailbox-session']!==token)return json(res,{error:'请从留声匣重新打开信箱。'},403);
      last=Date.now();
      if(req.method==='GET'){
        if(route==='/api/ping')return json(res,{ok:true});
        if(route==='/api/settings')return json(res,panelConfig(box.db));
        if(route.startsWith('/api/audio/')){
          const row=note(box,route.slice('/api/audio/'.length));
          const path=filePath(box,row),size=statSync(path).size;
          check(size<=limitBytes,'音频过大');
          res.writeHead(200,{'Content-Type':audioTypes[row.ext],'Content-Length':size});
          createReadStream(path).on('error',()=>res.destroy()).pipe(res);return;
        }
      }
      if(req.method!=='POST')return json(res,{error:'未知地址'},404);
      const input=await body(req,route==='/api/import'?Math.ceil(limitBytes*4/3)+131072:192*1024);
      switch(route){
        case '/api/theme':
          check(['pine','dark','clay','blue','lilac'].includes(input.theme),'未知外观');
          box.db.prepare("INSERT OR REPLACE INTO preferences VALUES ('theme',?)").run(input.theme);
          return json(res,{ok:true});
        case '/api/list':
          allowed(input,['limit','offset','folder','query','favorite']);
          return json(res,listNotes(box,input));
        case '/api/settings':
          allowed(input,['id','values','key','clearKey','select','officialThrough']);
          updateSettings(box.db,input);
          return json(res,panelConfig(box.db));
        case '/api/edit': return json(res,editNote(box,input));
        case '/api/import':
          allowed(input,['bytes','note']);
          return json(res,importAudio(box,decode(input.bytes,'base64'),input.note));
        case '/api/speak': {
          const result=await speak(box,input,deps);
          return json(res,{id:result.id,reused:result.reused});
        }
        case '/api/translate':return json(res,await translate(box,input.id,deps));
        default:return json(res,{error:'未知操作'},404);
      }
    }catch(e){json(res,{error:safeMessage(e)},e instanceof Notice?400:500);}
    finally{active--;}
  });
  server.requestTimeout=120000;
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  origin='http://127.0.0.1:'+server.address().port;
  const timer=setInterval(()=>{ if(!active && Date.now()-last>=idleMs)server.close(); },Math.min(idleMs,30000));
  timer.unref();
  server.on('close',()=>clearInterval(timer));
  return {server,url:origin+'/#'+token};
}
export async function browser(url) {
  check(/^http:\/\/127\.0\.0\.1:\d+\/#[0-9a-f]{64}$/.test(url),'无效的本地地址');
  const cmd=process.platform==='win32'?join(process.env.SystemRoot||'C:\\Windows','explorer.exe'):process.platform==='darwin'?'/usr/bin/open':'xdg-open';
  const child=spawn(cmd,[url],{windowsHide:true,detached:true,stdio:'ignore'});
  await once(child,'spawn');
  child.unref();
}
export function openInBrowser() {
  return new Promise((resolve,reject)=>{
    const child=fork(fileURLToPath(new URL('./cli.mjs',import.meta.url)),['open-child'],{
      stdio:['ignore','ignore','ignore','ipc'],detached:true,windowsHide:true,execArgv:[],
    });
    let done=false;
    const timer=setTimeout(()=>finish(false),12000);
    function finish(ok){
      if(done)return;
      done=true;clearTimeout(timer);
      if(child.connected)child.disconnect();
      child.unref();
      if(ok)resolve({opened:true,message:'已请系统浏览器打开本机信箱。关闭标签页后，服务空闲 30 分钟自动退出。'});
      else reject(new Notice('浏览器未启动，请在终端运行 node src/cli.mjs serve。'));
    }
    child.once('message',m=>finish(m?.ready===true));
    child.once('error',()=>finish(false));
    child.once('exit',()=>finish(false));
  });
}
