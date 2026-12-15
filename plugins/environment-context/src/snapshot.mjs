import { hash, minute } from './store.mjs';
import { sanitizeInline, useWeather } from './settings.mjs';
const power = {
  full: ['已充满','full'], ac_power: ['外接电源','on AC'],
  charging: ['充电中','charging'], discharging: ['放电中','discharging'],
  partially_charged: ['未充满','partly charged'],
  plugged_not_charging: ['已接电未充电','plugged in, not charging'],
};
const pad = n => String(n).padStart(2,'0');
const hm = d => pad(d.getHours()) + ':' + pad(d.getMinutes());
const date = d => [d.getFullYear(), pad(d.getMonth()+1), pad(d.getDate())].join('-');
const clean = v => sanitizeInline(v, 64).replace(/[^\p{L}\p{M}\p{N} .,_()+/'’·-]/gu, ' ').trim();
const num = n => Math.round(n * 10) / 10;

export function snapshot(s, samples, now) {
  const d = new Date(now), en = s.language === 'en';
  const tr = (cn, eng) => en ? eng : cn;
  const segments = [], clock = [];
  if (s.time) clock.push(date(d), hm(d));
  if (s.weekday) clock.push(en ? ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d.getDay()] : '周'+'日一二三四五六'[d.getDay()]);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (s.timezone) clock.push(tz);
  if (clock.length) segments.push(clock.join(' '));
  const digest = { settings: hash(JSON.stringify(s)), day: date(d), zone: tz, offset: d.getTimezoneOffset() };
  const system = samples.system?.value;
  if (s.battery) {
    const pct = system?.percentage;
    if (Number.isInteger(pct) && pct >= 0 && pct <= 100) {
      const state = s.charging && Object.hasOwn(power, system.power) ? system.power : null;
      const suffix = state ? ' ' + power[state][Number(en)] : '';
      segments.push(tr('电量 ', 'battery ') + pct + '%' + suffix);
      digest.pct = pct;
      digest.power = state;
    }
  }
  if (s.device && system) {
    const device = [s.deviceName && system.name, system.model, system.platform].filter(Boolean).map(clean).join(' / ');
    if (device) { segments.push(tr('设备 ', 'device ') + device); digest.device = hash(device); }
  }
  if (s.location && s.city) segments.push(tr('城市 ', 'city ') + clean(s.city));
  if (useWeather(s)) {
    const item = samples.weather, w = item?.value;
    const fields = [], keys = [];
    if (s.condition && w?.condition) {
      digest.condition = clean(w.condition);
      fields.push(digest.condition);
    }
    for (const [key, label, unit] of [
      ['temperature', '', '°C'], ['feelsLike', tr('体感','feels '), '°C'],
      ['humidity', tr('湿度','RH '), '%'], ['wind', tr('风','wind '), ' km/h'],
    ]) {
      const n = key === 'wind' ? w?.windSpeed : w?.[key];
      if (!s[key] || !Number.isFinite(n)) continue;
      keys.push(key);
      digest[key] = num(n);
      fields.push(label + num(n) + unit + (key === 'wind' && w.windDirection ? ' '+clean(w.windDirection) : ''));
    }
    digest.metrics = keys.join(',');
    if (fields.length) {
      const sample = new Date(item.sampled);
      const when = s.time ? (date(sample) !== date(d) ? date(sample)+' ' : '') + hm(sample) + ' ' : '';
      const flag = item.stale ? tr('旧缓存 ', 'stale ') : '';
      segments.push(tr('天气 ', 'weather ') + flag + when + fields.join(' '));
      digest.stale = item.stale;
    } else segments.push(tr('天气暂无数据', 'weather unavailable'));
  }
  const header = tr('【环境快照·以最近一次为准】', '[Environment snapshot, latest supersedes earlier readings] ');
  return { text: segments.length ? header+segments.join(' · ') : '', digest };
}

export function shouldSend(s, prev, next, now) {
  if (!prev) return true;
  if (s.mode === 'every') return true;
  const old = JSON.parse(prev.digest);
  if (old.settings !== next.settings) return true;
  if (s.mode === 'once') return false;
  if (now < prev.sent || now - prev.sent >= s.intervalMinutes * minute) return true;
  const thresholds = { pct: Math.min(old.pct, next.pct) <= 20 ? 3 : 5, temperature: 1, feelsLike: 2, humidity: 10, wind: 10 };
  for (const key of new Set([...Object.keys(old),...Object.keys(next)])) {
    if (old[key] === next[key]) continue;
    if (Object.hasOwn(thresholds, key) && Number.isFinite(old[key]) && Number.isFinite(next[key])) {
      if (key === 'pct' && (old.pct <= 20) !== (next.pct <= 20)) return true;
      if (Math.abs(old[key]-next[key]) < thresholds[key]) continue;
    }
    return true;
  }
  return false;
}
