import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export class Notice extends Error {}
export function check(value, message) { if (!value) throw new Notice(message); }
export const safeMessage = err => err instanceof Notice ? err.message : '操作未完成，请检查本机设置、文件权限和网络。';
export const digest = value => createHash('sha256').update(value).digest('hex');
export const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export const modes = ['daily','work','soft'];
export const idPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
// Local stdio hosts may filter CODEX_HOME. Resolve the owning profile from
// the installed package itself; never infer it from a conversation's cwd.
export function installedHome(folder) {
  const plugin=dirname(folder), market=dirname(plugin), cache=dirname(market), plugins=dirname(cache);
  if(basename(plugin)==='voice-mailbox' && basename(cache)==='cache' && basename(plugins)==='plugins')
    return dirname(plugins);
  return undefined;
}
export function baseDir() {
  const root=process.env.CODEX_HOME || installedHome(fileURLToPath(new URL('../',import.meta.url))) || join(homedir(),'.codex');
  check(isAbsolute(root), 'CODEX_HOME 必须使用绝对路径');
  return join(root, 'voice-mailbox');
}
export function field(value, max, label, required = false, multiline = false) {
  check(typeof value === 'string', label + '必须是文本');
  const text = value.trim();
  check(!required || text.length, '请填写' + label);
  check([...text].length <= max, label + '最多 ' + max + ' 个字符');
  check(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text) && (multiline || !/[\t\n\r]/.test(text)), label + '含有无效字符');
  return text;
}
export function allowed(obj, names) {
  check(isObject(obj) && Object.keys(obj).every(k => names.includes(k)), '包含不支持的参数');
}
export const limitBytes = 32 * 1024 * 1024;
export const audioTypes = { mp3:'audio/mpeg', wav:'audio/wav', ogg:'audio/ogg', flac:'audio/flac', m4a:'audio/mp4' };
export function localLink(file) {
  const target = file.replaceAll('\\','/').replaceAll('%','%25').replaceAll(' ','%20').replaceAll('(','%28').replaceAll(')','%29').replaceAll('#','%23').replaceAll('?','%3F');
  return '![播放语音](' + target + ')';
}
