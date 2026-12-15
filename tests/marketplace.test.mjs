import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, realpathSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, sep } from 'node:path';

const root = realpathSync(fileURLToPath(new URL('../', import.meta.url)));
const read = path => readFileSync(path, 'utf8');
const json = path => JSON.parse(read(path));
const market = json(join(root, '.agents', 'plugins', 'marketplace.json'));
const pluginRoot = join(root, 'plugins');

test('marketplace entries match their packaged directories and plugin identities', () => {
  assert.equal(market.name, 'venuslee-codex');
  const names = market.plugins.map(p => p.name);
  assert.ok(names.includes('environment-context'));
  assert.equal(new Set(names).size, names.length);
  const dirs = readdirSync(pluginRoot, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name);
  assert.deepEqual([...names].sort(), dirs.sort());
  for (const entry of market.plugins) {
    assert.match(entry.name, /^[a-z0-9][a-z0-9.-]*$/);
    assert.equal(entry.source.source, 'local');
    assert.equal(entry.source.path, './plugins/' + entry.name);
    const dir = realpathSync(join(root, entry.source.path));
    assert.ok(dir.startsWith(pluginRoot + sep));
    const plugin = json(join(dir, 'plugin.json'));
    assert.equal(plugin.$schema, 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json');
    assert.equal(plugin.name, entry.name);
    assert.match(plugin.version, /^\d+\.\d+\.\d+([-+].+)?$/);
    assert.equal(entry.policy.installation, 'AVAILABLE');
  }
});

test('environment-context has one submit hook and a usable settings skill', () => {
  const dir = join(pluginRoot, 'environment-context');
  const manifest = json(join(dir, 'plugin.json'));
  const hooksPath = manifest.extensions['com.openai'].hooks;
  assert.equal(hooksPath, './hooks/hooks.json');
  const { hooks } = json(join(dir, hooksPath));
  assert.deepEqual(Object.keys(hooks), ['UserPromptSubmit']);
  const commands = hooks.UserPromptSubmit.flatMap(group => group.hooks);
  assert.equal(commands.length, 1);
  assert.equal(commands[0].type, 'command');
  assert.equal(commands[0].command, 'node "${PLUGIN_ROOT}/hooks/submit.mjs"');
  for (const file of ['hooks/submit.mjs', 'src/cli.mjs', 'src/worker.mjs', 'LICENSE']) {
    assert.ok(statSync(join(dir, file)).isFile());
  }
  assert.match(read(join(dir, 'skills/env/SKILL.md')), /^---\r?\nname: env\r?\n/);
});

test('documented GitHub installation resolves to this catalog', () => {
  const readme = read(join(root, 'README.md'));
  assert.ok(readme.includes('codex plugin marketplace add liqiming-whu/codex-plugins'));
  assert.ok(readme.includes('codex plugin add environment-context@' + market.name));
});
