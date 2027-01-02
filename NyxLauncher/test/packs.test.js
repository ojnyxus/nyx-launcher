'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const zip = require('../src/main/core/zip');
const mrpack = require('../src/main/core/mrpack');
const mcskin = require('../src/main/core/mcskin');
let passed = 0;
const test = async (n, f) => { try { await f(); passed++; console.log('  ok  ' + n); } catch (e) { console.error('FAIL  ' + n + '\n' + e.stack); process.exitCode = 1; } };

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nyxpack-'));
  const made = [];
  const instances = {
    create: ({ name }) => { const id = 'i' + made.length; made.push({ id, name }); fs.mkdirSync(path.join(tmp, id), { recursive: true }); return { id, name }; },
    gameDir: (id) => path.join(tmp, id), read: (id) => made.find((x) => x.id === id), remove: (id) => fs.rmSync(path.join(tmp, id), { recursive: true, force: true }),
  };
  const jar = Buffer.from('fake jar bytes '.repeat(100));
  const sha512 = crypto.createHash('sha512').update(jar).digest('hex');
  const pack = (name, index, extra = []) => { const f = path.join(tmp, name); fs.writeFileSync(f, zip.write([{ name: 'modrinth.index.json', data: Buffer.from(JSON.stringify(index)) }, ...extra])); return f; };
  const index = (over = {}) => ({ formatVersion: 1, game: 'minecraft', name: 'Test', dependencies: { minecraft: '1.21.11', 'fabric-loader': '0.18.4' },
    files: [{ path: 'mods/a.jar', hashes: { sha512 }, downloads: ['https://cdn.modrinth.com/a.jar'] }], ...over });
  const deps = { instances, mcVersion: '1.21.11', fetchFile: async () => jar };

  await test('import downloads, verifies and copies overrides; export round-trips', async () => {
    const r = await mrpack.importPack(pack('a.mrpack', index(), [{ name: 'overrides/config/x.txt', data: Buffer.from('cfg') }]), deps);
    assert.strictEqual(fs.readFileSync(path.join(tmp, r.id, 'config', 'x.txt'), 'utf8'), 'cfg');
    assert.ok(fs.readFileSync(path.join(tmp, r.id, 'mods', 'a.jar')).equals(jar));
    const out = path.join(tmp, 'out.mrpack');
    assert.strictEqual(mrpack.exportPack(r.id, out, deps).files, 2);
    const again = await mrpack.importPack(out, deps);
    assert.ok(fs.existsSync(path.join(tmp, again.id, 'mods', 'a.jar')));
  });
  await test('zips are readable by another implementation (python zipfile)', () => {
    execFileSync('python3', ['-c', 'import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None', path.join(tmp, 'out.mrpack')]);
  });
  await test('hostile or unsupported packs are refused and leave no instance behind', async () => {
    const f = (o, extra) => mrpack.importPack(pack('b.mrpack', index(o), extra), deps);
    await assert.rejects(f({ files: [{ path: '../evil.jar', hashes: { sha512 }, downloads: ['https://cdn.modrinth.com/a'] }] }), /Unsafe/);
    await assert.rejects(f({ files: [{ path: 'mods/a.jar', hashes: { sha512 }, downloads: ['https://evil.example/a'] }] }), /not allowed/);
    await assert.rejects(f({ files: [{ path: 'mods/a.jar', hashes: { sha512: '00' }, downloads: ['https://cdn.modrinth.com/a'] }] }), /Checksum/);
    await assert.rejects(f({ dependencies: { minecraft: '1.21.11', forge: '1' } }), /Fabric/);
    await assert.rejects(f({ dependencies: { minecraft: '1.20.1', 'fabric-loader': '1' } }), /1\.20\.1/);
    await assert.rejects(f({ files: [] }, [{ name: 'overrides/../../x', data: Buffer.from('x') }]), /Unsafe/);
    assert.ok(!fs.existsSync(path.join(tmp, made[made.length - 1].id)));
  });
  await test('Minecraft skin change: validates the PNG and sends variant + file with the token', async () => {
    const png = Buffer.alloc(64); png.writeUInt32BE(0x89504e47, 0); png.writeUInt32BE(64, 16); png.writeUInt32BE(64, 20);
    let seen;
    await mcskin.change('tok', png, 'slim', async (u, o) => { seen = o; return { ok: true, status: 200 }; });
    assert.strictEqual(seen.headers.Authorization, 'Bearer tok'); assert.strictEqual(seen.body.get('variant'), 'slim');
    png.writeUInt32BE(128, 16);
    await assert.rejects(mcskin.change('tok', png, 'slim'), /64x64/);
    png.writeUInt32BE(64, 16);
    await assert.rejects(mcskin.change('tok', png, 'classic', async () => ({ ok: false, status: 401 })), /sign in again/);
  });
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${passed} tests passed`);
})();
