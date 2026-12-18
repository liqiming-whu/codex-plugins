import { DatabaseSync } from 'node:sqlite';
import { mkdirSync,writeFileSync,existsSync,unlinkSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { allowed, audioTypes, check, field, idPattern, limitBytes, localLink, baseDir, digest } from './common.mjs';

export function openMailbox(dir=baseDir()) {
  const assets=join(dir,'audio');
  mkdirSync(assets,{recursive:true,mode:0o700});
  const db=new DatabaseSync(join(dir,'mailbox.sqlite'));
  try {
    db.exec(`PRAGMA busy_timeout=2500;
      PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS providers(id TEXT PRIMARY KEY, settings TEXT NOT NULL, secret TEXT);
      CREATE TABLE IF NOT EXISTS preferences(key TEXT PRIMARY KEY,value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS notes(
        id TEXT PRIMARY KEY, title TEXT NOT NULL, transcript TEXT NOT NULL, translation TEXT NOT NULL DEFAULT '',
        folder TEXT NOT NULL, favorite INTEGER NOT NULL, created INTEGER NOT NULL,
        provider TEXT NOT NULL, model TEXT NOT NULL, scene TEXT NOT NULL, ext TEXT NOT NULL,
        seconds REAL, cache TEXT);
      CREATE INDEX IF NOT EXISTS notes_time ON notes(created DESC);
      CREATE INDEX IF NOT EXISTS notes_cache ON notes(cache, created DESC);
      CREATE TABLE IF NOT EXISTS pending(cache TEXT PRIMARY KEY, ticket TEXT NOT NULL, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS translations(cache TEXT PRIMARY KEY, text TEXT NOT NULL);
    `);
    return {dir,assets,db,close:()=>db.close()};
  } catch(err){db.close();throw err;}
}

function wavDuration(bytes) {
  const riff=bytes.readUInt32LE(4);
  // Non-seekable writers may leave the sizes unset until EOF.
  const streaming=riff===0xffffffff || riff===0;
  const end=streaming?bytes.length:riff+8;
  if(end>bytes.length || end<12) return 0;
  let rate=0, align=0, data=0;
  for(let pos=12;pos<end;) {
    if(pos+8>end) return 0;
    const name=bytes.toString('latin1',pos,pos+4), start=pos+8;
    let n=bytes.readUInt32LE(pos+4);
    if(name==='data' && streaming && (n===0xffffffff || (riff===0 && n===0))) n=end-start;
    if(start+n>end) return 0;
    if(name==='fmt ') {
      if(n<16 || rate) return 0;
      let format=bytes.readUInt16LE(start);
      const channels=bytes.readUInt16LE(start+2), hz=bytes.readUInt32LE(start+4);
      rate=bytes.readUInt32LE(start+8);
      if(!channels || !hz || !rate) return 0;
      if(format===0xfffe) {
        if(n<40) return 0;
        const extra=bytes.readUInt16LE(start+16);
        if(extra<22 || 18+extra>n) return 0;
        format=bytes.readUInt32LE(start+24);
      }
      if(format===1 || format===3) {
        const bits=bytes.readUInt16LE(start+14);
        align=bytes.readUInt16LE(start+12);
        if(!bits || align!==channels*Math.ceil(bits/8) || rate!==hz*align) return 0;
      }
    } else if(name==='data') {
      if(!rate || !n || (align && n%align)) return 0;
      data+=n;
    }
    // Some writers omit the final pad byte for odd-sized mono PCM.
    pos=start+n;
    if(pos<end) pos+=n&1;
  }
  return data ? data/rate : 0;
}
function mp3Duration(bytes) {
  let pos=0, seconds=0;
  if(bytes.toString('ascii',0,3)==='ID3') {
    pos=10+((bytes[6]&127)<<21)+((bytes[7]&127)<<14)+((bytes[8]&127)<<7)+(bytes[9]&127);
  }
  const stop=Math.min(bytes.length,pos+8192);
  while(pos+4<=bytes.length) {
    const b=bytes[pos+1], c=bytes[pos+2];
    const ver=(b>>3)&3, rateIndex=(c>>2)&3;
    if(bytes[pos]!==255 || (b&224)!==224 || (b&6)!==2 || ver===1 || rateIndex===3 || !(c>>4) || (c>>4)===15){
      if(seconds || ++pos>stop) break;
      continue;
    }
    const hz=[44100,48000,32000][rateIndex]/(ver===3?1:ver===2?2:4);
    const kbps=(ver===3?[0,32,40,48,56,64,80,96,112,128,160,192,224,256,320]:[0,8,16,24,32,40,48,56,64,80,96,112,128,144,160])[c>>4];
    const len=Math.floor((ver===3?144000:72000)*kbps/hz)+((c>>1)&1);
    if(pos+len>bytes.length) return 0;
    seconds+=(ver===3?1152:576)/hz;
    pos+=len;
  }
  return seconds;
}
// Check container boundaries without decoding packets or requiring a stream terminator.
function oggPages(bytes) {
  let payload=0;
  for(let pos=0;pos<bytes.length;) {
    if(pos+27>bytes.length || bytes.toString('latin1',pos,pos+4)!=='OggS' || bytes[pos+4]!==0) return false;
    const table=pos+27, start=table+bytes[pos+26];
    if(start>bytes.length) return false;
    pos=start;
    for(let i=table;i<start;i++) pos+=bytes[i];
    if(pos>bytes.length) return false;
    payload+=pos-start;
  }
  return payload>0;
}
function flacStream(bytes) {
  let pos=4, last=false;
  while(!last) {
    if(pos+4>bytes.length) return false;
    const type=bytes[pos]&127, size=bytes.readUIntBE(pos+1,3);
    if(type===127 || (pos===4 && (type!==0 || size!==34))) return false;
    last=!!(bytes[pos]&128);
    pos+=4+size;
  }
  return pos+8<=bytes.length && bytes[pos]===255 && (bytes[pos+1]&254)===248;
}
function m4aBoxes(bytes) {
  let media=false;
  for(let pos=0;pos<bytes.length;) {
    if(pos+8>bytes.length) return false;
    const type=bytes.toString('latin1',pos+4,pos+8);
    let size=bytes.readUInt32BE(pos), header=8;
    if(size===1) {
      if(pos+16>bytes.length) return false;
      header=16;
      size=Number(bytes.readBigUInt64BE(pos+8));
    } else if(!size) size=bytes.length-pos;
    if(size<header || pos+size>bytes.length || (type==='ftyp' && size<header+8)) return false;
    if(type==='mdat' && size>header) media=true;
    pos+=size;
  }
  return media;
}
export function audioInfo(bytes) {
  check(Buffer.isBuffer(bytes) && bytes.length>=64 && bytes.length<=limitBytes,'音频为空、损坏或大于 32 MiB');
  const head=bytes.toString('latin1',0,12);
  let ext, seconds=null;
  if(head.startsWith('RIFF') && head.endsWith('WAVE')) {ext='wav';seconds=wavDuration(bytes);}
  else if(head.startsWith('ID3') || bytes[0]===255 && (bytes[1]&224)===224) {ext='mp3';seconds=mp3Duration(bytes);}
  else if(head.startsWith('OggS') && oggPages(bytes)) ext='ogg';
  else if(head.startsWith('fLaC') && flacStream(bytes)) ext='flac';
  else if(head.slice(4,8)==='ftyp' && m4aBoxes(bytes)) ext='m4a';
  check(ext && seconds!==0,'返回内容不是可识别的音频，未保存。请确认输出使用 MP3、WAV、OGG、FLAC 或 M4A。');
  return {ext,seconds:seconds==null?null:Math.round(seconds*1000)/1000};
}
export function filePath(box,row) {
  check(row && idPattern.test(row.id) && Object.hasOwn(audioTypes,row.ext),'语音不存在');
  return join(box.assets,row.id+'.'+row.ext);
}
export function note(box,id) {
  check(idPattern.test(id),'语音编号无效');
  const item=box.db.prepare('SELECT * FROM notes WHERE id=?').get(id);
  check(item,'找不到这封语音');
  const {cache,...meta}=item;
  return {...meta,favorite:!!meta.favorite};
}
export function playable(box,id,reused=false) {
  const x=note(box,id),path=filePath(box,x);
  check(existsSync(path),'原始音频已从本机移走');
  return {id:x.id,title:x.title,provider:x.provider,model:x.model,seconds:x.seconds,reused,path,markdown:localLink(path)};
}
export function storeNote(box,bytes,{title,transcript='',folder='',favorite=false,provider='local',model='',scene='daily',cache=null,created=Date.now()}) {
  const {ext,seconds}=audioInfo(bytes);
  const id=randomUUID(), file=filePath(box,{id,ext});
  const text=field(transcript,12000,'文字稿',false,true);
  const label=field(title||'',96,'标题') || [...text.replace(/\s+/g,' ')].slice(0,26).join('') || '未命名语音';
  const group=field(folder,40,'分组');
  check(typeof favorite==='boolean','收藏选项无效');
  writeFileSync(file,bytes,{mode:0o600,flag:'wx'});
  try{
    box.db.prepare(`INSERT INTO notes(id,title,transcript,folder,favorite,created,provider,model,scene,ext,seconds,cache)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(id,label,text,group,+favorite,created,provider,model,scene,ext,seconds,cache);
  } catch(err) { try{unlinkSync(file);}catch{} throw err; }
  return note(box,id);
}
export function importAudio(box,bytes,meta={}) {
  allowed(meta,['title','transcript','folder','favorite']);
  const cache='import:'+digest(bytes);
  const found=box.db.prepare('SELECT id,ext FROM notes WHERE cache=?').get(cache);
  if(found && existsSync(filePath(box,found))) return {...note(box,found.id),reused:true};
  return storeNote(box,bytes,{...meta,cache});
}
export function editNote(box,params) {
  allowed(params,['id','title','folder','favorite','transcript','translation']);
  const {id,...patch}=params;
  const values=[];
  for(const [key,value] of Object.entries(patch)) {
    if(key==='favorite'){ check(typeof value==='boolean','收藏选项无效'); values.push(+value); }
    else values.push(field(value,{title:96,folder:40,transcript:12000,translation:24000}[key],key,key==='title',['transcript','translation'].includes(key)));
  }
  check(values.length && idPattern.test(id),'请提供语音编号和要更新的内容');
  const sets=Object.keys(patch).map(k=>k+'=?');
  if('transcript'in patch){
    // Imported recordings use the content hash of their bytes, independent of any annotations.
    // Only an actual change of the spoken text invalidates a synthesis key.
    sets.push("cache=CASE WHEN provider='local' OR transcript=? THEN cache ELSE NULL END");
    values.push(patch.transcript.trim());
    if(!('translation'in patch)){
      sets.push("translation=CASE WHEN transcript=? THEN translation ELSE '' END");
      values.push(patch.transcript.trim());
    }
  }
  box.db.prepare('UPDATE notes SET '+sets.join(',')+' WHERE id=?').run(...values,id);
  return note(box,id);
}
export function listNotes(box,{query='',folder,favorite=false,limit=100,offset=0}={}) {
  const term=field(query,160,'搜索词');
  check(Number.isInteger(limit)&&limit>0&&limit<=500 && Number.isSafeInteger(offset)&&offset>=0,'无效的分页范围');
  const sql=[],params=[];
  if(folder!=null){sql.push('folder=?');params.push(field(folder,40,'分组'));}
  if(favorite)sql.push('favorite=1');
  if(term){
    sql.push("instr(lower(title||char(10)||transcript||char(10)||translation||char(10)||folder||char(10)||provider||char(10)||model),lower(?))>0");
    params.push(term);
  }
  const where=sql.length?' WHERE '+sql.join(' AND '):'';
  const rows=box.db.prepare('SELECT id,title,folder,favorite,created,provider,model,scene,ext,seconds,transcript,translation FROM notes'+where+' ORDER BY created DESC,rowid DESC LIMIT ? OFFSET ?')
    .all(...params,limit,offset).map(x=>({...x,favorite:!!x.favorite}));
  const total=box.db.prepare('SELECT COUNT(*) AS n FROM notes'+where).get(...params).n;
  return {rows,total};
}
