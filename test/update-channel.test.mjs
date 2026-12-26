import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const repo = 'thunderbird_account_renamer';
const base = 'account_f2_renamer';
const manifest = JSON.parse(read('manifest.json'));
const cnb = JSON.parse(read('updates-cnb.json'));
const gecko = manifest.browser_specific_settings.gecko;

test('manifest and CNB feed agree on identity, version, update channel and filename', () => {
  assert.equal(manifest.homepage_url, 'https://github.com/borisxxz/' + repo);
  assert.equal(gecko.update_url, manifest.homepage_url + '/releases/latest/download/updates.json');
  assert.equal(gecko.id, 'account-f2-renamer@borisxxz.github.io');
  assert.deepEqual(Object.keys(cnb.addons), [gecko.id]);
  const version = manifest.version;
  const link = 'https://cnb.cool/boris007/' + repo + '/-/releases/download/v' +
    version + '/' + base + '-' + version + '-cnb.xpi';
  assert.deepEqual(cnb.addons[gecko.id].updates.map(x => [x.version, x.update_link]), [[version, link]]);
});

test('both release recipes keep the expected update feed and filename', () => {
  const github = read('.github/workflows/release.yml');
  const cnbRecipe = read('.cnb.yml');
  const cnbFeed = 'https://cnb.cool/boris007/' + repo + '/-/git/raw/main/updates-cnb.json';
  assert.ok(cnbRecipe.includes(gecko.update_url));
  assert.ok(cnbRecipe.includes(cnbFeed));
  assert.ok(github.includes('CNB_REPO="boris007/' + repo + '"'));
  assert.ok(github.includes('REPO="borisxxz/' + repo + '"'));
  assert.ok(github.includes('https://cnb.cool/${CNB_REPO}/-/git/raw/main/updates-cnb.json'));
  assert.ok(github.includes('/releases/download/${TAG}/' + base + '-${VER}-github.xpi'));
  for (const recipe of [github, cnbRecipe]) {
    assert.ok(recipe.includes(base + '-${VER}-cnb.xpi'));
    assert.ok(recipe.includes('"test/"'));
    assert.ok(recipe.includes('"updates-cnb.json"'));
  }
});