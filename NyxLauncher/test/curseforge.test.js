'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const paths = require('../src/main/core/paths');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nyxcf-'));
paths.init(tmp);
const instances = require('../src/main/core/instances');
const cf = require('../src/main/core/curseforge');
(async () => {
  await assert.rejects(cf.search('', {}), /not configured/);
  const seen = [];
  const mod = (id, name) => ({ id, name, slug: name, summary: 's', downloadCount: 5, authors: [{ name: 'a' }], logo: null });
  const fetchFn = async (u, o) => {
    seen.push([u, o.headers['x-api-key']]);
    const p = new URL(u).pathname;
    const data = p.endsWith('/search') ? [mod(1, 'Main')] : p.endsWith('/mods/1') ? mod(1, 'Main') : p.endsWith('/mods/2') ? mod(2, 'Lib') : p.endsWith('/mods/3') ? mod(3, 'Closed')
      : p.endsWith('/1/files') ? [{ id: 11, fileName: 'main.jar', downloadUrl: 'u', releaseType: 1, fileDate: '2026-01-01', dependencies: [{ modId: 2, relationType: 3 }] }]
        : p.endsWith('/2/files') ? [{ id: 22, fileName: 'lib.jar', downloadUrl: 'u', releaseType: 1, fileDate: '2026-01-01' }] : [{ id: 33, fileName: 'c.jar', downloadUrl: null, releaseType: 1, fileDate: '2026-01-01' }];
    return { ok: true, status: 200, json: async () => ({ data, pagination: { totalCount: 1 } }) };
  };
  assert.strictEqual((await cf.search('https://api.test/curseforge', { mc: '1.21.11', loader: 'fabric' }, fetchFn)).hits[0].title, 'Main');
  assert.ok(seen[0][0].includes('modLoaderType=4') && seen[0][1] === undefined, 'the launcher sends no key');
  const inst = instances.create({ name: 'c' });
  const download = async (u, to) => fs.writeFileSync(to, 'x');
  const done = await cf.install('https://api.test/curseforge', inst.id, 1, 'mod', { fetchFn, download });
  assert.deepStrictEqual(done.map((d) => d.file), ['main.jar', 'lib.jar']);
  assert.deepStrictEqual(instances.content(inst.id, 'mod').map((m) => m.file).sort(), ['lib.jar', 'main.jar']);
  await assert.rejects(cf.install('https://api.test/curseforge', inst.id, 3, 'mod', { fetchFn, download }), /does not allow/);
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('  ok  search, install with dependencies, respects authors who block downloads\n\n1 tests passed');
})();
