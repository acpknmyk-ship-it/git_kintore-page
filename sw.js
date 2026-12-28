// 電波が無くても、弱くても、すぐ開けるようにする。
// 方針：画面と全部の絵を版ごとにまとめて端末に保存し、開くときは保存版をすぐ出す。
// 直した画面は、版の番号（CACHE）を上げると裏で取り直し、次に開いたときに切り替わる。
// 画面のファイルを直したら、app.js の APP_VERSION と下の CACHE を必ず一緒に上げる。
const PREFIX = 'kintore-';
const CACHE = 'kintore-0.5.0';
const FILES = ['./', 'index.html', 'app.css', 'app.js', 'store.js', 'sprint.js', 'sync.js', 'offline.js',
  'exercises.json', 'img/body.svg', 'manifest.webmanifest', 'img/icon-180.png'];
const READY = '__ready'; // 全部保存できたしるし。offline.js と同じ名前

// GitHub Pages は 10 分間ブラウザに保存してよいと返すので、毎回公開先に確かめて取る
const fresh = (u) => new Request(u, { cache: 'no-cache' });

async function saveAll() {
  const res = await fetch(fresh('exercises.json'));
  if (!res.ok) throw new TypeError('exercises.json を取れませんでした');
  const images = (await res.json()).exercises.map((e) => e.img).filter(Boolean);
  const cache = await caches.open(CACHE);
  // 1 つでも取れなければ全体が失敗し、前の版がそのまま使われる
  await cache.addAll([...FILES, ...images].map(fresh));
  await cache.put(READY, new Response('ok'));
}

self.addEventListener('install', (ev) => {
  ev.waitUntil(saveAll().then(() => self.skipWaiting()));
});

// 端末の保存だけが消えた場合は install が動かないので、画面から頼まれたら取り直す
self.addEventListener('message', (ev) => {
  if (ev.data !== 'save') return;
  ev.waitUntil(
    caches.open(CACHE).then((c) => c.match(READY)).then((hit) => hit || saveAll().then(() => ev.source?.postMessage('saved'))).catch(() => {}),
  );
});

self.addEventListener('activate', (ev) => {
  // 同じ置き場を、ほかの自作アプリも使うので、このアプリの古い保存だけを消す
  ev.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (ev) => {
  const req = ev.request;
  // 記録の送受信（POST）と、よそのサイトへの通信には手を出さない
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  ev.respondWith(caches.open(CACHE).then(async (cache) => {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      const res = await fetch(req, { cache: 'no-cache' });
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch (e) {
      const page = req.mode === 'navigate' && await cache.match('index.html');
      if (page) return page;
      throw e;
    }
  }));
});
