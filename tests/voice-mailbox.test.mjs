import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync,readdirSync,mkdtempSync,unlinkSync,rmdirSync,existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { installedHome } from '../plugins/voice-mailbox/src/common.mjs';
import { openMailbox,editNote,listNotes,filePath,note,storeNote,importAudio,audioInfo } from '../plugins/voice-mailbox/src/library.mjs';
import { routing,updateSettings,validateConfig,publicConfig,credential,initial,status } from '../plugins/voice-mailbox/src/config.mjs';
import { speak,speechPlan,runSpeech,translate,directions } from '../plugins/voice-mailbox/src/services.mjs';
import { decode,downloadTarget,publicAddress,request,turbo } from '../plugins/voice-mailbox/src/transport.mjs';
import { callTool,specs } from '../plugins/voice-mailbox/src/tools.mjs';
import { startServer } from '../plugins/voice-mailbox/src/server.mjs';

const plugin=fileURLToPath(new URL('../plugins/voice-mailbox/',import.meta.url));
function wav(){
  const b=Buffer.alloc(16044);
  b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);
  b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);
  b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(16000,40);
  return b;
}
const bytes=wav(),auth='fixture-token',fake=()=>auth;
const json=x=>Buffer.from(JSON.stringify(x));
function home(t) {
  const root=mkdtempSync(join(tmpdir(),'mailbox test '));
  const box=openMailbox(join(root,'voice-mailbox'));
  t.after(()=>{
    box.close();
    for(const file of readdirSync(box.assets))unlinkSync(join(box.assets,file));
    rmdirSync(box.assets);
    for(const file of readdirSync(box.dir))unlinkSync(join(box.dir,file));
    rmdirSync(box.dir);rmdirSync(root);
  });
  return box;
}
const change=(box,id,values,other={})=>updateSettings(box.db,{id,values,...other});
test('portable packaging and host tools match',()=>{
  const read=f=>JSON.parse(readFileSync(join(plugin,f),'utf8'));
  const p=read('plugin.json'),m=read('mcp.json').mcpServers[p.name];
  assert.equal(p.name,'voice-mailbox');assert.equal(m.type,'stdio');
  assert.deepEqual(m.args,['${PLUGIN_ROOT}/src/mcp.mjs']);
  assert.equal(m.command,'node'); assert.ok(existsSync(join(plugin,'src/mcp.mjs')));
  assert.ok(existsSync(join(plugin,'skills/voice-mailbox/SKILL.md')));
  assert.equal(new Set(specs.map(s=>s.name)).size,specs.length);
  assert.ok(specs.every(s=>!Object.keys(s.inputSchema.properties).some(x=>/key|token|url|path/i.test(x))));
  assert.equal(installedHome(join(tmpdir(),'profile','plugins','cache','market','voice-mailbox',p.version)),join(tmpdir(),'profile'));
  assert.equal(installedHome(join(tmpdir(),'plugins','voice-mailbox')),undefined);
});
test('directions exposes grouped ElevenLabs and MiniMax tone cues',()=>{
  const el=directions('elevenlabs','eleven_v4_turbo');
  assert.equal(el.groups.length,4);
  assert.ok(el.samples.includes('[short pause]'));
  assert.ok(el.samples.includes('[mischievously]'));
  assert.ok(el.samples.includes('[softly]'));
  assert.ok(el.samples.includes('[clears throat]'));
  assert.equal(el.example,'[softly] 过来。[short pause] 我在。');
  assert.match(el.note,/不在列表/);

  const mm28=directions('minimax','speech-2.8-hd');
  assert.equal(mm28.samples.length,19);
  assert.ok(mm28.samples.includes('(sighs)'));
  assert.ok(mm28.samples.includes('(lip-smacking)'));
  assert.equal(mm28.example,'过来。(sighs) 我在。');
  assert.match(mm28.note,/voice_setting\.emotion/);
  assert.match(mm28.note,/2\.8 不支持 whisper/);
  assert.deepEqual(directions('qwen','qwen3-tts-flash').samples,[]);
});
test('inbox persists imports without retaining original paths, supports edits, filtering and unstar',t=>{
  const box=home(t);
  const x=importAudio(box,bytes,{title:'Morning',transcript:'[laughs] Hello',favorite:true});
  assert.equal(x.seconds,1);assert.equal(x.ext,'wav');
  assert.equal(importAudio(box,bytes,{title:'Duplicate'}).id,x.id);
  assert.equal(listNotes(box).total,1);
  editNote(box,{id:x.id,folder:'Field notes',favorite:false,title:'Sunday',translation:'早晨好'});
  assert.equal(listNotes(box,{favorite:true}).total,0);
  assert.equal(listNotes(box,{query:'HELLO',folder:'Field notes'}).total,1);
  assert.equal(listNotes(box,{query:'早晨'}).total,1);
  assert.ok(existsSync(filePath(box,x)));
  editNote(box,{id:x.id,transcript:'Updated local notes'});
  assert.equal(importAudio(box,bytes).id,x.id);
  assert.equal(listNotes(box).total,1);
  const second=openMailbox(box.dir);
  try{assert.equal(note(second,x.id).title,'Sunday');}finally{second.close();}
  assert.throws(()=>editNote(box,{id:x.id,ext:'../../file'}));
  assert.throws(()=>note(box,'../../private'));
  assert.throws(()=>importAudio(box,bytes,{id:'fake'}));
});
test('reject empty, truncated or HTML responses without creating audio',t=>{
  const b=home(t);
  for(const x of [Buffer.alloc(0),Buffer.alloc(300),Buffer.from('ID3'+ 'x'.repeat(100)),Buffer.from('<html>'.repeat(150))]){
    assert.throws(()=>storeNote(b,x,{}));
  }
  assert.throws(()=>decode('not valid!','base64'));assert.throws(()=>decode('123','hex'));
  assert.deepEqual(audioInfo(wav()),{ext:'wav',seconds:1});
  assert.equal(listNotes(b).total,0);assert.deepEqual(readdirSync(b.assets),[]);
});
test('secure endpoints and response downloads',()=>{
  for(const address of ['http://example.org/','file:///a','https://key@example.org/','https://host/path?token=abc'])
    assert.throws(()=>validateConfig('custom',{endpoint:address}));
  for(const host of ['http://localhost:8888/x','https://10.23.0.1/x','https://[::1]/x','file:///a','http://example.org/x'])
    assert.throws(()=>downloadTarget(host,'https://vendor.example'));
  assert.ok(!publicAddress('169.254.169.254'));assert.ok(!publicAddress('192.168.128.4'));
  assert.ok(publicAddress('8.8.8.8'));
  assert.equal(downloadTarget('https://cdn.example/file','https://api.example').publicOnly,true);
  assert.equal(downloadTarget('http://127.0.0.1:3056/data','http://127.0.0.1:3056/tts').publicOnly,false);
  assert.throws(()=>validateConfig('custom',{header:'Host'}));
  assert.throws(()=>validateConfig('custom',{body:'invalid'}));
  assert.throws(()=>validateConfig('qwen',{workspace:'abc.org/path'}));
});
test('local key encryption, redaction and service boundary',{skip:process.platform!=='win32'},t=>{
  const b=home(t),testValue='mock-only-'+Date.now(),id='custom';
  change(b,id,{endpoint:'https://vendor.example/speech'},{key:testValue});
  assert.equal(credential(b.db,id),testValue);
  assert.ok(!JSON.stringify(publicConfig(b.db)).includes(testValue));
  assert.ok(!JSON.stringify(status(b.db)).includes(testValue));
  assert.ok(!readFileSync(join(b.dir,'mailbox.sqlite')).includes(testValue));
  change(b,id,{endpoint:'https://elsewhere.example/speech'});
  assert.equal(b.db.prepare('SELECT secret FROM providers WHERE id=?').get(id).secret,null);
});
test('ElevenLabs regular HTTP request uses voice path and only the specified model',async()=>{
  const x=speechPlan('elevenlabs',{model:'eleven_v4'},{text:'hi',voice:'test_one'},auth);
  assert.equal(new URL(x.url).pathname,'/v1/text-to-speech/test_one');
  assert.deepEqual(JSON.parse(x.options.body),{text:'hi',model_id:'eleven_v4'});
  assert.equal(x.options.headers['xi-api-key'],auth);
  assert.equal(await runSpeech(x,{http:async()=>bytes}),bytes);
  assert.throws(()=>speechPlan('elevenlabs',{model:'eleven_v4'},{text:'hello',voice:'../x'},auth));
});
function fakeSocket(callback) {
  return endpoint=>{
    const frames=[];
    const ws={send:text=>{frames.push(JSON.parse(text));if(frames.length===3)queueMicrotask(()=>callback(ws,frames,endpoint));},close:()=>{}};
    queueMicrotask(()=>ws.onopen());
    return ws;
  };
}
test('Turbo registers one voice, flushes a short line, and joins ordered chunks through is_final',async()=>{
  const tts=speechPlan('elevenlabs',initial('elevenlabs'),{voice:'testOne',text:'你好'},auth);
  let seen;
  const result=await runSpeech(tts,{socket:fakeSocket((ws,frames,url)=>{
    seen={frames,url};
    for(const part of [bytes.subarray(0,75),bytes.subarray(75)]) ws.onmessage({data:JSON.stringify({audio:part.toString('base64')})});
    ws.onmessage({data:'{"is_final":true}'});
  })});
  assert.deepEqual(result,bytes);
  assert.deepEqual(seen.frames[0],{voices:['testOne'],xi_api_key:auth});
  assert.equal(seen.frames[1].inputs[0].text,'你好');
  assert.equal(seen.frames[2].close_socket,true);
  assert.equal(new URL(seen.url).searchParams.get('model_id'),'eleven_v4_turbo');
  assert.ok(!seen.url.includes(auth));
});
test('Turbo incomplete, rejected and timed-out streams never return partial audio',async()=>{
  const opts={model:'eleven_v4_turbo',key:auth,voice:'test',text:'hi'};
  for(const cb of [ws=>ws.onclose(),ws=>ws.onmessage({data:'{"error":"secret"}'}),ws=>ws.onmessage({data:'oops'}),()=>{}]){
    await assert.rejects(turbo(opts,fakeSocket(cb),60),e=>!e.message.includes('secret'));
  }
});
test('MiniMax hex, China and global routing, semantic failure on HTTP success',async()=>{
  for(const region of ['cn','intl']){
    const x=speechPlan('minimax',{...initial('minimax'),region},{voice:'test',text:'hi'},auth);
    assert.equal(new URL(x.url).hostname,region==='cn'?'api.minimax.cn':'api.minimax.io');
    const b=JSON.parse(x.options.body);assert.equal(b.voice_setting.voice_id,'test');assert.equal(b.output_format,'hex');
    assert.deepEqual(await runSpeech(x,{http:async()=>json({base_resp:{status_code:0},data:{audio:bytes.toString('hex')}})}),bytes);
    await assert.rejects(runSpeech(x,{http:async()=>json({base_resp:{status_code:1004},data:{audio:'aabb'}})}));
  }
});
test('Qwen and MOSS download audio without leaking authorization',async()=>{
  for(const id of ['qwen','moss']){
    const cfg=initial(id);if(id==='qwen')cfg.workspace='fixture';
    const x=speechPlan(id,cfg,{voice:'test',text:'hello'},auth);
    const b=JSON.parse(x.options.body);
    if(id==='qwen'){
      assert.equal(b.input.voice,'test');
      assert.equal(new URL(x.url).hostname,'fixture.cn-beijing.maas.aliyuncs.com');
      assert.throws(()=>speechPlan(id,cfg,{voice:'test',text:'x'.repeat(601)},auth));
    }else{assert.equal(b.input,'hello');assert.equal(b.voice_id,'test');assert.equal(b.delivery_method,'url');}
    const calls=[],url='https://audio.example/media.wav?sig=x';
    const data=await runSpeech(x,{http:async (address,opts)=>{
      calls.push({address,opts});if(calls.length>1)return bytes;
      return json(id==='qwen'?{output:{audio:{url}}}:{url});
    }});
    assert.deepEqual(data,bytes);
    assert.equal(calls.length,2);
    assert.equal(calls[1].address,url);assert.equal(calls[1].opts.headers,undefined);
    assert.equal(calls[1].opts.publicOnly,true);
  }
});
test('custom GET and nested JSON templates safely handle punctuation and base64',async()=>{
  const text='空 格，" \\ $voice\n测试',voice='test';
  const cfg=validateConfig('custom',{endpoint:'https://demo.example/',body:'{"array":[{"contents":"$text"}]}',header:'x-custom',result:'base64',path:'arr.0.sound'});
  const x=speechPlan('custom',cfg,{voice,text},auth);
  assert.equal(JSON.parse(x.options.body).array[0].contents,text);
  assert.equal(x.options.headers['x-custom'],auth);
  const b=await runSpeech(x,{http:async()=>json({arr:[{sound:'data:audio/wav;base64,'+bytes.toString('base64')}]})});
  assert.deepEqual(b,bytes);
  const get=speechPlan('custom',validateConfig('custom',{endpoint:cfg.endpoint,body:'{"msg":"$text"}',method:'GET'}),{text,voice},auth);
  assert.equal(new URL(get.url).searchParams.get('msg'),text);
  assert.ok(!get.url.includes(auth));
});

test('compatible provider via loopback HTTP saves playable audio and never retries failed requests',async t=>{
  const b=home(t),calls=[];
  const target=createServer(async(req,res)=>{
    let s='';for await(const buf of req)s+=buf;
    calls.push({body:JSON.parse(s),headers:req.headers});
    if(calls.length===1){res.writeHead(200,{'Content-Type':'audio/wav'});res.end(bytes);}
    else {res.writeHead(429);res.end('sensitive provider response');}
  });
  target.listen(0,'127.0.0.1');await once(target,'listening');t.after(()=>target.close());
  const address='http://127.0.0.1:'+target.address().port+'/v1/audio/speech';
  change(b,'compatible',{endpoint:address,model:'office-local',daily:'speaker1',work:'speaker2'},{select:true});
  const line={text:'测试一二三',scene:'work'};
  const out=await callTool(b,'mailbox_speak',line,{credential:fake});
  assert.ok(existsSync(out.path));assert.ok(out.markdown.includes('%20'));
  assert.deepEqual(calls[0].body,{model:'office-local',input:line.text,voice:'speaker2',response_format:'mp3'});
  assert.equal(calls[0].headers.authorization,'Bearer '+auth);
  const reused=await callTool(b,'mailbox_speak',line,{credential:fake});
  assert.equal(reused.reused,true);assert.equal(reused.id,out.id);
  await assert.rejects(speak(b,{...line,fresh:true},{credential:fake}),e=>e.message.includes('429')&&!e.message.includes('sensitive'));
  assert.equal(calls.length,2);assert.equal(listNotes(b).total,1);
  assert.equal(b.db.prepare('SELECT COUNT(*) n FROM pending').get().n,0);
});
test('concurrent clicks and missing keys cannot submit a second external request',async t=>{
  const b=home(t);let count=0,finish;
  change(b,'elevenlabs',{daily:'test1',model:'eleven_v4'});
  const opts={credential:fake,http:()=>new Promise(resolve=>{count++;finish=resolve;})};
  const first=speak(b,{text:'Hello'},opts);
  await assert.rejects(speak(b,{text:'Hello'},opts),/正在处理/);
  finish(bytes);const saved=await first;
  assert.equal(count,1);
  editNote(b,{id:saved.id,transcript:'Hello',title:'New title'});
  assert.equal((await speak(b,{text:'Hello'},opts)).reused,true);
  await assert.rejects(speak(b,{text:'Other'},{credential:()=>'',http:opts.http}),/密钥/);
  await assert.rejects(speak(b,{text:'Other',apiKey:auth},opts));
  await assert.rejects(callTool(b,'mailbox_speak',{text:'Other',url:'https://invalid.example'},opts));
  assert.equal(count,1);
  editNote(b,{id:saved.id,transcript:'Changed'});
  const another=await speak(b,{text:'Hello'},{credential:fake,http:async()=>bytes});
  assert.notEqual(another.id,saved.id);
});
test('translation respects glossary, reuses cache and protects concurrent manual edits',async t=>{
  const b=home(t),n1=storeNote(b,bytes,{transcript:'good day'}),n2=storeNote(b,bytes,{transcript:'good day'});
  let calls=0;
  const values={model:'demo-chat',endpoint:'https://demo.example/v1/chat/completions',glossary:'day=天'};
  change(b,'translator',values);
  const deps={credential:fake,http:async(_url,opts)=>{
    calls++;
    const {messages}=JSON.parse(opts.body);
    assert.ok(messages[0].content.includes('day='));
    assert.equal(messages[1].content,'good day');
    return json({choices:[{message:{content:'你好'}}]});
  }};
  assert.equal((await translate(b,n1.id,deps)).translation,'你好');
  assert.equal((await translate(b,n2.id,deps)).translation,'你好');
  assert.equal(calls,1);
  change(b,'translator',{...values,glossary:'day=一天'});
  await translate(b,n2.id,deps);assert.equal(calls,2);
  change(b,'translator',{...values,glossary:'day=日'});
  const pending=translate(b,n1.id,deps);
  editNote(b,{id:n1.id,translation:'好日子'});
  await assert.rejects(pending,/变化/);
  assert.equal(note(b,n1.id).translation,'好日子');
});
test('loopback UI requires a per-launch secret and rejects foreign origins',async t=>{
  const b=home(t);const {server,url}=await startServer(b);
  t.after(()=>{server.closeAllConnections();server.close();});
  const origin=new URL(url).origin,session=new URL(url).hash.slice(1);
  const headers={'X-Mailbox-Session':session,'Content-Type':'application/json'};
  const post=(path,body)=>fetch(origin+'/api/'+path,{method:'POST',headers,body:JSON.stringify(body)});
  const page=await fetch(origin+'/');
  assert.equal(page.status,200);assert.equal(page.headers.get('x-frame-options'),'DENY');
  assert.ok(!(await page.text()).includes(session));
  assert.equal((await fetch(origin+'/api/settings')).status,403);
  assert.equal((await fetch(origin+'/api/settings',{headers:{...headers,Origin:'https://other.example'}})).status,403);
  assert.equal((await fetch(origin+'/api/settings',{headers})).status,200);
  assert.equal((await post('theme',{theme:'dark'})).status,200);
  assert.equal(publicConfig(b.db).theme,'dark');
  const imported=await (await post('import',{note:{title:'demo'},bytes:bytes.toString('base64')})).json();
  assert.ok(imported.id);
  const path=origin+'/api/audio/'+imported.id;
  assert.equal((await fetch(path)).status,403);
  const stream=await fetch(path,{headers});
  assert.equal(stream.headers.get('Content-Type'),'audio/wav');assert.deepEqual(Buffer.from(await stream.arrayBuffer()),bytes);
  const bad=await post('edit',{id:imported.id,provider:'other'});
  assert.equal(bad.status,400);
  assert.equal((await post('settings',{id:'elevenlabs',values:{extra:'no'}})).status,400);
  await assert.rejects(request(origin+'/api/settings',{headers,limit:1}),/超过/);
});
test('stdio process negotiates protocol, lists tools, reads local state and rejects injected secrets',t=>{
  const b=home(t);
  const packets=[
    ['initialize',{protocolVersion:'2025-06-18'}],
    ['notifications/initialized',{}],
    ['tools/list',{}],
    ['tools/call',{name:'mailbox_status',arguments:{}}],
    ['tools/call',{name:'mailbox_speak',arguments:{api_key:'test-secret',text:'demo'}}],
  ].map(([method,params],i)=>JSON.stringify({jsonrpc:'2.0',id:i===1?undefined:i,method,params}));
  const res=spawnSync(process.execPath,[join(plugin,'src/mcp.mjs')],{input:packets.join('\n')+'\n',encoding:'utf8',windowsHide:true,
    env:{...process.env,CODEX_HOME:join(b.dir,'..')},timeout:10000});
  assert.equal(res.status,0);
  const results=res.stdout.trim().split(/\r?\n/).map(x=>JSON.parse(x));
  assert.equal(results.length,4);
  const manifest=JSON.parse(readFileSync(join(plugin,'plugin.json'),'utf8'));
  assert.equal(results.find(x=>x.id===0).result.serverInfo.version,manifest.version);
  assert.equal(results.find(x=>x.id===0).result.protocolVersion,'2025-06-18');
  assert.equal(results.find(x=>x.id===2).result.tools.length,6);
  assert.equal(results.find(x=>x.id===3).result.structuredContent.notes,0);
  assert.ok(results.find(x=>x.id===4).result.isError);
  assert.ok(!res.stdout.includes('test-secret'));
});

test('inclusive local date controls the preferred chat route without dispatching two generations',async t=>{
  const b=home(t);
  const cfg={model:'eleven_v4',daily:'voice_a',work:'voice_b',soft:'voice_c'};
  assert.equal(routing(b.db).preferred,'direct');
  assert.throws(()=>change(b,'elevenlabs',cfg,{officialThrough:'2050-02-30'}));
  change(b,'elevenlabs',cfg,{officialThrough:'2099-12-31'});
  assert.equal(routing(b.db,new Date(2099,11,31,23,59,59)).preferred,'official-elevenlabs');
  assert.equal(routing(b.db,new Date(2100,0,1)).preferred,'direct');
  let calls=0;
  const used=[];
  const deps={credential:fake,http:async url=>{calls++;used.push(new URL(url).pathname.split('/').pop());return bytes}};
  const r=await callTool(b,'mailbox_speak',{text:'first'},deps);
  assert.equal(r.submitted,false);assert.equal(calls,0);
  await callTool(b,'mailbox_speak',{text:'first',direct:true},deps);
  assert.equal(calls,1);
  change(b,'elevenlabs',cfg,{officialThrough:'2001-01-01'});
  await callTool(b,'mailbox_speak',{text:'first',scene:'work'},deps);
  await callTool(b,'mailbox_speak',{text:'first',scene:'soft'},deps);
  assert.deepEqual(used,['voice_a','voice_b','voice_c']);
});

test('a truncated synthesis leaves no file, note, cache hit or pending claim',async t=>{
  const b=home(t),params={text:'Hello'};
  change(b,'elevenlabs',{daily:'test1',model:'eleven_v4'});
  let calls=0,response=bytes.subarray(0,1644);
  const opts={credential:fake,http:async()=>{calls++;return response;}};
  await assert.rejects(speak(b,params,opts),/音频/);
  assert.equal(calls,1);
  assert.deepEqual(readdirSync(b.assets),[]);
  assert.equal(b.db.prepare('SELECT COUNT(*) n FROM notes').get().n,0);
  assert.equal(b.db.prepare('SELECT COUNT(*) n FROM pending').get().n,0);
  response=bytes;
  const saved=await speak(b,params,opts);
  assert.equal(saved.reused,false);
  assert.equal((await speak(b,params,opts)).reused,true);
  assert.equal(calls,2);
});

test('WAV checks RIFF, chunks after data and whole PCM frames independently',t=>{
  const b=home(t);
  const short=bytes.subarray(0,1644);
  const wrongRiff=Buffer.from(short),wrongData=Buffer.from(short);
  wrongRiff.writeUInt32LE(short.length-44,40);
  wrongData.writeUInt32LE(short.length-8,4);
  const partial=wav();
  partial.writeUInt32LE(15999,40); // one byte left as RIFF padding
  const tail=Buffer.concat([bytes,Buffer.from('LIST\x08\0\0\0INFO')]);
  tail.writeUInt32LE(tail.length-8,4);
  const badAlign=wav();
  badAlign.writeUInt16LE(1,32);
  const small=wav();
  small.writeUInt32LE(small.length-10,4);
  for(const x of [short,wrongRiff,wrongData,partial,tail,badAlign,small]){
    assert.throws(()=>importAudio(b,x),/音频/);
  }
  assert.deepEqual(readdirSync(b.assets),[]);
  assert.equal(listNotes(b).total,0);
});

test('WAV accepts padded metadata, extended fmt and streaming sizes',()=>{
  const extra=Buffer.concat([bytes.subarray(0,36),Buffer.alloc(2),
    Buffer.from('JUNK\x03\0\0\0abc\0'),bytes.subarray(36),Buffer.from('LIST\x04\0\0\0INFO')]);
  extra.writeUInt32LE(extra.length-8,4);
  extra.writeUInt32LE(18,16);
  assert.equal(audioInfo(extra).seconds,1);
  for(const size of [0,0xffffffff]){
    const stream=wav();
    stream.writeUInt32LE(size,4);
    stream.writeUInt32LE(size,40);
    assert.equal(audioInfo(stream).seconds,1);
    assert.throws(()=>audioInfo(stream.subarray(0,-1)),/音频/);
  }
});

test('compressed formats reject header stubs and incomplete declared frames, pages or boxes',()=>{
  const frame=Buffer.alloc(417);
  frame.set([0xff,0xfb,0x90,0]);
  const mp3=Buffer.concat([frame,frame]);
  const ogg=Buffer.alloc(100);
  ogg.write('OggS');
  const flac=Buffer.alloc(100);
  flac.write('fLaC');
  const m4a=Buffer.alloc(100);
  m4a.writeUInt32BE(16,0);
  m4a.write('ftypM4A ',4);
  for(const stub of [ogg,flac,m4a]) assert.throws(()=>audioInfo(stub),/音频/);
  // Only the structural fields are populated. No codec is needed for these fixtures.
  ogg[26]=1;ogg[27]=72;
  flac[4]=128;flac[7]=34;flac[42]=255;flac[43]=248;
  m4a.writeUInt32BE(84,16);m4a.write('mdat',20);
  for(const [ext,x] of Object.entries({mp3,ogg,flac,m4a})) assert.equal(audioInfo(x).ext,ext);
  flac[4]=0;flac[42]=132;flac[45]=80;
  for(const bad of [mp3.subarray(0,-1),ogg.subarray(0,-1),flac,m4a.subarray(0,-1)]){
    assert.throws(()=>audioInfo(bad),/音频/);
  }
});
