'use strict';
// Change the OFFICIAL Minecraft skin of a Microsoft account (the same endpoint minecraft.net uses).
const URL_SKINS = 'https://api.minecraftservices.com/minecraft/profile/skins';

function checkPng(buf) {
  if (buf.length < 24 || buf.length > 24 * 1024 || buf.readUInt32BE(0) !== 0x89504e47) throw new Error('Choose a PNG skin file (max 24 KB).');
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  if (w !== 64 || (h !== 64 && h !== 32)) throw new Error('A Minecraft skin is 64x64 (or 64x32) pixels.');
}

async function change(token, png, variant, fetchFn = fetch) {
  checkPng(png);
  const form = new FormData();
  form.append('variant', variant === 'slim' ? 'slim' : 'classic');
  form.append('file', new Blob([png], { type: 'image/png' }), 'skin.png');
  const r = await fetchFn(URL_SKINS, { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: form });
  if (r.status === 401) throw new Error('Microsoft session expired - sign in again in Settings.');
  if (r.status === 429) throw new Error('Too many skin changes. Wait a minute and try again.');
  if (!r.ok) throw new Error('Minecraft refused the skin (' + r.status + ').');
  return true;
}
module.exports = { change, checkPng };
