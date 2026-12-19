// 電波が無くても画面を開けるようにする。
// 方針：電波があれば必ず新しいものを取りに行き、取れたら保存する。取れないときだけ保存したものを出す。
// （保存を先に出す作りにすると、直した画面が届かなくなるため）
// GitHub Pages は 10 分間（max-age=600）ブラウザに保存してよいと返すため、
// 素直に取りに行くと、公開した直後でもブラウザに残った古いファイルが出てしまう。
// そこで毎回「変わっていないか」を公開先に確かめてから使う（変わっていなければ短い返事で済む）。
const CACHE = 'kintore-v7';
const FIRST = ['./', 'index.html', 'app.css', 'app.js', 'store.js', 'sprint.js', 'exercises.json', 'img/body.svg', 'manifest.webmanifest'];

self.addEventListener('install', (ev) => {
  ev.waitUntil(caches.open(CACHE).then((c) => c.addAll(FIRST.map((u) => new Request(u, { cache: 'no-cache' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (ev) => {
  ev.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (ev) => {
  const req = ev.request;
  // 記録の送受信（POST）と、よそのサイトへの通信には手を出さない
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  ev.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('index.html'))),
  );
});
