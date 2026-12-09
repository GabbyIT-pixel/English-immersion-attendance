// Online storage for the English Immersion attendance app.
// Runs as a Vercel serverless function and keeps data in Upstash Redis (free plan),
// added to the Vercel project from Storage → Upstash for Redis.
const crypto = require('crypto');

const DB_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const DB_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MARKS = new Set(['P', 'A', 'L', 'E']);
const SCORE = { P: 100, L: 85, E: 100, A: 0 };

class AppError extends Error { constructor(status, message) { super(message); this.status = status; } }
const fail = (status, message) => { throw new AppError(status, message); };

async function call(path, body) {
  const r = await fetch(DB_URL.replace(/\/$/, '') + path, { method: 'POST', headers: { Authorization: `Bearer ${DB_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return r.json();
}
async function redis(...cmd) { const j = await call('', cmd); if (j.error) throw new Error('Database: ' + j.error); return j.result; }
async function pipeline(cmds) {
  if (!cmds.length) return [];
  const j = await call('/pipeline', cmds);
  return j.map(x => { if (x.error) throw new Error('Database: ' + x.error); return x.result; });
}
const getJSON = async k => { const v = await redis('GET', k); return v ? JSON.parse(v) : null; };
const setJSON = (k, v) => redis('SET', k, JSON.stringify(v));

// ---------- helpers ----------
const clean = (s, max = 80) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, max);
const normName = s => clean(s).toLowerCase();
const normCode = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const gender = g => (g === 'F' || g === 'M') ? g : '';
const now = () => new Date().toISOString();

let SECRET = process.env.APP_SECRET || null;
async function secret() {
  if (SECRET) return SECRET;
  await redis('SET', 'cfg:secret', crypto.randomBytes(32).toString('hex'), 'NX');
  SECRET = await redis('GET', 'cfg:secret');
  return SECRET;
}
async function makeToken(name) {
  const body = Buffer.from(JSON.stringify({ u: normName(name), exp: Date.now() + 1000 * 60 * 60 * 24 * 180 })).toString('base64url');
  return body + '.' + crypto.createHmac('sha256', await secret()).update(body).digest('base64url');
}
async function readToken(tok) {
  if (!tok || typeof tok !== 'string' || !tok.includes('.')) fail(401, 'Please sign in again.');
  const [body, sig] = tok.split('.');
  const good = crypto.createHmac('sha256', await secret()).update(body).digest('base64url');
  if (!sig || sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) fail(401, 'Please sign in again.');
  const p = JSON.parse(Buffer.from(body, 'base64url').toString());
  if (p.exp < Date.now()) fail(401, 'Please sign in again.');
  const user = await getJSON('u:' + p.u);
  if (!user) fail(401, 'Please sign in again.');
  return { key: p.u, ...user };
}
const hashPin = (pin, salt) => crypto.scryptSync(String(pin), salt, 32).toString('hex');
const newPinRecord = pin => { const salt = crypto.randomBytes(16).toString('hex'); return { salt, hash: hashPin(pin, salt) }; };
const checkPin = pin => { if (!/^\d{4}$/.test(String(pin))) fail(400, 'The PIN must be exactly 4 numbers.'); };
const isManager = u => u && u.role === 'manager';
const needManager = u => { if (!isManager(u)) fail(403, 'Only a programme manager can do this.'); };

async function limit(key, max, seconds, msg) {
  const n = await redis('INCR', 'rl:' + key);
  if (n === 1) await redis('EXPIRE', 'rl:' + key, seconds);
  if (n > max) fail(429, msg);
}
async function classFor(code, user) {
  code = normCode(code);
  const meta = code.length === 6 ? await getJSON('c:' + code) : null;
  if (!meta || !meta.name) fail(404, 'This class was not found. It may have been deleted.');
  if (!isManager(user) && (await redis('SISMEMBER', 'cm:' + code, user.key)) !== 1) fail(403, 'You are no longer in this class. Ask your programme manager for help.');
  return meta;
}
async function newCode() {
  for (let i = 0; i < 20; i++) {
    let c = ''; const b = crypto.randomBytes(6);
    for (let j = 0; j < 6; j++) c += CODE_CHARS[b[j] % CODE_CHARS.length];
    if ((await redis('SET', 'c:' + c, '{}', 'NX')) === 'OK') return c;
  }
  fail(500, 'Could not make a class code. Please try again.');
}
function parseDays(recs) {
  const records = {}, notes = {}, noClass = {}, info = {};
  for (let i = 0; i < (recs || []).length; i += 2) {
    const d = recs[i], v = JSON.parse(recs[i + 1]);
    if (v.m && Object.keys(v.m).length) records[d] = v.m;
    if (v.n && Object.keys(v.n).length) notes[d] = v.n;
    if (v.x) noClass[d] = v.x;
    info[d] = { by: v.by, at: v.at };
  }
  return { records, notes, noClass, info };
}
async function fullClass(code) {
  const [metaRaw, recs, memberKeys] = await pipeline([['GET', 'c:' + code], ['HGETALL', 'cr:' + code], ['SMEMBERS', 'cm:' + code]]);
  const meta = JSON.parse(metaRaw);
  const users = memberKeys.length ? await pipeline(memberKeys.map(k => ['GET', 'u:' + k])) : [];
  const members = users.filter(Boolean).map(u => JSON.parse(u).name).sort();
  return { code, name: meta.name, students: meta.students || [], created: meta.created, createdBy: meta.createdBy, members, ...parseDays(recs) };
}
async function classList(user) {
  const codes = isManager(user) ? await redis('SMEMBERS', 'allc') : await redis('SMEMBERS', 'uc:' + user.key);
  if (!codes.length) return [];
  const metas = await pipeline(codes.map(c => ['GET', 'c:' + c]));
  return codes.map((c, i) => metas[i] && JSON.parse(metas[i])).filter(m => m && m.name)
    .map(m => ({ code: m.code, name: m.name, students: (m.students || []).filter(s => s.status !== 'left').length })).sort((a, b) => a.name.localeCompare(b.name));
}
function applyOps(meta, ops) {
  const st = meta.students = meta.students || [];
  for (const op of (Array.isArray(ops) ? ops : []).slice(0, 500)) {
    if (op.t === 'add' && op.id && !st.some(s => s.id === op.id)) st.push({ id: clean(op.id, 40), name: clean(op.name), gender: gender(op.gender) });
    else if (op.t === 'upd') {
      const s = st.find(x => x.id === op.id); if (!s) continue;
      if (clean(op.name)) s.name = clean(op.name);
      if ('gender' in op) s.gender = gender(op.gender);
      if ('status' in op) { if (op.status === 'left' && DAY_RE.test(op.leftOn || '')) { s.status = 'left'; s.leftOn = op.leftOn; } else { delete s.status; delete s.leftOn; } }
    }
    else if (op.t === 'del') { const i = st.findIndex(s => s.id === op.id); if (i > -1) st.splice(i, 1); }
    else if (op.t === 'rename' && clean(op.name)) meta.name = clean(op.name);
  }
  if (st.length > 500) fail(400, 'A class can have at most 500 students.');
  return meta;
}
const cleanMarks = (m, ids) => { const o = {}; for (const [k, v] of Object.entries(m || {})) if (ids.has(k) && MARKS.has(v)) o[k] = v; return o; };
const cleanNotes = (m, ids) => { const o = {}; for (const [k, v] of Object.entries(m || {})) { const t = clean(v, 120); if (ids.has(k) && t) o[k] = t; } return o; };

async function saveDays(code, meta, days, user, replace) {
  const ids = new Set((meta.students || []).map(s => s.id)), entries = Object.entries(days || {}).filter(([d]) => DAY_RE.test(d));
  if (!entries.length) return;
  const old = replace ? entries.map(() => null) : await pipeline(entries.map(([d]) => ['HGET', 'cr:' + code, d]));
  const cmds = [];
  entries.forEach(([d, v], i) => {
    const prev = old[i] ? JSON.parse(old[i]) : {};
    const input = v && (v.m || v.n || 'x' in v) ? v : { m: v };   // plain marks are accepted too
    const rec = { m: 'm' in input ? cleanMarks(input.m, ids) : (prev.m || {}), n: 'n' in input ? cleanNotes(input.n, ids) : (prev.n || {}), x: 'x' in input ? clean(input.x, 60) : (prev.x || ''), by: user.name, at: now() };
    cmds.push(Object.keys(rec.m).length || Object.keys(rec.n).length || rec.x ? ['HSET', 'cr:' + code, d, JSON.stringify(rec)] : ['HDEL', 'cr:' + code, d]);
  });
  await pipeline(cmds);
}
function classStats(meta, recs) {
  const { records, noClass } = parseDays(recs);
  const days = Object.keys(records).filter(d => !noClass[d]).sort();
  let sum = 0, n = 0;
  for (const d of days) for (const k of Object.values(records[d])) { sum += SCORE[k]; n++; }
  return { days: days.length, lastDay: days[days.length - 1] || '', avg: n ? Math.round(sum / n) : null };
}

// ---------- actions ----------
const actions = {
  async signup({ name, pin }) {
    name = clean(name, 60); const key = normName(name);
    if (name.length < 2) fail(400, 'Please write your full name.');
    checkPin(pin);
    const ok = await redis('SET', 'u:' + key, JSON.stringify({ name, ...newPinRecord(pin), created: now(), role: 'facilitator' }), 'NX');
    if (ok !== 'OK') fail(409, 'This name is already used. Add your surname or another name, for example "Grace Uwase".');
    const first = (await redis('SET', 'cfg:manager', key, 'NX')) === 'OK';
    if (first) { const u = await getJSON('u:' + key); u.role = 'manager'; await setJSON('u:' + key, u); }
    await redis('SADD', 'users', key);
    return { token: await makeToken(name), name, role: first ? 'manager' : 'facilitator', classes: [] };
  },
  async login({ name, pin }) {
    const key = normName(name);
    await limit('login:' + key, 6, 900, 'Too many wrong tries. Please wait 15 minutes and try again.');
    const u = await getJSON('u:' + key);
    if (!u) { await redis('DECR', 'rl:login:' + key); fail(404, 'There is no account with this name yet. If you are new, tap "Create my account" below. If you already made an account, check how you wrote your name.'); }
    if (hashPin(pin, u.salt) !== u.hash) fail(401, 'The PIN is not correct. Please try again, or tap "Forgot my PIN?".');
    await redis('DEL', 'rl:login:' + key);
    return { token: await makeToken(u.name), name: u.name, role: u.role || 'facilitator', classes: await classList({ key, ...u }) };
  },
  async resetPin({ name, code, newPin }) {
    const key = normName(name);
    await limit('reset:' + key, 6, 900, 'Too many tries. Please wait 15 minutes and try again.');
    checkPin(newPin);
    const u = await getJSON('u:' + key); code = normCode(code);
    if (!u || code.length !== 6 || (await redis('SISMEMBER', 'cm:' + code, key)) !== 1) fail(401, 'Name or class code is not correct. Use the code of a class you are already in, or ask your programme manager to reset your PIN.');
    await setJSON('u:' + key, { ...u, ...newPinRecord(newPin) });
    await redis('DEL', 'rl:login:' + key);
    return { token: await makeToken(u.name), name: u.name, role: u.role || 'facilitator', classes: await classList({ key, ...u }) };
  },
  async me(_, user) { return { name: user.name, role: user.role || 'facilitator', classes: await classList(user) }; },
  async changePin({ oldPin, newPin }, user) {
    if (hashPin(oldPin, user.salt) !== user.hash) fail(401, 'Your current PIN is not correct.');
    checkPin(newPin);
    const { key, ...u } = user; await setJSON('u:' + key, { ...u, ...newPinRecord(newPin) });
    return { ok: true };
  },
  async createClass({ name, students, records }, user) {
    name = clean(name); if (!name) fail(400, 'Please write the class name.');
    const code = await newCode();
    const meta = applyOps({ code, name, students: [], created: now(), createdBy: user.name }, (students || []).map(s => ({ t: 'add', ...s })));
    await pipeline([['SET', 'c:' + code, JSON.stringify(meta)], ['SADD', 'cm:' + code, user.key], ['SADD', 'uc:' + user.key, code], ['SADD', 'allc', code]]);
    if (records) await saveDays(code, meta, records, user, true);
    return fullClass(code);
  },
  async joinClass({ code }, user) {
    await limit('join:' + user.key, 12, 900, 'Too many wrong codes. Please wait 15 minutes and try again.');
    code = normCode(code);
    const meta = code.length === 6 ? await getJSON('c:' + code) : null;
    if (!meta || !meta.name) fail(404, 'No class has this code. Please check it and try again.');
    await pipeline([['SADD', 'cm:' + code, user.key], ['SADD', 'uc:' + user.key, code]]);
    return fullClass(code);
  },
  async getClass({ code }, user) { const m = await classFor(code, user); return fullClass(m.code); },
  async sync({ code, ops, days }, user) {
    const meta = await classFor(code, user); code = meta.code;
    if (Array.isArray(ops) && ops.length) { applyOps(meta, ops); meta.updated = now(); await setJSON('c:' + code, meta); }
    await saveDays(code, meta, days, user, false);
    return fullClass(code);
  },
  async leaveClass({ code }, user) { code = normCode(code); await pipeline([['SREM', 'cm:' + code, user.key], ['SREM', 'uc:' + user.key, code]]); return { ok: true }; },
  async removeMember({ code, member }, user) {
    const meta = await classFor(code, user); const key = normName(member);
    if (key === user.key) fail(400, 'Use "Leave this class" to remove yourself.');
    await pipeline([['SREM', 'cm:' + meta.code, key], ['SREM', 'uc:' + key, meta.code]]);
    return fullClass(meta.code);
  },
  // ----- programme manager -----
  async overview(_, user) {
    needManager(user);
    const codes = await redis('SMEMBERS', 'allc'), userKeys = await redis('SMEMBERS', 'users');
    const res = codes.length ? await pipeline(codes.flatMap(c => [['GET', 'c:' + c], ['HGETALL', 'cr:' + c], ['SMEMBERS', 'cm:' + c]])) : [];
    const users = userKeys.length ? (await pipeline(userKeys.map(k => ['GET', 'u:' + k]))).map((u, i) => u && { key: userKeys[i], ...JSON.parse(u) }).filter(Boolean) : [];
    const nameOf = Object.fromEntries(users.map(u => [u.key, u.name]));
    const classes = codes.map((c, i) => {
      const meta = res[i * 3] && JSON.parse(res[i * 3]); if (!meta || !meta.name) return null;
      const st = meta.students || [], active = st.filter(s => s.status !== 'left');
      return { code: c, name: meta.name, created: meta.created, members: (res[i * 3 + 2] || []).map(k => nameOf[k]).filter(Boolean).sort(), students: active.length, female: active.filter(s => s.gender === 'F').length, male: active.filter(s => s.gender === 'M').length, left: st.length - active.length, ...classStats(meta, res[i * 3 + 1]) };
    }).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
    const classesOf = {}; classes.forEach(c => (c.members || []).forEach(m => (classesOf[m] = classesOf[m] || []).push(c.name)));
    return { classes, users: users.map(u => ({ name: u.name, role: u.role || 'facilitator', created: u.created, classes: classesOf[u.name] || [] })).sort((a, b) => a.name.localeCompare(b.name)) };
  },
  async managerResetPin({ name, newPin }, user) {
    needManager(user); checkPin(newPin);
    const key = normName(name), u = await getJSON('u:' + key);
    if (!u) fail(404, 'This account was not found.');
    await setJSON('u:' + key, { ...u, ...newPinRecord(newPin) }); await redis('DEL', 'rl:login:' + key);
    return { ok: true };
  },
  async setRole({ name, role }, user) {
    needManager(user);
    const key = normName(name), u = await getJSON('u:' + key);
    if (!u) fail(404, 'This account was not found.');
    if (key === user.key && role !== 'manager') fail(400, 'You cannot remove your own manager role. Ask another manager to do it.');
    u.role = role === 'manager' ? 'manager' : 'facilitator'; await setJSON('u:' + key, u);
    return { ok: true };
  },
  async deleteClass({ code }, user) {
    needManager(user); code = normCode(code);
    const members = await redis('SMEMBERS', 'cm:' + code);
    await pipeline([['DEL', 'c:' + code], ['DEL', 'cr:' + code], ['DEL', 'cm:' + code], ['SREM', 'allc', code], ...members.map(k => ['SREM', 'uc:' + k, code])]);
    return { ok: true };
  },
};

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET') {   // daily visit from Vercel Cron keeps the free database active
    try { if (DB_URL && DB_TOKEN) await redis('SET', 'cfg:alive', now()); res.status(200).json({ ok: true }); }
    catch (e) { res.status(500).json({ ok: false }); }
    return;
  }
  if (req.method !== 'POST') { res.status(405).json({ error: 'Use POST.' }); return; }
  try {
    if (!DB_URL || !DB_TOKEN) fail(503, 'The online database is not connected yet. Ask the app manager to add Upstash Redis in Vercel.');
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const fn = Object.prototype.hasOwnProperty.call(actions, body.action) ? actions[body.action] : null;
    if (!fn) fail(400, 'Unknown action.');
    const open = ['signup', 'login', 'resetPin'].includes(body.action);
    const user = open ? null : await readToken(body.token);
    res.status(200).json(await fn(body, user));
  } catch (e) {
    if (e instanceof AppError) res.status(e.status).json({ error: e.message });
    else { console.error(e); res.status(500).json({ error: 'Something went wrong on the server. Please try again.' }); }
  }
};
