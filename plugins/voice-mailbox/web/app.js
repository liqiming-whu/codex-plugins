const $=id=>document.getElementById(id);
const icons={
  wave:'M3 10v4M7 6v12M12 2v20M17 6v12M21 10v4',
  archive:'M4 8h16v13H4zM3 3h18v5H3zm6 10h6',
  star:'M12 2.5l3 6.1 6.8 1-4.9 4.8 1.2 6.8-6.1-3.3-6.1 3.3 1.2-6.8-4.9-4.8 6.8-1z',
  folder:'M3 19V5a1 1 0 011-1h5l2 3h9a1 1 0 011 1v11a1 1 0 01-1 1H4a1 1 0 01-1-1z',
  palette:'M22 12a10 10 0 10-10 10c4 0 1-5 4-6s6 0 6-4zM7 10h.5M10 7h.5M15 7h.5M17 10h.5',
  gear:'M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zm6 10h4v4h-4z',
  lock:'M5 10h14v11H5zm3 0V7a4 4 0 018 0v3m-4 5v2',
  menu:'M3 6h18M3 12h18M3 18h18',import:'M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5',
  plus:'M12 4v16M4 12h16',search:'M17 10.5a6.5 6.5 0 11-13 0 6.5 6.5 0 0113 0zM15.5 15.5L21 21',
  down:'M5 9l7 7 7-7',up:'M5 15l7-7 7 7',headphones:'M3 17v-5a9 9 0 0118 0v5M3 14h4v7H5a2 2 0 01-2-2zm18 0h-4v7h2a2 2 0 002-2z',
  download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  edit:'M15.5 4.5l4 4M4 20l4.5-1L21 6.5 17.5 3 5 15.5z',
  previous:'M6 5v14M19 5 9 12l10 7z',next:'M18 5v14M5 5l10 7-10 7z',
  play:'M7 4.8a.8.8 0 011.2-.7l11.3 7.2a.8.8 0 010 1.4L8.2 20a.8.8 0 01-1.2-.7z',
  pause:'M6 5h3v14H6zm9 0h3v14h-3z',
  back:'M4 9a9 9 0 118 12 9 9 0 01-8-5M4 4v5h5',
  forward:'M20 9a9 9 0 10-8 12 9 9 0 008-5m0-12v5h-5',
  repeat:'M3 10V8a2 2 0 012-2h15m-3-3 3 3-3 3M21 14v2a2 2 0 01-2 2H4m3-3-3 3 3 3',
  doc:'M5 3h10l4 4v14H5zm4 6h3m-3 4h6m-6 4h6',close:'M5 5l14 14M5 19 19 5',
};
function icon(id){
  const solid=['play','pause','previous','next'].includes(id);
  return `<svg viewBox="0 0 24 24" fill="${solid?'currentColor':'none'}" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="${solid?1.2:1.75}" aria-hidden="true"><path d="${icons[id]}"/>${['back','forward'].includes(id)?'<text x="12" y="15.8" fill="currentColor" stroke="none" font-size="8" font-weight="600" text-anchor="middle">15</text>':''}</svg>`;
}
document.querySelectorAll('[data-icon]').forEach(el=>el.insertAdjacentHTML('afterbegin',icon(el.dataset.icon)));
const esc=t=>String(t??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[x]);
const themes={pine:'松林',blue:'海盐',clay:'陶土',lilac:'藤花',dark:'夜幕'};
const fmt=n=>String(Math.floor(n)).padStart(2,'0');
const clock=s=>Number.isFinite(s)&&s>=0?fmt(s/60)+':'+fmt(s%60):'--:--';
const when=row=>new Date(row.created);
const month=row=>when(row).getFullYear()+' 年 '+(when(row).getMonth()+1)+' 月';
const time=row=>fmt(when(row).getHours())+':'+fmt(when(row).getMinutes());
const day=row=>fmt(when(row).getMonth()+1)+'/'+fmt(when(row).getDate());
const names={local:'本地导入'},scenes={daily:'日常',work:'工作',soft:'轻柔'};
const clean=t=>String(t).replace(/\[(?:whisper(?:s|ing)?|laugh(?:s|ing)?(?: softly| harder)?|starts laughing|sigh(?:s|ing)?|softly|quietly|shouts|loudly|slowly|drawn out|fast|rushed|angry|playful|playfully|tired|excited|happy|sad|nervous|afraid|surprised|curious|mischievously|sarcastic|crying|disgusted|sorrowful|frustrated|calm|annoyed|appalled|thoughtful|regretful|deadpan|flatly|cheerfully|resigned|chuckles|wheezing|snorts|exhales(?: sharply)?|inhales deeply|gasps|clears throat|gulps|swallows|stammers|hesitates|pause(?: [0-9.]+s)?|short pause|long pause)\]|\((?:laughs|chuckle|sighs|breath|inhale|exhale|gasps|humming|sniffs|coughs|clear-throat|pant|groans|snorts|burps|lip-smacking|hissing|emm|sneezes)\)/gi,'').trim();
let settings,rows=[],shown=[],current=null,view='all',toastTimer,showTags=false;
let token=location.hash.slice(1)||sessionStorage.getItem('session')||'';
if(token)sessionStorage.setItem('session',token);
history.replaceState(null,'','/');
function toast(text){
  clearTimeout(toastTimer);
  $('toast').textContent=text;
  $('toast').hidden=false;
  toastTimer=setTimeout(()=>$('toast').hidden=true,4200);
}
async function api(route,body,blob=false){
  const res=await fetch('/api/'+route,{
    headers:{'X-Mailbox-Session':token,'Content-Type':'application/json'},
    method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,
  }).catch(()=>{throw Error('本机连接已断开，请重新打开留声匣。')});
  if(blob && res.ok)return res.blob();
  const data=await res.json();
  if(!res.ok)throw Error(data.error||'请求未完成');
  return data;
}
const button=(id,fn)=>{$(id).onclick=async e=>{try{await fn(e);}catch(error){toast(error.message);}}};
function theme(id){
  document.documentElement.dataset.theme=id;
  $('themeName').textContent=themes[id];
}
theme('pine');
button('theme',async()=>{
  const th=Object.keys(themes),id=th[(th.indexOf(document.documentElement.dataset.theme)+1)%th.length];
  theme(id);await api('theme',{theme:id});settings.theme=id;
});
const selected=()=>rows.find(x=>x.id===current);
function sidebar(){
  const filters=[['all','全部语音','archive',rows.length],['starred','我的收藏','star',rows.filter(x=>x.favorite).length]];
  const groups=new Map();
  rows.forEach(x=>groups.set(x.folder,(groups.get(x.folder)||0)+1));
  const folders=[...groups.keys()].sort((a,b)=>a.localeCompare(b,'zh-CN'));
  const groupItems=folders.map(f=>['folder|'+f,f||'未分组','folder',groups.get(f)]);
  if(!groups.size)groupItems.push(['folder|','未分组','folder',0]);
  const markup=([v,label,glyph,n])=>`<button data-view="${esc(v)}" aria-current="${view===v}">${icon(glyph)}<span>${esc(label)}</span><small>${n}</small></button>`;
  $('views').innerHTML=filters.map(markup).join('');
  $('groups').innerHTML=groupItems.map(markup).join('');
  $('folderNames').innerHTML=folders.filter(Boolean).map(f=>`<option value="${esc(f)}"></option>`).join('');
}
const audio=$('audio');
function render(){
  const term=$('search').value.trim().toLocaleLowerCase();
  const source=$('filter').value;
  shown=rows.filter(x=>(view==='all'||view==='starred'&&x.favorite||view==='folder|'+x.folder) &&
    (!source||source===x.provider) && (!term||[x.title,x.transcript,x.translation,x.folder,x.model,names[x.provider]]
      .join(' ').toLocaleLowerCase().includes(term)));
  $('title').textContent=view==='all'?'全部语音':view==='starred'?'我的收藏':view.slice(7)||'未分组';
  $('count').textContent=shown.length;
  let m='';
  $('messages').innerHTML=shown.map(x=>{
    const label=month(x);
    const section=m===label?'':`<div class="month">${label}</div>`;
    m=label;
    const playing=current===x.id&&!audio.paused;
    return section+`<article class="message ${current===x.id?'selected':''}" data-id="${esc(x.id)}">
      <button class="msgPlay" aria-label="${playing?'暂停':'播放'} ${esc(x.title)}">${icon(playing?'pause':'play')}</button>
      <button class="msgMain">
        <span class="top"><strong>${esc(x.title)}</strong><time>${day(x)}　${time(x)}</time></span>
        <span class="excerpt">${esc(clean(x.transcript).slice(0,130)||x.model||'未添加文字稿')}</span>
        <span class="badges">${x.folder?`<span class="badge">${esc(x.folder)}</span>`:''}
        <span>${esc(names[x.provider]||x.provider)}</span><span>·</span><span>${clock(x.seconds)}</span></span>
      </button>
      <button class="starButton ${x.favorite?'faved':''}" aria-label="${x.favorite?'取消收藏':'收藏'}" aria-pressed="${x.favorite}">${icon('star')}</button>
    </article>`;
  }).join('')||`<div class="empty">${icon('wave')}<h2>${rows.length?'没有找到语音':'信箱还空着'}</h2><p>${rows.length?'换个分组或搜索词试试。':'可以导入一段录音，或合成第一条语音。'}</p></div>`;
  $('count').title='共 '+shown.length+' 条';
  $('previous').disabled=shown.length<2;
  $('next').disabled=shown.length<2;
}
function displaySide(open){$('side').classList.toggle('visible',open);$('shade').hidden=!open;}
const detail=open=>$('detail').classList.toggle('visible',open && matchMedia('(max-width:800px)').matches);
matchMedia('(max-width:800px)').addEventListener('change',()=>detail(false));
matchMedia('(max-width:1100px)').addEventListener('change',()=>displaySide(false));
button('menu',()=>displaySide(true));button('shade',()=>displaySide(false));
button('closeDetail',()=>detail(false));button('mini',()=>detail(true));
for(const id of ['views','groups'])button(id,e=>{
  const b=e.target.closest('[data-view]');
  if(!b)return;
  view=b.dataset.view;$('search').value='';$('filter').value='';$('messages').scrollTop=0;
  displaySide(false);sidebar();render();
});
$('search').oninput=render;$('filter').onchange=render;
button('messages',async e=>{
  const id=e.target.closest('article')?.dataset.id;
  if(!id)return;
  if(e.target.closest('.starButton'))return star(id);
  if(e.target.closest('.msgPlay')){
    if(id===current)return togglePlay();
    return select(id,true);
  }
  await select(id);detail(true);
});
async function star(id){
  const old=rows.find(x=>x.id===id);
  if(!old)return;
  const item=await api('edit',{id,favorite:!old.favorite});
  Object.assign(old,item);
  sidebar();render();renderTrack();
}
function renderTrack(){
  const x=selected();
  $('placeholder').hidden=!!x;
  for(const id of ['player','mini','edit','download'])$(id).hidden=!x;
  if(!x)return;
  $('trackTitle').textContent=$('miniName').textContent=x.title;
  $('meta').textContent=[names[x.provider]||x.provider,x.provider==='local'?'':scenes[x.scene],day(x)+' '+time(x)].filter(Boolean).join('  ·  ');
  $('star').classList.toggle('faved',x.favorite);
  $('star').setAttribute('aria-pressed',String(x.favorite));
  $('currentGroup').textContent=x.folder||'未分组';
  $('transcript').textContent=(showTags?x.transcript:clean(x.transcript))||'还没有文字稿，点右上角编辑即可添加。';
  $('translation').textContent=x.translation;
  $('translation').hidden=!x.translation;
  $('showTags').hidden=!x.transcript || clean(x.transcript)===x.transcript;
  $('showTags').textContent=showTags?'隐藏标签':'显示标签';
  $('translate').hidden=!x.transcript || !!x.translation;
  $('transcriptArea').hidden=$('toggleText').getAttribute('aria-expanded')==='false';
}

let blobURL,loadNumber=0,peaks=[],rate=1,decoder;
const canvas=$('waveform');
function draw() {
  const t=audio.currentTime, d=Number.isFinite(audio.duration)?audio.duration:selected()?.seconds;
  $('elapsed').textContent=clock(t);$('duration').textContent=clock(d);
  const progress=d?Math.min(1,t/d):0;
  $('seek').value=progress*1000;
  $('seek').setAttribute('aria-valuetext',clock(t)+' / '+clock(d));
  const width=canvas.clientWidth,height=canvas.clientHeight,scale=window.devicePixelRatio||1;
  if(!width || !height)return;
  canvas.width=Math.round(width*scale);canvas.height=Math.round(height*scale);
  const ctx=canvas.getContext('2d'),css=getComputedStyle(canvas);
  ctx.scale(scale,scale);
  const bars=Math.floor(width/5);
  for(let i=0;i<bars;i++){
    const amp=peaks.length?peaks[Math.floor(i*peaks.length/bars)]:0;
    const h=3+amp*(height-4);
    ctx.fillStyle=css.getPropertyValue(i/bars<progress?'--accent':'--muted');
    ctx.globalAlpha=i/bars<progress?1:.41;
    ctx.beginPath();ctx.roundRect(i*width/bars,(height-h)/2,3,h,1.5);ctx.fill();
  }
}
async function decodeWave(blob,n) {
  if(blob.size>16*1024*1024)return;
  try{
    decoder??=new AudioContext();
    const data=await decoder.decodeAudioData(await blob.arrayBuffer());
    if(n!==loadNumber)return;
    const pcm=data.getChannelData(0);
    let max=.0001;
    const raw=Array.from({length:180},(_,idx)=>{
      const start=Math.floor(idx*pcm.length/180),end=Math.floor((idx+1)*pcm.length/180);
      let peak=0;
      for(let i=start;i<end;i+=Math.max(1,Math.floor((end-start)/1800)))peak=Math.max(peak,Math.abs(pcm[i]));
      max=Math.max(max,peak);return peak;
    });
    peaks=raw.map(x=>Math.pow(x/max,.65));draw();
  }catch{ /* Browser can play more codecs than Web Audio can decode. */ }
}
async function select(id,play=false) {
  if(current===id && blobURL){if(play)await audio.play();return;}
  const n=++loadNumber;
  audio.pause();
  if(blobURL)URL.revokeObjectURL(blobURL);
  audio.removeAttribute('src');audio.load();
  blobURL=null;peaks=[];current=id;showTags=false;
  render();renderTrack();draw();
  if(!id)return;
  $('play').disabled=true;
  try {
    const blob=await api('audio/'+id,null,true);
    if(n!==loadNumber)return;
    blobURL=URL.createObjectURL(blob);
    audio.src=blobURL;audio.playbackRate=rate;
    decodeWave(blob,n);
    if(play)await audio.play();
  }finally{if(n===loadNumber)$('play').disabled=false;}
}
async function togglePlay(){
  if(!current)return;
  if(!blobURL)return select(current,true);
  if(!audio.paused)audio.pause();else await audio.play();
}
function step(dir) {
  if(!shown.length)return;
  const i=shown.findIndex(x=>x.id===current);
  return select(shown[i<0?0:(i+dir+shown.length)%shown.length].id,!audio.paused);
}
for(const name of ['loadedmetadata','timeupdate','durationchange','ended'])audio.addEventListener(name,draw);
for(const name of ['play','pause'])audio.addEventListener(name,()=>{
  $('play').innerHTML=icon(audio.paused?'play':'pause');
  $('play').setAttribute('aria-label',audio.paused?'播放':'暂停');
  render();
});
audio.onerror=()=>{if(blobURL)toast('浏览器无法播放此格式，可下载原文件。')};
new ResizeObserver(draw).observe(canvas);
new MutationObserver(draw).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
$('seek').oninput=e=>{if(Number.isFinite(audio.duration))audio.currentTime=audio.duration*Number(e.target.value)/1000;};
button('star',()=>star(current));
button('play',togglePlay);
button('back',()=>audio.currentTime=Math.max(0,audio.currentTime-15));
button('forward',()=>{if(Number.isFinite(audio.duration))audio.currentTime=Math.min(audio.duration,audio.currentTime+15)});
button('previous',()=>step(-1));button('next',()=>step(1));
button('rate',()=>{
  const speeds=[1,1.25,1.5,2,.75];rate=speeds[(speeds.indexOf(rate)+1)%speeds.length];
  audio.playbackRate=rate;$('rate').textContent=rate+'×';
});
button('loop',()=>{audio.loop=!audio.loop;$('loop').setAttribute('aria-pressed',String(audio.loop))});
button('download',()=>{
  if(!blobURL)return;
  const x=selected(),a=document.createElement('a');a.href=blobURL;
  a.download=x.title.replace(/[\\/:*?"<>|]/g,'-')+'.'+x.ext;
  a.click();
});
button('toggleText',()=>{
  $('toggleText').setAttribute('aria-expanded',String($('transcriptArea').hidden));renderTrack();
});
button('showTags',()=>{showTags=!showTags;renderTrack()});
async function reload(id=current){
  const all=[];
  for(let offset=0;;offset+=250){
    const p=await api('list',{limit:250,offset});
    all.push(...p.rows);
    if(!p.rows.length || all.length>=p.total)break;
  }
  rows=all;
  if(view.startsWith('folder|')&&!rows.some(x=>'folder|'+x.folder===view))view='all';
  sidebar();render();renderTrack();
  const next=rows.some(x=>x.id===id)?id:rows[0]?.id||null;
  if(next!==current)await select(next);
}
function adopt(config){
  settings=config;
  for(const p of config.providers)names[p.id]=p.name;
  const old=$('filter').value;
  $('filter').innerHTML='<option value="">全部来源</option>'+Object.entries(names).filter(([k])=>k!=='translator').map(([k,v])=>`<option value="${esc(k)}">${esc(v)}</option>`).join('');
  $('filter').value=old;
  theme(config.theme || 'pine');
}
document.addEventListener('keydown',e=>{
  if($('modal').open)return;
  if(e.key==='Escape'){detail(false);displaySide(false);}
  if(e.code==='Space' && e.target===document.body && current){e.preventDefault();togglePlay().catch(()=>toast('无法开始播放'));}
});
const form=$('form'),modal=$('modal');
const input=(key,label,value='',placeholder='',options='')=>`<label>${label}<input name="${key}" value="${esc(value)}" placeholder="${esc(placeholder)}" ${options}></label>`;
const area=(key,label,value='',placeholder='',attr='')=>`<label>${label}<textarea name="${key}" placeholder="${esc(placeholder)}" ${attr}>${esc(value)}</textarea></label>`;
const selectField=(key,label,options,current)=>`<label>${label}<select name="${key}">${Object.entries(options).map(([k,v])=>`<option value="${esc(k)}" ${current===k?'selected':''}>${esc(v)}</option>`).join('')}</select></label>`;
const checkbox=(key,label,selected=false)=>`<label class="checkbox"><input name="${key}" type="checkbox" ${selected?'checked':''}>${label}</label>`;
const hint=text=>`<p class="hint box">${text}</p>`;
const pair=(a,b)=>`<div class="row">${a}${b}</div>`;
let submitForm,busy=false;
function dialog(title,source,label,action){
  $('save').disabled=false;$('modalTitle').textContent=title;$('fields').innerHTML=source;
  $('error').hidden=true;$('save').textContent=label;submitForm=action;
  if(!modal.open)modal.showModal();
  $('fields').scrollTop=0;
}
function close(){if(!busy)modal.close();}
button('cancel',close);button('dismiss',close);
modal.oncancel=e=>{if(busy)e.preventDefault()};
modal.onclose=()=>{if(!modal.open)$('fields').replaceChildren()};
form.onsubmit=async e=>{
  e.preventDefault();
  if(busy)return;
  const data=new FormData(form),label=$('save').textContent;
  busy=true;$('error').hidden=true;$('save').textContent='处理中…';
  const enabled=[...form.elements].filter(x=>!x.disabled);
  enabled.forEach(x=>x.disabled=true);
  try{await submitForm(data);modal.close();}
  catch(err){$('error').textContent=err.message;$('error').hidden=false;}
  finally{busy=false;$('save').textContent=label;enabled.forEach(x=>x.disabled=false);}
};

const folderField=x=>input('folder','分组',x,'输入新组名或选择已有分组','list="folderNames" maxlength="40"');
function defaults(){return view.startsWith('folder|')?view.slice(7):''}
function resetFilters(){view='all';$('search').value='';$('filter').value='';$('messages').scrollTop=0;}
button('edit',()=>{
  const x=selected();
  dialog('编辑语音',input('title','标题',x.title,'','required maxlength="96"')+folderField(x.folder)
    +area('transcript','文字稿',x.transcript)+area('translation','译文',x.translation,'选填')
    +checkbox('favorite','收藏这条语音',x.favorite),'保存',async data=>{
    await api('edit',{id:x.id,title:data.get('title'),folder:data.get('folder'),favorite:data.has('favorite'),
      transcript:data.get('transcript'),translation:data.get('translation')});
    await reload();toast('修改已保存');
  });
});
button('import',()=>{
  dialog('导入录音',hint('支持 MP3、WAV、M4A、FLAC、OGG，单条最大 32 MiB。原文件不会移动或上传。')
    +'<label>选择本机音频<input type="file" name="file" accept="audio/*,.mp3,.wav,.m4a,.flac,.ogg" required></label>'
    +input('title','标题','','留空使用文件名','maxlength="96"')+folderField(defaults())
    +area('transcript','文字稿','','可选，方便以后按内容搜索')+checkbox('favorite','同时加入收藏',view==='starred'),'导入本机',async data=>{
    const file=data.get('file');
    if(!file?.size || file.size>32*1024*1024)throw Error('请选择 32 MiB 以内的音频');
    const bytes=await new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(Error('音频读取失败'));reader.readAsDataURL(file);
    });
    const item=await api('import',{bytes,note:{title:data.get('title')||file.name.replace(/\.[^.]+$/,'').slice(0,96),
      folder:data.get('folder'),transcript:data.get('transcript'),favorite:data.has('favorite')}});
    resetFilters();await reload(item.id);
    toast(item.reused?'此音频已在信箱中，未重复导入':'已导入本机');
  });
});
button('compose',async()=>{
  adopt(await api('settings'));
  const choices=Object.fromEntries(settings.providers.filter(x=>x.id!=='translator').map(x=>[x.id,x.name]));
  dialog('合成新语音',
    area('text','朗读内容','','只输入想读出来的文字','required rows="5" maxlength="4000"')
    +'<details id="cues"><summary>语气与停顿</summary><div></div></details>'
    +pair(selectField('provider','服务',choices,settings.active),selectField('scene','声音场景',scenes,'daily'))
    +'<p id="plan" class="hint box"></p>'
    +input('title','标题','','默认使用朗读内容的开头','maxlength="96"')
    +folderField(defaults())+checkbox('favorite','加入收藏',view==='starred')+checkbox('fresh','即使已有相同语音也重新合成（可能再次计费）'),
    '提交合成',async data=>{
      const result=await api('speak',{text:data.get('text'),title:data.get('title'),scene:data.get('scene'),
        provider:data.get('provider'),folder:data.get('folder'),favorite:data.has('favorite'),fresh:data.has('fresh')});
      resetFilters();await reload(result.id);
      toast(result.reused?'复用已有语音，未重新计费。标题和收藏沿用原记录。':'语音已存入信箱');
    });
  const update=()=>{
    const provider=settings.providers.find(x=>x.id===form.elements.provider.value);
    const cues=$('cues').querySelector('div');
    const groups=Array.isArray(provider.cues.groups)&&provider.cues.groups.length?provider.cues.groups:null;
    const buttonsHtml=groups?groups.map(g=>'<div class="cue-group"><span class="hint">'+esc(g.label)+'：</span>'+
      g.tags.map(t=>`<button type="button" data-tag="${esc(t)}">${esc(t)}</button>`).join('')+'</div>').join(''):
      provider.cues.samples.map(t=>`<button type="button" data-tag="${esc(t)}">${esc(t)}</button>`).join('');
    cues.innerHTML='<p class="hint">'+esc(provider.cues.note)+'</p>'+buttonsHtml;
    cues.onclick=e=>{
      const t=e.target.closest('button')?.dataset.tag;
      if(!t)return;
      const area=form.elements.text;
      area.setRangeText(t,area.selectionStart,area.selectionEnd,'end');area.focus();
    };
    const v=provider.values;
    const missingKey=!provider.keySource && !['custom','compatible'].includes(provider.id);
    const voice=v[form.elements.scene.value]||v.daily;
    const missing=missingKey?'服务密钥':('endpoint'in v && !v.endpoint)?'接口地址':!v.model&&provider.id!=='custom'?'模型':!voice&&provider.id!=='custom'?'音色 ID':'';
    $('plan').textContent=missing?'请先到语音设置填写'+missing+'。':
      `${provider.name} · ${v.model||'自定义模型'}。仅将朗读内容和合成参数发给该服务，可能计费。${form.elements.scene.value!=='daily'&&!v[form.elements.scene.value]?'该场景沿用日常音色。':''}`;
    $('save').disabled=!!missing;
    if(provider.id==='elevenlabs' && settings.routing.preferOfficial){
      $('plan').textContent+=' 聊天中优先官方插件至 '+settings.routing.officialThrough+'。在这里点击合成会直接调用 API。';
    }
  };
  form.elements.provider.onchange=update;form.elements.scene.onchange=update;update();
});
button('translate',async()=>{
  const x=selected();
  adopt(await api('settings'));
  const cfg=settings.providers.find(p=>p.id==='translator').values;
  if(!cfg.endpoint || !cfg.model){settingsForm('translator');return;}
  dialog('翻译这条语音',hint('只会发送这条语音的文字稿和固定译名。翻译服务可能计费，已有相同译文时会直接复用。')
    +`<p>${esc(new URL(cfg.endpoint).host)} · ${esc(cfg.model)}</p><p class="hint">${esc(x.transcript.slice(0,200))}</p>`,
    '翻译成中文',async()=>{
      await api('translate',{id:x.id});$('toggleText').setAttribute('aria-expanded','true');await reload();toast('译文已保存');
    });
});
function settingsForm(id){
  const p=settings.providers.find(x=>x.id===id),v=p.values;
  const trans=id==='translator';
  let html=selectField('id','编辑服务',Object.fromEntries(settings.providers.map(x=>[x.id,x.name+(x.id===settings.active?' · 默认':'')])),id);
  if('region'in v)html+=selectField('region','区域',id==='qwen'?{cn:'北京',intl:'新加坡'}:{cn:'中国大陆',intl:'国际站'},v.region);
  if(id==='qwen') html+=input('workspace','百炼业务空间 ID',v.workspace,'可选，留空使用 DashScope 公共地址');
  if('endpoint'in v) html+=input('endpoint',trans?'Chat Completions 完整地址':'完整接口地址',v.endpoint,trans?'https://…/v1/chat/completions':'http://127.0.0.1:…/v1/audio/speech')
    +'<p class="hint">仅使用你信任的服务。更换地址或区域会移除旧加密密钥，环境变量仍按服务名生效。</p>';
  html+=input('model','模型标识',v.model,'输入服务支持的模型',id==='elevenlabs'?'list="models"':'');
  if(id==='elevenlabs')html+='<datalist id="models"><option>eleven_v4_turbo</option><option>eleven_v4</option><option>eleven_v3</option><option>eleven_multilingual_v2</option><option>eleven_flash_v2_5</option></datalist>'
    +'<p class="hint">V4 Turbo 使用实时接口，普通 V4 使用标准合成接口。失败不会自动切换。</p>';
  if(trans)html+=area('glossary','固定译名',v.glossary,'每行填写 原名=译名');
  else html+=input('daily','日常音色 ID',v.daily,'从服务商复制音色 ID')
    +pair(input('work','工作音色 ID',v.work,'留空沿用日常'),input('soft','轻柔音色 ID',v.soft,'留空沿用日常'));
  if(id==='custom')html+=pair(selectField('method','请求方法',{POST:'POST',GET:'GET'},v.method),
    input('header','密钥请求头',v.header))
    +area('body','参数模板 / JSON',v.body)
    +hint('模板使用 $text、$voice、$model 作为参数值。GET 参数会进入 URL 和访问日志，不建议传敏感文字。请勿把密钥填进模板。Authorization 默认添加 Bearer。')
    +pair(selectField('result','音频返回方式',{binary:'音频文件',url:'JSON 地址',base64:'JSON Base64',hex:'JSON 十六进制'},v.result),input('path','JSON 字段路径',v.path,'如 data.audio'));
  const state=p.keySource==='windows'?'使用 Windows 加密保存的密钥':p.keySource==='environment'?'使用环境变量':'尚未配置密钥';
  html+=hint(state+'。可用环境变量 '+esc(p.env)+'。'+(settings.canStoreKey?'只在当前 Windows 账户下加密保存。':'请在启动 Codex 前配置环境变量。'));
  if(settings.canStoreKey) html+=input('key','API 密钥','','留空保留现有密钥','type="password" autocomplete="new-password"')
    +(p.keySource==='windows'?checkbox('clearKey','清除本机加密密钥'):'');
  if(id==='elevenlabs')html+=input('officialThrough','聊天优先官方插件至（含当天）',settings.routing.officialThrough,'','type="date"')
    +'<p class="hint">使用本机日期。留空或到期后优先直连。仅在聊天中选择合成方式，不会定时发请求，也不检测实际折扣。</p>';
  if(!trans)html+=checkbox('select','设为默认合成服务',id===settings.active);
  dialog('语音设置',html,'保存设置',async data=>{
    const values=Object.fromEntries(Object.keys(v).map(k=>[k,data.get(k)]));
    const config=await api('settings',{id,values,key:data.get('key')?.trim()||'',clearKey:data.has('clearKey'),select:data.has('select'),
      officialThrough:id==='elevenlabs'?data.get('officialThrough'):undefined});
    adopt(config);toast('设置已保存到本机');
  });
  form.elements.id.onchange=e=>settingsForm(e.target.value);
}
button('settings',async()=>{
  displaySide(false);
  adopt(await api('settings'));
  settingsForm(settings.active);
});
(async()=>{
  try{
    adopt(await api('settings'));await reload();
    setInterval(()=>api('ping').catch(()=>{}),120000);
    document.addEventListener('visibilitychange',()=>{
      if(!document.hidden&&!modal.open) reload().catch(e=>toast(e.message));
    });
  }catch(e){$('messages').textContent=e.message;}
})();
