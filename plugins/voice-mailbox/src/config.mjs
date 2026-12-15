import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { allowed, check, field, isObject, modes } from './common.mjs';

export const providers = {
  elevenlabs: { name:'ElevenLabs', env:'ELEVENLABS_API_KEY', model:'eleven_v4_turbo' },
  minimax: { name:'MiniMax', env:'MINIMAX_API_KEY', model:'speech-2.8-hd', region:'cn' },
  qwen: { name:'通义千问', env:'DASHSCOPE_API_KEY', model:'qwen3-tts-flash', daily:'Cherry', region:'cn', workspace:'' },
  moss: { name:'MOSS', env:'MOSS_TTS_API_KEY', model:'moss-tts-1.5-flash' },
  compatible: { name:'OpenAI 兼容', env:'VOICE_MAILBOX_COMPAT_KEY', model:'', endpoint:'', daily:'' },
  custom: { name:'自定义 HTTP', env:'VOICE_MAILBOX_HTTP_KEY', model:'', endpoint:'', method:'POST',
    body:'{"text":"$text","voice":"$voice","model":"$model"}', header:'Authorization', result:'binary', path:'' },
  translator: { name:'中文翻译', env:'VOICE_MAILBOX_TRANSLATE_KEY', model:'', endpoint:'', glossary:'' },
};
export const speakers = Object.keys(providers).filter(p=>p!=='translator');
export function descriptor(id) {
  check(Object.hasOwn(providers,id), '未知的语音或翻译服务');
  return providers[id];
}
export function initial(id) {
  const { name, env, ...values } = descriptor(id);
  return id === 'translator' ? values : {daily:'', work:'', soft:'', ...values};
}
export function endpointURL(value) {
  let url;
  try { url = new URL(value); } catch { check(false,'请填写完整的服务地址'); }
  const loopback = ['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  check((url.protocol==='https:' || loopback && url.protocol==='http:') && !url.username && !url.password &&
    !url.hash && !url.search, '请用不含凭据和查询参数的 HTTPS 地址。本机服务可用 HTTP。');
  return url;
}
export function validateConfig(id, values) {
  const base = initial(id);
  allowed(values,Object.keys(base));
  const v = {...base,...values};
  for (const k of Object.keys(v)) {
    const long = ['glossary','body'].includes(k);
    v[k] = field(v[k], long?8192:k==='endpoint'?1024:200, k, false, long);
  }
  if(v.endpoint) v.endpoint=endpointURL(v.endpoint).href;
  if('region' in v) check(['cn','intl'].includes(v.region),'不支持的地域');
  if(v.workspace) check(/^[a-z0-9-]{1,63}$/i.test(v.workspace),'业务空间 ID 格式有误');
  if(id==='elevenlabs') check(/^eleven_[a-zA-Z0-9_.-]+$/.test(v.model),'请输入 ElevenLabs 的模型标识');
  if(id==='custom'){
    check(['GET','POST'].includes(v.method),'选择 GET 或 POST');
    check(['binary','url','base64','hex'].includes(v.result),'选择音频返回方式');
    check(/^[a-z][a-z0-9-]{0,60}$/i.test(v.header) && !/^(host|origin|referer|cookie|connection|content-.*|transfer-encoding|proxy-.*|sec-.*)$/i.test(v.header),'无效的鉴权头');
    check(!v.path || /^[a-z0-9_-]+(\.[a-z0-9_-]+)*$/i.test(v.path),'请用点分隔响应路径');
    let obj;
    try { obj=JSON.parse(v.body); } catch { check(false,'参数模板需要合法 JSON'); }
    check(isObject(obj) && v.body.includes('$text'), '请提供包含 $text 的 JSON 对象');
    if(v.method==='GET') check(Object.values(obj).every(x=>['string','boolean','number'].includes(typeof x)), 'GET 参数只支持一层键值');
  }
  if(id==='translator') check(!v.glossary || v.glossary.split(/\r?\n/).every(line=>!line.trim() || /^[^=]+=.+$/.test(line)),'固定译名每行写 原名=译名');
  return v;
}

export function config(db,id) {
  const row=db.prepare('SELECT settings FROM providers WHERE id=?').get(id);
  return validateConfig(id,row?JSON.parse(row.settings):{});
}

// A key is never passed as a command argument, URL, MCP parameter, or stored in the package.
export function protect(value, decrypt=false) {
  check(process.platform==='win32','此系统请使用环境变量设置密钥。');
  const ps=join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const command=[
    "$ErrorActionPreference = 'Stop'",
    'Add-Type -AssemblyName System.Security',
    '$raw = [Console]::In.ReadToEnd()',
    '$scope = [Security.Cryptography.DataProtectionScope]::CurrentUser',
    decrypt
      ? '$value = [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($raw), $null, $scope))'
      : '$value = [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($raw), $null, $scope))',
    '[Console]::Out.Write($value)',
  ].join('\n');
  const proc=spawnSync(ps,['-NoLogo','-NoProfile','-NonInteractive','-Command',command],
    {encoding:'utf8',input:value,windowsHide:true,timeout:10000,maxBuffer:64000});
  check(proc.status===0 && proc.stdout, '无法使用 Windows 当前用户的密钥保护，请检查系统或使用环境变量。');
  return proc.stdout;
}
const storedKey=(db,id)=>db.prepare('SELECT secret FROM providers WHERE id=?').get(id)?.secret;
function envKey(id) { return (process.env[descriptor(id).env] || '').trim(); }
export function keySource(db,id) {
  return storedKey(db,id)?'windows':envKey(id)?'environment':'';
}
export function credential(db,id) {
  const cipher=storedKey(db,id);
  const value=cipher ? protect(cipher,true) : envKey(id);
  check(!value || /^[\x21-\x7e]{1,4096}$/.test(value),'密钥格式不正确');
  return value;
}
export function updateSettings(db,{id,values,key,clearKey=false,select=false,officialThrough}) {
  const v=validateConfig(id,values);
  check(typeof clearKey==='boolean' && typeof select==='boolean','设置开关无效');
  if(officialThrough!==undefined){
    const d=new Date(officialThrough+'T12:00:00Z');
    check(id==='elevenlabs' && typeof officialThrough==='string' &&
      (!officialThrough || Number.isFinite(+d) && d.toISOString().slice(0,10)===officialThrough),'请选择正确的截止日期');
  }
  check(!select || speakers.includes(id),'翻译服务不能用于朗读');
  check(!key || typeof key==='string' && /^[\x21-\x7e]{1,4096}$/.test(key),'密钥格式不正确');
  check(!(key && clearKey),'不能同时替换并移除密钥');
  const encrypted=key?protect(key):null;
  db.exec('BEGIN IMMEDIATE');
  try {
    const old=config(db,id);
    const changed=old.endpoint!==v.endpoint || old.region!==v.region || old.workspace!==v.workspace;
    const secret=encrypted || (clearKey || changed?null:storedKey(db,id) || null);
    db.prepare('INSERT OR REPLACE INTO providers(id,settings,secret) VALUES(?,?,?)').run(id,JSON.stringify(v),secret);
    if(select) db.prepare("INSERT OR REPLACE INTO preferences VALUES ('active',?)").run(id);
    if(officialThrough!==undefined) db.prepare("INSERT OR REPLACE INTO preferences VALUES ('officialThrough',?)").run(officialThrough);
    db.exec('COMMIT');
  } catch(err){db.exec('ROLLBACK');throw err;}
}
export function active(db) {
  return db.prepare("SELECT value FROM preferences WHERE key='active'").get()?.value || 'elevenlabs';
}
export function routing(db,date=new Date()) {
  const officialThrough=db.prepare("SELECT value FROM preferences WHERE key='officialThrough'").get()?.value || '';
  const today=[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
  const preferOfficial=Boolean(officialThrough && today<=officialThrough);
  return {officialThrough,preferred:preferOfficial && active(db)==='elevenlabs'?'official-elevenlabs':'direct',preferOfficial};
}
export function publicConfig(db) {
  return {active:active(db),routing:routing(db),theme:db.prepare("SELECT value FROM preferences WHERE key='theme'").get()?.value||'pine',canStoreKey:process.platform==='win32',
    providers:Object.entries(providers).map(([id,p])=>({id,name:p.name,env:p.env,values:config(db,id),keySource:keySource(db,id)}))};
}
export function status(db) {
  return { active:active(db),routing:routing(db),services:speakers.map(id=>{
    const v=config(db,id);
    return { id,model:v.model,hasKey:Boolean(keySource(db,id)),hasEndpoint:!('endpoint'in v)||Boolean(v.endpoint),
      configuredVoices:modes.filter(k=>v[k]) };
  }),notes:db.prepare('SELECT COUNT(*) AS n FROM notes').get().n };
}
