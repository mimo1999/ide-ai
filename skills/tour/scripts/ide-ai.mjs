#!/usr/bin/env node
// IDE-AI: a local, agent-driven code viewer with voice in / voice out.
// Zero dependencies. One file is both the server and the CLI the agent calls.
//
//   node ide-ai.mjs serve <root> [--port 4517]   run the viewer (run in background)
//   node ide-ai.mjs open <path> [line]           open a file, optionally scroll to line
//   node ide-ai.mjs hl <path> <start> [end] [note...]   highlight lines (+ optional note)
//   node ide-ai.mjs say <text...>                speak + caption (browser TTS)
//   node ide-ai.mjs tour <steps.json | ->        queue steps, played in sync with speech
//   node ide-ai.mjs clear                        remove highlights
//   node ide-ai.mjs listen [seconds=100]         wait for the user's next message (any length)
//   node ide-ai.mjs state                        what the user is looking at right now
//   node ide-ai.mjs stop                         shut the server down
//
// Port: --port or IDE_AI_PORT env (default 4517) for every command.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const portIdx = args.indexOf('--port');
const PORT = Number(portIdx >= 0 ? args.splice(portIdx, 2)[1] : process.env.IDE_AI_PORT || 4517);
const [cmd, ...rest] = args;

const IGNORE = new Set(['.git', 'node_modules', 'dist', 'build', 'out', '.next', '.nuxt', '__pycache__',
  '.venv', 'venv', 'target', '.idea', '.vscode', 'coverage', '.cache', '.turbo', 'vendor']);
const MAX_FILES = 20000;
const MAX_BYTES = 1_000_000;

// ---------------------------------------------------------------- server
function serve(rootArg) {
  const ROOT = path.resolve(rootArg || '.');
  const clients = new Set();          // SSE responses (viewer tabs)
  const inbox = [];                   // user messages not yet taken by `listen`
  const waiters = [];                 // pending `listen` responses
  let viewState = {};                 // last state the viewer reported

  const listFiles = () => {
    try {      // respects .gitignore when root is a git repo
      const out = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'],
        { cwd: ROOT, maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
      const files = out.split('\n').filter(Boolean);
      if (files.length) return files.slice(0, MAX_FILES);
    } catch {}
    const files = [];
    const walk = (dir) => {
      for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
        if (files.length >= MAX_FILES || IGNORE.has(e.name)) continue;
        const rel = dir ? `${dir}/${e.name}` : e.name;
        if (e.isDirectory()) walk(rel); else if (e.isFile()) files.push(rel);
      }
    };
    walk('');
    return files;
  };

  // Resolve a client-supplied path; null if it escapes ROOT.
  const safe = (p) => {
    const abs = path.resolve(ROOT, String(p || ''));
    const rel = path.relative(ROOT, abs);
    return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? abs : null;
  };

  const broadcast = (msg) => {
    for (const res of clients) res.write(`data: ${JSON.stringify(msg)}\n\n`);
    return clients.size;
  };

  const deliver = (msg) => {
    const w = waiters.shift();
    if (w) { clearTimeout(w.timer); send(w.res, 200, { ...msg, view: viewState }); }
    else inbox.push(msg);
  };

  const send = (res, code, body, type = 'application/json') => {
    res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' });
    res.end(type === 'application/json' ? JSON.stringify(body) : body);
  };

  const readBody = (req) => new Promise((ok, fail) => {
    let s = '';
    req.on('data', (c) => { s += c; if (s.length > 1e6) req.destroy(); });
    req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch (e) { fail(e); } });
  });

  const server = http.createServer(async (req, res) => {
    // Only this machine, only this origin: blocks DNS rebinding and other web pages
    // posting fake "user speech" into the agent (prompt injection).
    const host = (req.headers.host || '').split(':')[0];
    if (!['127.0.0.1', 'localhost'].includes(host)) return send(res, 403, { error: 'bad host' });
    const origin = req.headers.origin;
    if (origin && !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin)) return send(res, 403, { error: 'bad origin' });

    const url = new URL(req.url, `http://${req.headers.host}`);
    try {
      if (req.method === 'GET' && url.pathname === '/')
        return send(res, 200, fs.readFileSync(path.join(HERE, '..', 'assets', 'index.html')), 'text/html; charset=utf-8');

      if (req.method === 'GET' && url.pathname === '/api/tree')
        return send(res, 200, { root: path.basename(ROOT), files: listFiles() });

      if (req.method === 'GET' && url.pathname === '/api/file') {
        const abs = safe(url.searchParams.get('path'));
        if (!abs || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) return send(res, 404, { error: 'not found' });
        if (fs.statSync(abs).size > MAX_BYTES) return send(res, 413, { error: 'file too large to view' });
        const buf = fs.readFileSync(abs);
        if (buf.subarray(0, 8000).includes(0)) return send(res, 415, { error: 'binary file' });
        return send(res, 200, { path: path.relative(ROOT, abs).split(path.sep).join('/'), text: buf.toString('utf8') });
      }

      if (req.method === 'GET' && url.pathname === '/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        res.write(': hi\n\n');
        clients.add(res);
        const ping = setInterval(() => res.write(': ping\n\n'), 20000);
        req.on('close', () => { clients.delete(res); clearInterval(ping); });
        return;
      }

      // agent -> viewer
      if (req.method === 'POST' && url.pathname === '/api/cmd') {
        const body = await readBody(req);
        const steps = Array.isArray(body) ? body : [body];
        for (const s of steps) if (s.path && !safe(s.path)) return send(res, 400, { error: `path outside root: ${s.path}` });
        const viewers = broadcast({ type: 'steps', steps });
        return send(res, 200, { ok: true, viewers, pending: inbox.length, listeners: waiters.length,
          ...(viewers ? {} : { warning: 'no viewer connected - ask the user to open the URL' }) });
      }

      // viewer -> agent
      if (req.method === 'POST' && url.pathname === '/api/message') {
        const { text, view } = await readBody(req);
        if (view) viewState = view;
        if (typeof text === 'string' && text.trim()) deliver({ text: text.trim().slice(0, 4000), at: new Date().toISOString() });
        return send(res, 200, { ok: true });
      }
      if (req.method === 'POST' && url.pathname === '/api/state') {
        viewState = await readBody(req);
        return send(res, 200, { ok: true });
      }

      if (req.method === 'GET' && url.pathname === '/api/state')
        return send(res, 200, { viewers: clients.size, pending: inbox.length, listeners: waiters.length, view: viewState });

      if (req.method === 'GET' && url.pathname === '/api/listen') {
        const secs = Math.min(Number(url.searchParams.get('timeout')) || 100, 290);
        if (inbox.length) return send(res, 200, { ...inbox.shift(), view: viewState });
        const w = { res, timer: setTimeout(() => {
          waiters.splice(waiters.indexOf(w), 1);
          send(res, 200, { text: null, timeout: true, viewers: clients.size });
        }, secs * 1000) };
        waiters.push(w);
        req.on('close', () => { const i = waiters.indexOf(w); if (i >= 0) { clearTimeout(w.timer); waiters.splice(i, 1); } });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/stop') {
        broadcast({ type: 'bye' });
        send(res, 200, { ok: true });
        setTimeout(() => process.exit(0), 100);
        return;
      }

      send(res, 404, { error: 'no route' });
    } catch (e) {
      send(res, 500, { error: String(e.message || e) });
    }
  });

  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE') { console.log(`IDE-AI already running on http://127.0.0.1:${PORT}`); process.exit(0); }
    throw e;
  });
  server.listen(PORT, '127.0.0.1', () => console.log(`IDE-AI serving ${ROOT}\nOpen http://127.0.0.1:${PORT}`));
}

// ---------------------------------------------------------------- client
const base = `http://127.0.0.1:${PORT}`;
async function call(method, p, body, print = true) {
  let r;
  try {
    r = await fetch(base + p, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  } catch {
    console.error(`IDE-AI server not running on ${base}. Start it: node ide-ai.mjs serve <root>`);
    process.exit(2);
  }
  const out = await r.json();
  if (print) console.log(JSON.stringify(out));
  if (!r.ok) process.exit(1);
  return out;
}

// fetch gives up after 5 min without a response, so wait in 4-minute rounds.
async function listen(total) {
  const end = Date.now() + total * 1000;
  let out;
  do {
    const secs = Math.max(1, Math.min(240, Math.ceil((end - Date.now()) / 1000)));
    out = await call('GET', `/api/listen?timeout=${secs}`, undefined, false);
  } while (out.timeout && Date.now() < end);
  console.log(JSON.stringify(out));
}

const num = (v) => (v === undefined || v === '' || isNaN(+v) ? undefined : +v);

switch (cmd) {
  case 'serve': serve(rest[0]); break;
  case 'open': await call('POST', '/api/cmd', { path: rest[0], line: num(rest[1]) }); break;
  case 'hl': {
    const [p, a, b, ...note] = rest;
    const end = num(b);
    const n = end === undefined ? [b, ...note] : note;
    await call('POST', '/api/cmd', { path: p, hl: [num(a), end ?? num(a)], note: n.filter(Boolean).join(' ') || undefined });
    break;
  }
  case 'say': await call('POST', '/api/cmd', { say: rest.join(' ') }); break;
  case 'clear': await call('POST', '/api/cmd', { clear: true }); break;
  case 'tour': {
    const src = !rest[0] || rest[0] === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(rest[0], 'utf8');
    await call('POST', '/api/cmd', JSON.parse(src));
    break;
  }
  case 'listen': await listen(num(rest[0]) || 100); break;
  case 'state': await call('GET', '/api/state'); break;
  case 'stop': await call('POST', '/api/stop'); break;
  default:
    console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(2, 15).map((l) => l.slice(3)).join('\n'));
}
