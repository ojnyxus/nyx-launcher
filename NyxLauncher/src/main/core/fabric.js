'use strict';
// Fabric loader metadata (https://meta.fabricmc.net).
const paths = require('./paths');
const { fetchJson, readJson, writeJson } = require('./util');

const META = 'https://meta.fabricmc.net/v2/versions/loader';

async function latestStableLoader(mc) {
  const list = await fetchJson(`${META}/${mc}`);
  const stable = list.find((e) => e.loader && e.loader.stable) || list[0];
  if (!stable) throw new Error(`No Fabric loader available for Minecraft ${mc}`);
  return stable.loader.version;
}

function profileId(mc, loaderVersion) {
  return `fabric-loader-${loaderVersion}-${mc}`;
}

/** Returns the Fabric launch profile JSON (downloaded once, then cached on disk). */
async function ensureProfile(mc, loaderVersion) {
  const id = profileId(mc, loaderVersion);
  const file = paths.dir('versions', id, `${id}.json`);
  const cached = readJson(file);
  if (cached) return cached;
  const json = await fetchJson(`${META}/${mc}/${loaderVersion}/profile/json`);
  writeJson(file, json);
  return json;
}

module.exports = { latestStableLoader, profileId, ensureProfile };
