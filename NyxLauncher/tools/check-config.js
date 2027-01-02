'use strict';
// Run by build-exe.bat: stops the build when the NYX server values are missing (users cannot fill them in later).
const c = require('../src/main/core/nyxconfig');
const problems = [];
if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(String(c.supabaseUrl || '').replace(/\/+$/, ''))) problems.push('supabaseUrl must look like https://abcdefghijkl.supabase.co');
if (!String(c.anonKey || '').trim()) problems.push('anonKey is empty (paste the public anon / publishable key)');
if (/service_role/i.test(JSON.stringify(c)) || /^eyJ/.test(c.anonKey || '') && (() => { try { return JSON.parse(Buffer.from(c.anonKey.split('.')[1], 'base64url').toString()).role === 'service_role'; } catch { return false; } })()) problems.push('that looks like a service_role key - NEVER ship it; use the anon key');
if (problems.length) { console.error('\nsrc/main/core/nyxconfig.js is not ready:\n - ' + problems.join('\n - ') + '\n'); process.exit(1); }
console.log('NYX server config OK: ' + c.supabaseUrl);
