import { argumentsToPatch, defaults } from './settings.mjs';
import { openStore, readSettings, atomic, changeSettings, readSamples, claim } from './store.mjs';
import { snapshot } from './snapshot.mjs';
import { collectJobs } from './collect.mjs';

const help = `环境上下文 · 用法 node cli.mjs <操作>
  status   预览自动追加的内容，仅使用本地数据
  refresh  立即刷新启用的数据并预览。天气已开启时会联网
  config   显示选项，隐藏未公开的城市
  set      一次修改若干项，使用 键=值，开关用 on 或 off

  mode=smart|every|once|manual|off    自动节流、每轮、每会话一次、仅手动、关闭
  intervalMinutes=15                  智能模式的最长更新间隔，5 到 180 分钟
  coldWaitMs=2800                     暂无可用读数时等待的毫秒数，0 到 3000
  language=zh|en                      快照语言
  city=城市名 weather=on              按指定城市查询天气，默认关闭
  provider=auto|open-meteo|met-norway|wttr.in
  weatherMinutes=30                   天气刷新间隔，5 到 180 分钟
  可选开关  ${Object.keys(defaults).filter(k => typeof defaults[k] === 'boolean').join(' ')}
  例  node cli.mjs set mode=smart intervalMinutes=30 timezone=on
  例  node cli.mjs set "city=Hong Kong" weather=on location=off
  例  node cli.mjs set weather=off city=`;

async function main([cmd = 'status', ...args]) {
  if (['help', '--help', '-h'].includes(cmd)) { console.log(help); return; }
  if (!['status','config','refresh','set'].includes(cmd) || (args.length && cmd !== 'set')) throw Error('用法错误，请查看 help');
  const patch = cmd === 'set' ? argumentsToPatch(args) : null;
  const db = openStore();
  try {
    const s = patch ? changeSettings(db, patch) : readSettings(db);
    if (cmd === 'config') {
      console.log(JSON.stringify({ ...s, city: s.location || !s.city ? s.city : '(已隐藏)' }, null, 2));
      return;
    }
    console.log('自动追加模式 ' + s.mode + (s.mode === 'smart' ? ' · '+s.intervalMinutes+' 分钟' : ''));
    if (s.mode === 'off') return;
    if (cmd === 'refresh') {
      const token = atomic(db, () => claim(db, readSettings(db), Date.now(), true));
      await collectJobs(db, token);
    }
    atomic(db, () => {
      const active = readSettings(db), now = Date.now();
      if (active.mode === 'off') return;
      const samples = readSamples(db, active, now);
      const { text } = snapshot(active, samples, now);
      console.log(text || '暂无可显示项目');
      if (active.battery && !Number.isFinite(samples.system?.value?.percentage)) console.log('电量暂无读数');
      if (active.weather && samples.weather?.value?.source) console.log('天气来源 ' + samples.weather.value.source);
      if (cmd === 'set' && (active.weather || active.battery || active.device)) console.log('已保存。可用 refresh 立即采集。');
    });
  } finally { db.close(); }
}
main(process.argv.slice(2)).catch(err => {
  console.error('环境上下文 ' + err.message);
  process.exitCode = 1;
});
