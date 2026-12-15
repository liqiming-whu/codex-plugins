import { collectSystemInfo } from './system.mjs';
import { createFetchRequestJson, fetchWeather, geocodeCity } from './weather.mjs';
import { complete, pending, readSettings } from './store.mjs';
import { sanitizeInline } from './settings.mjs';

// Store only enabled fields. The only network strings reaching the model are
// locally translated weather codes and compass directions, never provider prose.
async function sampleSystem(s, collect) {
  const raw = await collect(s).catch(err => err.partialSystem ?? null);
  if (!raw) return null;
  const result = {};
  if (s.battery && raw.battery) {
    result.percentage = raw.battery.percentage;
    if (s.charging) result.power = raw.battery.state;
  }
  if (s.device && raw.device) {
    for (const key of s.deviceName ? ['name', 'model', 'platform'] : ['model', 'platform']) {
      const value = sanitizeInline(raw.device[key], 64);
      if (value) result[key] = value;
    }
  }
  return result;
}

async function sampleWeather(db, token, s, request) {
  const guarded = (url, options) => {
    if (!pending(db, 'weather', token)) {
      throw Object.assign(Error('refresh cancelled'), { code: 'REFRESH_CANCELLED' });
    }
    return request(url, options);
  };
  const location = await geocodeCity(s.city, s.language, guarded);
  const w = await fetchWeather(s.provider, location, s.language, guarded);
  const result = { source: w.source };
  for (const key of ['temperature','feelsLike','humidity','condition']) {
    if (s[key]) result[key] = w[key];
  }
  if (s.wind) { result.windSpeed = w.windSpeed; result.windDirection = w.windDirection; }
  return result;
}

export async function collectJobs(db, token, deps = {}) {
  if (!token) return;
  const s = readSettings(db);
  await Promise.all(['system', 'weather'].map(async name => {
    if (!pending(db, name, token)) return;
    const started = Date.now();
    let result = null;
    try {
      result = name === 'system'
        ? await sampleSystem(s, deps.system || collectSystemInfo)
        : await sampleWeather(db, token, s, deps.request || createFetchRequestJson());
    } catch { /* failure recorded without leaking provider errors into the conversation */ }
    complete(db, name, token, result, started);
  }));
}
