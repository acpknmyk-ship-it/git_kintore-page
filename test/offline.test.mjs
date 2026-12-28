// オフライン対応の確定テスト（2026-12-28 に本人が OK した期待値の表。#番号が表の行）
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync, existsSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const data = JSON.parse(read('exercises.json'));
const ORIGIN = 'https://example.test/app/';
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
// まだ無いファイルは、各テストの中で失敗させる
const load = (name) => import(new URL(name, root).href);

// ---------- sw.js を、ブラウザのまねの中で動かす ----------

const abs = (u) => new URL(typeof u === 'string' ? u : u.url, ORIGIN).href.split('?')[0];

function fakeCaches() {
  const stores = new Map();
  const api = {
    stores,
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const m = stores.get(name);
      return {
        async put(req, res) { m.set(abs(req), res); },
        async match(req) { return m.get(abs(req))?.clone(); },
        async addAll(reqs) {
          const got = await Promise.all(reqs.map(async (r) => [abs(r), await api.net(r)]));
          if (got.some(([, res]) => !res.ok)) throw new TypeError('addAll failed');
          for (const [k, res] of got) m.set(k, res);
        },
      };
    },
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); },
    async match(req) {
      for (const m of stores.values()) if (m.has(abs(req))) return m.get(abs(req)).clone();
      return undefined;
    },
  };
  return api;
}

/** 公開先のまね。mode: ok / down（圏外）/ hang（返事が来ない） */
function makeSw(caches = fakeCaches()) {
  const net = { mode: 'ok', broken: null };
  const fetchFake = async (req) => {
    if (net.mode === 'down') throw new TypeError('Failed to fetch');
    if (net.mode === 'hang') return new Promise(() => {});
    const url = abs(req);
    const rel = url.slice(ORIGIN.length) || 'index.html';
    if (rel === net.broken) throw new TypeError('Failed to fetch');
    if (!existsSync(new URL(rel, root))) return new Response('', { status: 404 });
    return new Response(readFileSync(new URL(rel, root)));
  };
  caches.net = fetchFake;
  const listeners = {};
  const self = {
    location: new URL('sw.js', ORIGIN),
    registration: { scope: ORIGIN },
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  };
  class Req {
    constructor(u, init = {}) { this.url = new URL(typeof u === 'string' ? u : u.url, ORIGIN).href; this.method = 'GET'; this.mode = init.mode || u.mode || 'no-cors'; }
  }
  vm.runInNewContext(read('sw.js'), { self, caches, fetch: fetchFake, Request: Req, Response, URL, Promise });
  const lifecycle = (type) => { let p; listeners[type]({ waitUntil: (x) => { p = x; } }); return p; };
  return {
    caches, net,
    install: () => lifecycle('install'),
    activate: () => lifecycle('activate'),
    get(path, mode) {
      let p = null;
      listeners.fetch({ request: new Req(path, { mode }), respondWith: (x) => { p = x; }, waitUntil: () => {} });
      return p;
    },
  };
}

const NEEDED = ['', 'index.html', 'app.css', 'app.js', 'store.js', 'sprint.js', 'sync.js', 'offline.js', 'exercises.json',
  'img/body.svg', 'manifest.webmanifest', ...data.exercises.map((e) => e.img)];

test('#1 1 回開けば、画面と全部の種目の絵・体の図が保存される', async () => {
  const sw = makeSw();
  await sw.install();
  assert.equal(data.exercises.filter((e) => e.img).length, 27);
  for (const p of NEEDED) assert.ok(await sw.caches.match(p || './'), `保存されていない: ${p}`);
});

test('#2 保存したあとは、圏外でも画面と全部の絵が出る', async () => {
  const sw = makeSw();
  await sw.install();
  await sw.activate();
  sw.net.mode = 'down';
  for (const p of NEEDED) {
    const res = await sw.get(p || './', p ? undefined : 'navigate');
    assert.equal(res.status, 200, p);
    if (p) assert.equal((await res.arrayBuffer()).byteLength, readFileSync(new URL(p, root)).byteLength, p);
  }
});

test('#3 返事が来ないほど弱い電波でも、2 秒以内に開く', async () => {
  const sw = makeSw();
  await sw.install();
  await sw.activate();
  sw.net.mode = 'hang';
  const all = Promise.all(NEEDED.map((p) => sw.get(p || './', p ? undefined : 'navigate')));
  const result = await Promise.race([all, tick(2000).then(() => null)]);
  assert.ok(result, '2 秒たっても返らない');
});

test('#4 保存の途中で一部が取れないと準備完了にせず、前の版は残る', async () => {
  const { isReady } = await load('offline.js');
  const caches = fakeCaches();
  (await caches.open('kintore-v7')).put('app.js', new Response('old'));
  const sw = makeSw(caches);
  sw.net.broken = data.exercises.at(-1).img;
  await assert.rejects(sw.install());
  assert.equal(await isReady(caches), false);
  assert.equal(await (await caches.match('app.js')).text(), 'old');
});

test('#5 新しい版は保存が終わってから入れ替わり、よそのアプリの保存は消さない', async () => {
  const { APP_VERSION } = { APP_VERSION: /APP_VERSION = '([^']+)'/.exec(read('app.js'))[1] };
  const caches = fakeCaches();
  (await caches.open('kintore-v7')).put('app.js', new Response('old'));
  (await caches.open('other-app-v1')).put('x', new Response('x'));
  const sw = makeSw(caches);
  await sw.install();
  assert.deepEqual((await caches.keys()).sort(), [`kintore-${APP_VERSION}`, 'kintore-v7', 'other-app-v1'].sort(), '版の番号が上がれば保存場所も変わる');
  await sw.activate();
  assert.deepEqual((await caches.keys()).sort(), [`kintore-${APP_VERSION}`, 'other-app-v1'].sort());
});

test('#6 全部保存できたら「圏外でも使えます」', async () => {
  const { isReady, readyText } = await load('offline.js');
  const sw = makeSw();
  await sw.install();
  assert.equal(await isReady(sw.caches), true);
  assert.equal(readyText(true), '圏外でも使えます');
});

test('#7 保存が足りなければ、準備ができていないと出る', async () => {
  const { isReady, readyText } = await load('offline.js');
  assert.equal(await isReady(fakeCaches()), false);
  assert.equal(readyText(false), '圏外で使う準備ができていません。電波のある所で開いてください');
});

// ---------- 送信 ----------

function makeState(n = 1) {
  return import(new URL('store.js', root).href).then((S) => {
    const state = { S, sets: [], cfg: { url: 'u', token: 't', cursor: '' } };
    for (let i = 0; i < n; i += 1) state.sets = S.addSet(state.sets, { date: '2026-01-05', ex: 'deadlift', weight: 40, reps: 5 });
    return state;
  });
}

async function makeSyncer(state, send, extra = {}) {
  const { createSyncer } = await load('sync.js');
  return createSyncer({
    getSets: () => state.sets,
    setSets: (s) => { state.sets = s; },
    getCfg: () => state.cfg,
    save: () => {},
    send,
    isOnline: () => true,
    onStart: () => {},
    onEnd: () => {},
    ...extra,
  });
}

test('#8 圏外で記録したものは、開き直しても残り「未送信 1 件」', async () => {
  const { barState } = await load('sync.js');
  const state = await makeState(1);
  const reopened = JSON.parse(JSON.stringify(state.sets));
  assert.equal(state.S.setText(reopened[0], { unit: 'reps' }), '40kg × 5回');
  const bar = barState({ configured: true, syncing: false, pending: state.S.unsynced(reopened).length, error: '' });
  assert.equal(bar.text, '未送信 1 件');
});

/** 画面の入力欄のまね。render で作り直すと、値は最初の値に戻る */
function fakeScreen(initial) {
  const make = () => Object.entries(initial).map(([id, v]) => ({ id, value: v, defaultValue: v, focus() {} }));
  let fields = make();
  return {
    root: { querySelectorAll: () => fields, querySelector: (q) => fields.find((f) => `#${f.id}` === q) || null, activeElement: null },
    render: () => { fields = make(); },
    field: (id) => fields.find((f) => f.id === id),
  };
}

test('#9 送信が終わって画面を作り直しても、入力中の 3 つは消えない', async () => {
  const { keepInputs } = await load('offline.js');
  const screen = fakeScreen({ weight: '40', reps: '5', memo: '' });
  screen.field('weight').value = '60';
  screen.field('reps').value = '3';
  screen.field('memo').value = '入力中のメモ';
  keepInputs(screen.root, screen.render);
  assert.deepEqual(['weight', 'reps', 'memo'].map((id) => screen.field(id).value), ['60', '3', '入力中のメモ']);
});

test('#10 返事が来なければ 30 秒で打ち切り、未送信のまま理由を出す', async () => {
  const { TIMEOUT_MS, barState } = await load('sync.js');
  assert.equal(TIMEOUT_MS, 30000);
  const state = await makeState(1);
  let aborted = false;
  const syncer = await makeSyncer(state, (body, signal) => new Promise(() => { signal.addEventListener('abort', () => { aborted = true; }); }), { timeoutMs: 20 });
  await syncer.run();
  assert.equal(aborted, true);
  assert.equal(syncer.syncing, false);
  const bar = barState({ configured: true, syncing: syncer.syncing, pending: state.S.unsynced(state.sets).length, error: syncer.error });
  assert.equal(bar.text, '未送信 1 件：電波が弱く送れませんでした');
});

test('#11 開いたままなら、電波が戻れば操作なしで 30 秒ごとに送り直す', async () => {
  const { RETRY_MS, startRetry } = await load('sync.js');
  assert.equal(RETRY_MS, 30000);
  const state = await makeState(1);
  let online = false;
  const syncer = await makeSyncer(state, async () => { if (!online) throw new TypeError('Failed to fetch'); return { ok: true, rows: [] }; });
  let timer, every;
  startRetry(syncer, { pending: () => state.S.unsynced(state.sets).length, isVisible: () => true, setTimer: (fn, ms) => { timer = fn; every = ms; } });
  assert.equal(every, 30000);
  await timer();
  assert.equal(state.S.unsynced(state.sets).length, 1);
  online = true;
  await timer();
  assert.equal(state.S.unsynced(state.sets).length, 0);
});

test('#12 送信中に足した記録も、続けて送られて未送信 0 件になる', async () => {
  const state = await makeState(1);
  const sent = [];
  let release;
  const syncer = await makeSyncer(state, async (body) => {
    sent.push(body.rows.length);
    if (sent.length === 1) await new Promise((r) => { release = r; });
    return { ok: true, rows: [] };
  });
  const first = syncer.run();
  await tick();
  state.sets = state.S.addSet(state.sets, { date: '2026-01-05', ex: 'deadlift', weight: 40, reps: 5 });
  syncer.run();
  release();
  await first;
  assert.deepEqual(sent, [1, 1]);
  assert.equal(state.S.unsynced(state.sets).length, 0);
});
