import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { openStore, readSettings, readSamples, atomic, changeSettings, minute, claim, complete } from '../plugins/environment-context/src/store.mjs';
import { submit, submitWithWarmup } from '../plugins/environment-context/src/submit.mjs';
import { collectJobs } from '../plugins/environment-context/src/collect.mjs';
import { argumentsToPatch, defaults, validate } from '../plugins/environment-context/src/settings.mjs';
import { snapshot } from '../plugins/environment-context/src/snapshot.mjs';
import { parsePmset, parseSystemJson, classifyLinuxBatteryStatus } from '../plugins/environment-context/src/system.mjs';
import { fetchWeather, geocodeCity, createFetchRequestJson } from '../plugins/environment-context/src/weather.mjs';

function fixture(t, patch = {}) {
  const root = mkdtempSync(join(tmpdir(), 'codex env '));
  const dir = join(root, 'environment-context');
  const db = openStore(dir);
  const file = join(dir, 'local.sqlite');
  t.after(() => { db.close(); unlinkSync(file); rmdirSync(dir); rmdirSync(root); });
  const s = changeSettings(db, { battery:false, ...patch });
  return {root, file, db, s};
}
const start = new Date(2026, 5, 4, 12, 10).getTime();
const event = (turn = 1, session = 'thread') => ({
  hook_event_name:'UserPromptSubmit', session_id:session, turn_id:'t'+turn, prompt:'DO_NOT_STORE_PRIVATE_PROMPT',
});
const deliver = (db, turn, now = start, session) => submit(db, event(turn,session), now, () => {}).hookSpecificOutput?.additionalContext ?? '';
function sensor(db, key, data, time=start) {
  const token = atomic(db, () => claim(db, readSettings(db), time, true));
  assert.ok(complete(db, key, token, data, time));
}

test('UserPromptSubmit only, same session clock stays quiet for 15 minutes, other sessions isolated',t=>{
  const {db}=fixture(t);
  for(const e of [null,{}, {...event(),hook_event_name:'PreToolUse'}, {...event(),turn_id:''}, {...event(),session_id:null}])
    assert.deepEqual(submit(db,e),{});
  assert.match(deliver(db,1),/2026-06-04 12:10 周四/);
  assert.equal(deliver(db,2,start+minute),'');
  assert.ok(deliver(db,1,start+minute,'other'));
  assert.equal(deliver(db,3,start+15*minute-1),'');
  assert.ok(deliver(db,4,start+15*minute));
  assert.equal(deliver(db,1,start+60*minute),'');
});
test('repeated turn is idempotent even with every or settings changed',t=>{
  const {db}=fixture(t,{mode:'every'});
  assert.ok(deliver(db,1)); assert.ok(deliver(db,2));
  changeSettings(db,{language:'en'}); assert.equal(deliver(db,2),'');
  assert.match(deliver(db,3),/Thu/);
  assert.equal(deliver(db,1),'');
});
test('local midnight and clock corrections trigger refresh',t=>{
  const {db}=fixture(t);
  const midnight = new Date(2026,5,5,0,0).getTime();
  assert.ok(deliver(db,1,midnight-1));
  assert.ok(deliver(db,2,midnight));
  assert.ok(deliver(db,3,midnight-2000));
});
test('once, manual and off modes limit work and invalid stored settings fail closed',async t=>{
  const {db}=fixture(t,{mode:'once'});
  assert.ok(deliver(db,1)); assert.equal(deliver(db,2,start+60*minute),'');
  changeSettings(db,{mode:'manual',battery:true});
  let scheduled=false;
  assert.deepEqual(await submitWithWarmup(db,event(3),()=>{scheduled=true}),{});
  assert.equal(scheduled,false);
  assert.ok(atomic(db,()=>claim(db,readSettings(db),start,true)));
  changeSettings(db,{mode:'off'});
  assert.equal(deliver(db,4),'');
  assert.equal(atomic(db,()=>claim(db,readSettings(db),start,true)),null);
  assert.equal(db.prepare('SELECT count(*) AS n FROM sensors').get().n,0);
  db.exec("UPDATE settings SET value='null'");
  assert.throws(()=>readSettings(db));
});
test('no prompt, transcript, raw identifiers or working directory in extension database',t=>{
  const {db,file}=fixture(t);
  const e={...event('SECRET_TURN','SECRET_SESSION'),cwd:'SECRET_CWD',transcript_path:'SECRET_LOG'};
  submit(db,e,start);
  const data=readFileSync(file).toString();
  for(const v of [e.prompt,e.turn_id,e.session_id,e.cwd,e.transcript_path]) assert.ok(!data.includes(v));
});
test('no network by default and empty fields contribute nothing',t=>{
  const {db,s}=fixture(t,{time:false,weekday:false});
  assert.equal(atomic(db,()=>claim(db,s,start)),null);
  assert.equal(deliver(db,1),'');
  assert.equal(defaults.weather,false);assert.equal(defaults.location,false);assert.equal(defaults.device,false);
});
test('conditional settings validated before commit',t=>{
  const {db}=fixture(t);
  for (const patch of [{device:1},{city:'Bad\nTag'}, {provider:'example.org'}, {weather:true}, {mode:'evil'},
    {unknown:1},{intervalMinutes:4},{weatherMinutes:181},{coldWaitMs:3001}, JSON.parse('{"__proto__":{}}')])
    assert.throws(()=>changeSettings(db,patch));
  assert.throws(()=>argumentsToPatch(['weather=ON']));
  assert.throws(()=>argumentsToPatch(['mode=every','mode=smart']));
  const values=argumentsToPatch(['weather=on','city=St. Louis','battery=off','weatherMinutes=60','coldWaitMs=0']);
  assert.equal(validate(values).city,'St. Louis');
  assert.equal(readSettings(db).weather,false);
});
test('battery changes are compared with last sent sample, low-battery crossing and power transitions are immediate',t=>{
  const {db}=fixture(t,{battery:true});
  let i=0;
  function step(percentage,power='discharging'){
    const now=start+ ++i;
    sensor(db,'system',{percentage,power},now);
    return deliver(db,i,now);
  }
  assert.match(step(30),/30% 放电中/);
  assert.equal(step(27),'');
  assert.match(step(25),/25%/);
  assert.equal(step(21),'');
  assert.match(step(21,'ac_power'),/外接电源/);
  assert.match(step(20,'ac_power'),/20%/);
  assert.equal(step(18,'ac_power'),'');
  assert.match(step(17,'ac_power'),/17%/);
  sensor(db,'system',null,start+10);
  assert.doesNotMatch(deliver(db,10,start+10),/%/);
});
test('weather expiration, failure and device TTL do not become fresh after repeated reads',t=>{
  const {db,s}=fixture(t,{weather:true,city:'Oslo',weatherMinutes:10});
  sensor(db,'weather',{temperature:5.1,condition:'晴'});
  assert.match(deliver(db,1),/晴 5.1°C/);
  sensor(db,'weather',null,start+minute);
  assert.match(deliver(db,2,start+minute),/旧缓存/);
  assert.equal(readSamples(db,s,start-1).weather,undefined);
  assert.match(deliver(db,3,start+20*minute),/暂无数据/);
  changeSettings(db,{battery:true,weather:false});
  sensor(db,'system',{percentage:33});
  assert.equal(readSamples(db,s,start+3*minute).system,undefined);
});
test('geocoding and weather providers never inject remote prose, city, device or disabled fields',async t=>{
  const {db,s}=fixture(t,{weather:true,city:'Secret City',humidity:false,charging:false,battery:true});
  const token=atomic(db,()=>claim(db,s,Date.now()));
  const urls=[];
  await collectJobs(db,token,{
    request:async url=>{
      urls.push(url.hostname);
      if(url.hostname.startsWith('geocoding-')) return {results:[{name:'INJECT',country:'INJECT',latitude:1,longitude:1}]};
      return {current:{weather_code:0,temperature_2m:23.4,relative_humidity_2m:48,comment:'INJECT'}};
    },
    system:async()=>({battery:{percentage:42,state:'charging'},device:{model:'HIDDEN',name:'HIDDEN'}}),
  });
  assert.deepEqual(urls,['geocoding-api.open-meteo.com','api.open-meteo.com']);
  const text=deliver(db,1,Date.now());
  assert.match(text,/23.4°C/);assert.match(text,/42%/);
  assert.doesNotMatch(text,/INJECT|HIDDEN|Secret|48%|充电|纬度/);
  assert.deepEqual(readSamples(db,s,Date.now()).system.value,{percentage:42});
  assert.equal(readSamples(db,s,Date.now()).weather.value.humidity,undefined);
  changeSettings(db,{location:true});
  assert.match(deliver(db,2,Date.now()),/Secret City/);
});
test('smart weather change ignores small drifts and reacts at one degree',t=>{
  const {db}=fixture(t,{city:'Paris',weather:true});
  const step=(i,temp,condition='雨')=>{
    sensor(db,'weather',{temperature:temp,condition},start+i);
    return deliver(db,i,start+i);
  };
  assert.ok(step(1,20));assert.equal(step(2,20.9),'');assert.ok(step(3,21));
  assert.ok(step(4,21,'晴'));
});
test('old requests cannot populate cache after switching cities or language',async t=>{
  const {db,s}=fixture(t,{city:'Rome',weather:true});
  const first=atomic(db,()=>claim(db,s,start));
  assert.equal(atomic(db,()=>claim(db,s,start+100)),null);
  const recent=atomic(db,()=>claim(db,s,start+120,true));
  assert.equal(complete(db,'weather',first,{temperature:44},start),false);
  const calls=[];
  await collectJobs(db,recent,{request:async url=>{
    calls.push(url.hostname);changeSettings(db,{city:'Bonn'});
    return {results:[{latitude:2,longitude:1}]};
  }});
  assert.equal(calls.length,1);
  assert.equal(readSamples(db,readSettings(db),Date.now()).weather,undefined);
});
test('Windows AC, macOS not charging and Linux states are distinct',()=>{
  assert.equal(parseSystemJson('{"battery":{"percentage":80,"status":2}}').battery.state,'ac_power');
  assert.equal(parseSystemJson('{"battery":{"percentage":101,"status":6}}').battery,null);
  assert.equal(parsePmset('InternalBattery-0 80%; not charging;').state,'plugged_not_charging');
  assert.equal(classifyLinuxBatteryStatus('Not charging').charging,false);
});
test('provider fallback is ordered, external text ignored and response size limited',async()=>{
  const calls=[];
  const w=await fetchWeather('auto',{latitude:20,longitude:30},'zh',async url=>{
    calls.push(url.hostname);
    if(url.hostname!=='wttr.in') throw Error('offline');
    return {current_condition:[{weatherCode:113,temp_C:3,weatherDesc:[{value:'INJECT'}]}]};
  });
  assert.equal(w.condition,'晴');assert.deepEqual(calls,['api.open-meteo.com','api.met.no','wttr.in']);
  await assert.rejects(geocodeCity('Paris','zh',async()=>({results:[{latitude:100,longitude:20}]})));
  const read=createFetchRequestJson(async()=>new Response('{"value":1}'),5);
  await assert.rejects(read(new URL('https://example.invalid')),/large/);
});
test('bounded cold refresh and de-duplicated warm reads',async t=>{
  const {db}=fixture(t,{battery:true,coldWaitMs:500});
  let jobs=0;
  const schedule=token=>{jobs++;setTimeout(()=>complete(db,'system',token,{percentage:73},Date.now()),10)};
  const first=await submitWithWarmup(db,event(1),schedule);
  assert.match(first.hookSpecificOutput.additionalContext,/73%/);
  assert.deepEqual(await submitWithWarmup(db,event(2),schedule),{});
  assert.equal(jobs,1);
  changeSettings(db,{coldWaitMs:25,device:true});
  const startWait=performance.now();
  const partial=await submitWithWarmup(db,event(3),()=>{});
  assert.ok(performance.now()-startWait<1000);
  assert.ok(partial.hookSpecificOutput);
});
const hook=fileURLToPath(new URL('../plugins/environment-context/hooks/submit.mjs',import.meta.url));
test('corrupt input or config returns clean JSON and exit zero',t=>{
  const {root,db}=fixture(t);
  db.exec("UPDATE settings SET value='{'");
  for(const input of ['', 'invalid', JSON.stringify(event()), 'x'.repeat(1048577)]) {
    const output=execFileSync(process.execPath,[hook],{input,encoding:'utf8',env:{...process.env,CODEX_HOME:root},timeout:5000,windowsHide:true});
    assert.deepEqual(JSON.parse(output),{});
  }
});
test('concurrent same-turn submissions contribute exactly once',async t=>{
  const {root}=fixture(t,{mode:'every'});
  const responses=await Promise.all(Array.from({length:8},async()=>{
    const p=spawn(process.execPath,[hook],{windowsHide:true,env:{...process.env,CODEX_HOME:root}});
    p.stdin.end(JSON.stringify(event()));
    let text='';p.stdout.on('data',b=>text+=b);
    const [code]=await once(p,'close');assert.equal(code,0);
    return JSON.parse(text);
  }));
  assert.equal(responses.filter(x=>x.hookSpecificOutput).length,1);
});
