import { request as requestHttp } from 'node:http';
import { request as requestHttps } from 'node:https';
import { lookup } from 'node:dns';
import { isIP } from 'node:net';
import { Notice, check, limitBytes } from './common.mjs';

export function decode(value, encoding) {
  check(typeof value==='string','响应中没有音频内容');
  let raw=value.trim();
  if(encoding==='base64') {
    raw=raw.replace(/^data:audio\/[\w.+-]+;base64,/i,'').replace(/\s/g,'');
    check(/^[a-z0-9+/]+={0,2}$/i.test(raw) && raw.length%4!==1,'Base64 音频格式有误');
  } else check(encoding==='hex' && raw.length%2===0 && /^[0-9a-f]+$/i.test(raw),'十六进制音频格式有误');
  const bytes=Buffer.from(raw,encoding);
  check(bytes.length && bytes.length<=limitBytes,'音频为空或超过 32 MiB');
  return bytes;
}

// Never let a response-supplied URL turn into an arbitrary local file or intranet request.
// Resolve and check the address at the actual connection, without a second DNS lookup.
export function publicAddress(ip) {
  if(isIP(ip)===4) {
    const [a,b]=ip.split('.').map(Number);
    return !(a===0 || a===10 || a===127 || a>=224 || a===169&&b===254 ||
      a===172&&b>=16&&b<=31 || a===192&&b===168 || a===100&&b>=64&&b<=127 ||
      a===198&&(b===18||b===19));
  }
  return isIP(ip)===6 && /^[23][\da-f]{3}:/i.test(ip) && !/^200[12]:/i.test(ip);
}
function publicLookup(host,options,cb) {
  lookup(host,{all:true,verbatim:false},(err,addresses)=>{
    if(err)return cb(err);
    const safe=addresses.filter(x=>publicAddress(x.address));
    if(!safe.length)return cb(new Notice('拒绝非公网下载地址'));
    if(options.all)cb(null,safe); else cb(null,safe[0].address,safe[0].family);
  });
}
export function downloadTarget(raw,original) {
  check(typeof raw==='string' && raw.length<16384,'语音服务没有返回下载链接');
  let target;
  try { target=new URL(raw); } catch { throw new Notice('音频下载地址无效'); }
  const host=target.hostname.replace(/^\[|\]$/g,'');
  const same=target.origin===new URL(original).origin;
  check(!target.username && !target.password && (same ||
    target.protocol==='https:' && !target.port && (!isIP(host) || publicAddress(host))),
    '拒绝不安全的跨站音频下载');
  return {url:target,publicOnly:!same};
}
export function request(url,{method='GET',headers={},body,timeout=60000,limit=limitBytes,publicOnly=false}={}) {
  return new Promise((resolve,reject)=>{
    const u=new URL(url);
    const send=u.protocol==='https:'?requestHttps:requestHttp;
    const options={method,headers,agent:false,...(publicOnly?{lookup:publicLookup}:{})};
    let finished=false, timer,req;
    const abort=(err)=>{
      if(finished)return;
      finished=true;
      clearTimeout(timer);
      req?.destroy();
      reject(err instanceof Notice?err:new Notice('连接失败。请检查服务地址和网络，未自动重试。'));
    };
    try {
      req=send(u,options,res=>{
        const code=res.statusCode;
        res.on('error',abort);
        res.on('aborted',()=>abort(new Notice('音频传输中断')));
        if(code<200 || code>=300) {
          return abort(new Notice('语音服务 HTTP '+code+(code===401 || code===403?'，请核对密钥与权限':code===429?'，请检查配额或频率限制':'')));
        }
        const chunks=[];
        let size=0;
        if(Number(res.headers['content-length'])>limit)return abort(new Notice('响应超过大小限制'));
        res.on('data',b=>{
          size+=b.length;
          if(size>limit)return abort(new Notice('响应超过大小限制'));
          chunks.push(b);
        });
        res.on('end',()=>{
          if(finished)return;
          finished=true;clearTimeout(timer);
          resolve(Buffer.concat(chunks));
        });
      });
      req.on('error',abort);
      timer=setTimeout(()=>abort(new Notice('请求超时，服务端可能已计费。未自动重试。')),timeout);
      req.end(body);
    }catch(err){abort(err);}
  });
}
export function parseJSON(bytes) {
  try{return JSON.parse(bytes.toString('utf8'));}
  catch {throw new Notice('接口未返回有效 JSON，请核对服务配置。');}
}

// Eleven v4 Turbo uses a single registered voice on a Text to Dialogue connection.
export function turbo({key,voice,text,model},socketFactory=url=>new WebSocket(url),timeout=60000) {
  return new Promise((resolve,reject)=>{
    const endpoint=new URL('wss://api.elevenlabs.io/v1/text-to-dialogue/stream-input');
    endpoint.searchParams.set('model_id',model);
    endpoint.searchParams.set('output_format','mp3_44100_128');
    const sock=socketFactory(endpoint.href);
    const parts=[];
    let size=0,done=false;
    const timer=setTimeout(()=>finish('实时语音超时，未自动重试。'),timeout);
    function finish(error) {
      if(done)return;
      done=true;clearTimeout(timer);
      try{sock.close();}catch{}
      if(error || !size)reject(new Notice(error || '实时服务未返回音频'));
      else resolve(Buffer.concat(parts,size));
    }
    sock.onopen=()=>{
      if(done)return;
      try {
        for(const message of [
          {voices:[voice],xi_api_key:key},
          {inputs:[{voice_id:voice,text,new_turn:false}]},
          {close_socket:true},
        ])sock.send(JSON.stringify(message));
      } catch { finish('无法发送实时语音请求'); }
    };
    sock.onmessage=evt=>{
      if(done)return;
      try {
        const packet=JSON.parse(evt.data);
        if(packet.error || packet.detail)return finish('实时服务拒绝请求，请检查模型、音色和密钥权限。');
        if(packet.audio){
          const bytes=decode(packet.audio,'base64');
          size+=bytes.length;
          if(size>limitBytes)return finish('实时音频超出大小限制');
          parts.push(bytes);
        }
        if(packet.is_final===true)finish();
      }catch{finish('实时语音响应无效');}
    };
    sock.onerror=()=>finish('无法连接实时语音服务');
    sock.onclose=()=>finish('实时语音连接提前关闭，未保存不完整音频。');
  });
}
