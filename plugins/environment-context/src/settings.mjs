export const defaults = Object.freeze({
  mode: 'smart', intervalMinutes: 15, language: 'zh', coldWaitMs: 2800,
  time: true, weekday: true, timezone: false,
  battery: true, charging: true, device: false, deviceName: false,
  weather: false, city: '', location: false, provider: 'auto', weatherMinutes: 30,
  condition: true, temperature: true, feelsLike: true, humidity: true, wind: true,
});
const choices = {
  mode: ['smart', 'every', 'once', 'manual', 'off'],
  language: ['zh', 'en'],
  provider: ['auto', 'open-meteo', 'met-norway', 'wttr.in'],
};
export const isPlainObject = v => !!v && typeof v === 'object' && !Array.isArray(v);
export const sanitizeInline = (value, max = 100) => String(value ?? '')
  .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>]+/gu, ' ').replace(/\s+/gu, ' ').trim().slice(0, max);

export function validate(input) {
  if (!isPlainObject(input)) throw Error('设置无效');
  const result = { ...defaults };
  for (const [key, value] of Object.entries(input)) {
    if (!Object.hasOwn(defaults, key)) throw Error('设置项不存在，请查看 help');
    let ok = typeof value === typeof defaults[key];
    if (Object.hasOwn(choices, key)) ok = choices[key].includes(value);
    if (typeof defaults[key] === 'number') ok = Number.isSafeInteger(value) && value >= 5 && value <= 180;
    if (key === 'coldWaitMs') ok = Number.isSafeInteger(value) && value >= 0 && value <= 3000;
    if (key === 'city') ok = ok && (value === '' ||
      (value.length <= 80 && value.trim() === value && /^[\p{L}\p{M}\p{N} .,·'’()-]+$/u.test(value) && /\p{L}/u.test(value)));
    if (!ok) throw Error(`设置项 ${key} 的值无效`);
    result[key] = value;
  }
  if (result.weather && !result.city) throw Error('请先指定城市，或同时设置 city 和 weather');
  return result;
}

export function argumentsToPatch(args) {
  if (!args.length) throw Error('缺少设置项，请查看 help');
  const patch = Object.create(null);
  for (const arg of args) {
    const index = arg.indexOf('=');
    const key = arg.slice(0, index), raw = arg.slice(index + 1);
    if (index < 1 || !Object.hasOwn(defaults, key) || Object.hasOwn(patch, key)) throw Error('设置项重复或无效，请查看 help');
    if (typeof defaults[key] === 'boolean') {
      if (!['on', 'off', 'true', 'false'].includes(raw)) throw Error(`${key} 只接受 on 或 off`);
      patch[key] = raw === 'on' || raw === 'true';
    } else if (typeof defaults[key] === 'number') {
      if (!/^\d{1,4}$/.test(raw)) throw Error('请输入非负整数');
      patch[key] = Number(raw);
    } else patch[key] = raw;
  }
  return patch;
}

export const useWeather = s => s.weather && (s.condition || s.temperature || s.feelsLike || s.humidity || s.wind);
export const useSystem = s => s.battery || s.device;
