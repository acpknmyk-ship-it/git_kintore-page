// 画面と通信。記録の計算は store.js に置く。
import * as S from './store.js';
import * as T from './sprint.js';
import * as Y from './sync.js';
import { isReady, readyText, keepInputs } from './offline.js';

export const APP_VERSION = '0.5.0';
const KEY_SETS = 'kintore.sets';
const KEY_CFG = 'kintore.cfg';

const $app = document.getElementById('app');
const $bar = document.getElementById('syncbar');

let data = { groups: [], muscles: {}, exercises: [] };
let bodySvg = '';
let sets = load(KEY_SETS, []);
let cfg = load(KEY_CFG, { url: '', token: '', cursor: '', lastSyncAt: '', pcAt: '' });
let ui = { date: S.todayStr(), today: S.todayStr(), group: 'all', editId: null };
// スプリント8のタイマーの状態。mode: 'idle'（本数を決める）／'run'（動いている）／'confirm'（記録の確認）
let tm = { mode: 'idle', rounds: null, start: 0, next: 0, tick: null, done: 0, error: '' };

function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function save() {
  try {
    localStorage.setItem(KEY_SETS, JSON.stringify(sets));
    localStorage.setItem(KEY_CFG, JSON.stringify(cfg));
  } catch (e) {
    alert('端末に保存できませんでした。空き容量を確かめてください。\n' + e.message);
  }
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const exOf = (id) => data.exercises.find((e) => e.id === id);
const KIND = {
  barbell: { label: 'バーベル', note: 'バーの重さを含めた合計の kg を入れます。', step: 2.5 },
  dumbbell: { label: 'ダンベル', note: '片手 1 個の重さ（kg）を入れます。', step: 1 },
  body: { label: '自重', note: '重さは入れず、回数だけ記録します。', step: 0 },
};
const dateLabel = (d) => {
  const [y, m, day] = d.split('-').map(Number);
  const w = '日月火水木金土'[new Date(y, m - 1, day).getDay()];
  return `${m}/${day}（${w}）`;
};

function bodyMap(muscles) {
  let svg = bodySvg;
  for (const m of muscles) svg = svg.replaceAll(`class="m" data-m="${m}"`, `class="m on" data-m="${m}"`);
  return svg;
}

// ---------- 通信 ----------

async function post(body, signal) {
  const res = await fetch(cfg.url, {
    method: 'POST',
    // text/plain にして、ブラウザの事前確認（preflight）を避ける
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ token: cfg.token, sent_at: new Date().toISOString(), client: 'app', ...body }),
    redirect: 'follow',
    signal,
  });
  let json;
  try { json = await res.json(); } catch { throw new Error(`送り先の返事を読めませんでした（${res.status}）`); }
  if (!json.ok) throw new Error(json.error || '送り先でエラーになりました');
  return json;
}

const syncer = Y.createSyncer({
  getSets: () => sets,
  setSets: (next) => { sets = next; },
  getCfg: () => cfg,
  save,
  send: post,
  isOnline: () => navigator.onLine,
  onStart: () => renderBar(),
  // 入力欄を使っている間は作り直さない（変換やキーボードが途切れるため）。
  // 設定画面は、件数と時刻の表示だけを直す
  onEnd: ({ changed }) => {
    const typing = document.activeElement?.matches('input, textarea');
    if ($app.dataset.page === 'settings') { $app.querySelector('.info').innerHTML = settingsInfo(); showReady(); renderBar(); }
    else if (changed && !typing) keepInputs(document, route);
    else renderBar();
  },
});
const sync = () => syncer.run();

let syncTimer = null;
function syncSoon() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(sync, 1500);
}

function renderBar() {
  const { cls, text } = Y.barState({
    configured: Boolean(cfg.url && cfg.token), syncing: syncer.syncing, pending: S.unsynced(sets).length, error: syncer.error,
  });
  const btn = cfg.url && cfg.token && !syncer.syncing ? '<button data-act="sync">いま送る</button>' : '';
  $bar.className = 'syncbar ' + cls;
  $bar.innerHTML = `<span>${esc(text)}</span>${btn}`;
}

// ---------- 画面 ----------

function viewHome() {
  const today = S.byDate(sets).find((d) => d.date === ui.date);
  const done = new Map((today?.items || []).filter((i) => i.rows.length).map((i) => [i.ex, i.rows.length]));
  const chips = [{ id: 'all', name: 'すべて' }, ...data.groups]
    .map((g) => `<button class="chip ${ui.group === g.id ? 'on' : ''}" data-act="group" data-id="${g.id}">${esc(g.name)}</button>`).join('');
  const cards = data.exercises
    .filter((e) => ui.group === 'all' || e.group === ui.group)
    .map((e) => `
      <a class="card" href="#/ex/${e.id}">
        <div class="pic">${e.img ? `<img src="${esc(e.img)}" alt="" loading="lazy">` : bodyMap(e.muscles)}</div>
        <div class="cname">${esc(e.name)}</div>
        <div class="tags"><span class="tag">${KIND[e.kind].label}</span>${done.has(e.id) ? `<span class="tag done">${done.get(e.id)} セット</span>` : ''}</div>
      </a>`).join('');
  const isToday = ui.date === S.todayStr();
  return `
    <section class="daybox">
      <label>記録する日 <input type="date" id="date" value="${ui.date}" max="${S.todayStr()}"></label>
      <span class="daynote">${isToday ? '今日' : dateLabel(ui.date) + ' の記録を入れています'}${done.size ? `：${done.size} 種目` : ''}</span>
      ${done.size ? '<a class="daylink" href="#/day">この日の記録を見る ›</a>' : ''}
    </section>
    <div class="chips">${chips}</div>
    <div class="grid">${cards}</div>`;
}

function viewExercise(id) {
  const e = exOf(id);
  if (!e) return '<p class="empty">種目が見つかりません。</p>';
  const k = KIND[e.kind];
  const { unit, label } = S.unitOf(e);
  const rows = S.setsOf(sets, ui.date, id);
  const last = S.lastSession(sets, id, ui.date);
  const editing = rows.find((r) => r.id === ui.editId) || null;
  const base = editing || rows.at(-1) || last?.rows[0] || null; // 入力欄の初期値
  const list = rows.length
    ? rows.map((r, i) => `
        <li class="${r.id === ui.editId ? 'editing' : ''}">
          <span class="no">${i + 1}</span><span class="val">${esc(S.setText(r, e))}</span>
          <button data-act="edit" data-id="${r.id}">直す</button><button data-act="del" data-id="${r.id}" class="danger">消す</button>
        </li>`).join('')
    : '<li class="empty">まだ記録がありません。</li>';
  const lastHtml = last
    ? `<div class="last"><b>前回 ${dateLabel(last.date)}</b><span>${last.rows.map((r) => esc(S.setText(r, e))).join('、')}</span>${last.memo ? `<span class="memo">メモ：${esc(last.memo)}</span>` : ''}</div>`
    : '<div class="last"><b>前回</b><span>記録なし（初めての種目）</span></div>';
  const weightInput = e.kind === 'body' ? '' : `
      <div class="field"><label for="weight">重さ（kg）</label>
        <div class="stepper"><button type="button" data-act="step" data-for="weight" data-d="${-k.step}">−${k.step}</button>
        <input id="weight" type="number" inputmode="decimal" step="0.5" min="0" value="${base?.weight ?? ''}">
        <button type="button" data-act="step" data-for="weight" data-d="${k.step}">＋${k.step}</button></div></div>`;
  return `
    <a class="back" href="#/">‹ 種目の一覧</a>
    <h2>${esc(e.name)} <span class="tag">${k.label}</span></h2>
    <div class="exhead">
      ${e.img ? `<img class="expic" src="${esc(e.img)}" alt="${esc(e.name)}の絵">` : ''}
      <div class="part">${bodyMap(e.muscles)}<div>効く場所<br><b>${e.muscles.map((m) => esc(data.muscles[m])).join('・')}</b></div></div>
    </div>
    <p class="how">${esc(e.how)}</p>
    ${lastHtml}
    <h3>${ui.date === S.todayStr() ? '今日' : dateLabel(ui.date)}の記録</h3>
    <ul class="sets">${list}</ul>
    ${e.timer && (!editing || tm.mode !== 'idle') ? viewSprint() : `<form id="setform" class="setform">
      <p class="note">${e.timer ? '走り終えた本数を入れます。' : k.note}</p>
      ${weightInput}
      <div class="field"><label for="reps">${label}（${unit}）</label>
        <div class="stepper"><button type="button" data-act="step" data-for="reps" data-d="-1">−1</button>
        <input id="reps" type="number" inputmode="numeric" step="1" min="1" value="${base?.reps ?? ''}">
        <button type="button" data-act="step" data-for="reps" data-d="1">＋1</button></div></div>
      <p class="error" id="formerror" role="alert"></p>
      <button class="primary" type="submit">${editing ? 'この内容に直す' : `${rows.length + 1} セット目を記録する`}</button>
      ${editing ? '<button type="button" data-act="canceledit">直すのをやめる</button>' : ''}
    </form>`}
    <label class="memobox">メモ（痛み・手ごたえなど）
      <textarea id="memo" rows="2" maxlength="${S.LIMITS.memoMax}">${esc(S.getMemo(sets, ui.date, id))}</textarea>
    </label>
    <button class="finish" type="button" data-act="finish">記録を完了する</button>`;
}

// ---------- スプリント8のタイマー ----------

// 開始ボタンを押してからの秒数
// 端末の時計で数える（画面が消えて止まっていた間も、戻ったら実際の時刻に合わせるため）
const elapsed = () => (Date.now() - tm.start) / 1000;
const PHASE_NAME = { ready: '準備', run: '全力', rest: '休憩', done: '終了' };

function viewSprint() {
  if (tm.mode === 'run') {
    return `<section class="sprint running" id="sprint">${sprintNow()}
      <button type="button" class="stop" data-act="sprintstop">中止</button>
      <p class="note">画面はつけたままにしてください（ロック中や別のアプリでは音が鳴りません）。</p></section>`;
  }
  if (tm.mode === 'confirm') {
    return `<form id="sprintform" class="setform sprint" novalidate>
      <p class="big">${tm.done}本で記録しますか？</p>
      <div class="field"><label for="rounds">走り終えた本数（本）</label>${roundsStepper(tm.done)}</div>
      <p class="error" id="formerror" role="alert"></p>
      <button class="primary" type="submit">この本数で記録する</button>
      <button type="button" data-act="sprintdiscard">記録しない</button>
    </form>`;
  }
  const n = tm.rounds ?? T.defaultRounds(sets, ui.date);
  return `<form id="sprintstart" class="setform sprint" novalidate>
    <p class="note">全力 ${T.SPRINT.run} 秒 → 休憩 ${T.SPRINT.rest} 秒を、決めた本数くり返します。始まる前に ${T.SPRINT.ready} 秒の準備があります。</p>
    <div class="field"><label for="rounds">走る本数（本）</label>${roundsStepper(n)}</div>
    <p class="error" id="formerror" role="alert">${esc(tm.error)}</p>
    <button class="primary" type="submit">タイマーを開始する</button>
  </form>`;
}

const roundsStepper = (v) => `<div class="stepper"><button type="button" data-act="step" data-for="rounds" data-d="-1">−1</button>
  <input id="rounds" type="number" inputmode="numeric" step="1" min="1" max="${T.SPRINT.maxRounds}" value="${v}">
  <button type="button" data-act="step" data-for="rounds" data-d="1">＋1</button></div>`;

// 動いている間の表示（区切りの名前・残り秒・何本目か）
function sprintNow() {
  const p = T.phaseAt(tm.rounds, elapsed());
  const which = p.phase === 'run' ? `${p.round}本目` : p.phase === 'rest' ? `${p.round}本目のあと` : '';
  const resume = soundOff() ? '<button type="button" class="resume" data-act="sprintsound">音が止まっています。タップで音を再開</button>' : '';
  return `<div id="sprintnow"><div class="phase ${p.phase}"><b>${PHASE_NAME[p.phase]}</b><span class="sec">${p.remaining}</span>
    <span class="which">${which}　全 ${tm.rounds} 本</span></div>${resume}</div>`;
}

// 音。iPhone のマナーモードでも鳴るよう、対応している端末では「再生」の扱いにする
let audio = null;
// ボタンを押したときに呼ぶ（iPhone は、押した操作の中でないと音を始められない）
function audioReady() {
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* 古い端末は扱いを変えられない */ }
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state !== 'running') audio.resume().catch(() => {}).finally(refreshNow);
  } catch { audio = null; } // 音を出せない端末では、音なしでタイマーだけ動かす
}
// タイマーが終わったら、ほかのアプリの音（音楽など）の扱いを元に戻す
function audioRelease() {
  try { if (navigator.audioSession) navigator.audioSession.type = 'auto'; } catch { /* 何もしない */ }
}
const soundOff = () => !audio || audio.state !== 'running';
function refreshNow() {
  const el = document.getElementById('sprintnow');
  if (el && tm.mode === 'run') el.outerHTML = sprintNow();
}
function tone(freq, start, len) {
  const o = audio.createOscillator(), g = audio.createGain();
  o.frequency.value = freq; o.type = 'square';
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(0.5, start + 0.01);
  g.gain.setValueAtTime(0.5, start + len - 0.03);
  g.gain.exponentialRampToValueAtTime(0.0001, start + len);
  o.connect(g).connect(audio.destination);
  o.start(start); o.stop(start + len + 0.02);
}
function sound(type) {
  if (!audio) return;
  const t = audio.currentTime + 0.02;
  if (type === 'tick') tone(880, t, 0.12); // 短いピッ
  else if (type === 'go') tone(1320, t, 0.7); // 長いピー
  else if (type === 'rest') { tone(660, t, 0.15); tone(660, t + 0.25, 0.15); } // ピッピッ
  else if (type === 'end') { tone(880, t, 0.2); tone(1100, t + 0.25, 0.2); tone(1320, t + 0.5, 0.5); } // 終了
}

// 画面が自動で消えないようにする（対応していない端末では何もしない）
let wakeLock = null; // 取れた消灯止め
let wakeAsk = null; // 頼んでいる途中の消灯止め
async function keepAwake(on) {
  try {
    if (on && !wakeLock && !wakeAsk && 'wakeLock' in navigator) {
      wakeAsk = navigator.wakeLock.request('screen');
      const lock = await wakeAsk;
      wakeAsk = null;
      lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = null; });
      // 頼んでいる間にタイマーが止まっていたら、すぐ手放す
      if (tm.mode === 'run') wakeLock = lock; else await lock.release();
    } else if (!on && wakeLock) { const lock = wakeLock; wakeLock = null; await lock.release(); }
  } catch { wakeAsk = null; }
}

function sprintStart(rounds) {
  audioReady();
  const plan = T.beeps(rounds);
  tm = { mode: 'run', rounds, start: Date.now(), date: ui.date, next: 0, tick: null, done: 0, error: '', plan };
  keepAwake(true);
  tm.tick = setInterval(sprintTick, 100);
  route();
  document.getElementById('sprint')?.scrollIntoView({ block: 'start' });
}

function sprintTick() {
  const t = elapsed();
  // 予定の時刻を過ぎた音を鳴らす。1 秒より遅れたもの（画面を閉じていた間など）は鳴らさずに飛ばす
  while (tm.next < tm.plan.length && tm.plan[tm.next].at <= t) {
    if (t - tm.plan[tm.next].at < 1) sound(tm.plan[tm.next].type);
    tm.next += 1;
  }
  if (t >= T.totalSec(tm.rounds)) { sprintEnd(tm.rounds); return; }
  refreshNow();
}

// タイマーを止める。done 本が 1 以上なら記録の確認へ、0 なら本数を決める画面へ戻る
function sprintEnd(done) {
  clearInterval(tm.tick);
  keepAwake(false);
  audioRelease();
  tm = done > 0 ? { ...tm, mode: 'confirm', done, tick: null } : { ...tm, mode: 'idle', tick: null, error: '' };
  route();
}

// その日にやった種目とセットを 1 枚にまとめた画面
function viewDay() {
  const day = S.byDate(sets).find((d) => d.date === ui.date);
  const items = (day?.items || []).filter((i) => i.rows.length || i.memo);
  const title = `${ui.date === S.todayStr() ? '今日' : dateLabel(ui.date)}の記録`;
  if (!items.length) {
    return `<h2>${title}</h2><p class="empty">この日の記録はまだありません。</p>
      <a class="btnlink primary" href="#/">種目を選んで記録する</a>`;
  }
  const setCount = items.reduce((n, i) => n + i.rows.length, 0);
  return `
    <h2>${title}</h2>
    <p class="daysum">${ui.date}　${items.filter((i) => i.rows.length).length} 種目・${setCount} セット</p>
    ${items.map((i) => {
      const e = exOf(i.ex);
      return `<a class="dayitem" href="#/ex/${esc(i.ex)}">
        ${e?.img ? `<img src="${esc(e.img)}" alt="">` : ''}
        <div><b>${esc(e?.name || i.ex)}</b>
          <ol>${i.rows.map((r) => `<li>${esc(S.setText(r, e))}</li>`).join('')}</ol>
          ${i.memo ? `<span class="memo">メモ：${esc(i.memo)}</span>` : ''}
        </div><span class="fix">直す ›</span></a>`;
    }).join('')}
    <a class="btnlink primary" href="#/">別の種目を記録する</a>`;
}

function viewHistory() {
  const days = S.byDate(sets).filter((d) => d.items.some((i) => i.rows.length || i.memo));
  if (!days.length) return '<h2>履歴</h2><p class="empty">まだ記録がありません。</p>';
  return '<h2>履歴</h2>' + days.map((d) => `
    <section class="day">
      <h3>${d.date}（${dateLabel(d.date).slice(-2, -1)}）<button data-act="goto" data-date="${d.date}">この日を直す</button></h3>
      ${d.items.map((i) => {
        const e = exOf(i.ex);
        return `<div class="hrow"><b>${esc(e?.name || i.ex)}</b><span>${i.rows.map((r) => esc(S.setText(r, e))).join('、')}</span>${i.memo ? `<span class="memo">メモ：${esc(i.memo)}</span>` : ''}</div>`;
      }).join('')}
    </section>`).join('');
}

function settingsInfo() {
  const t = (iso) => (iso ? new Date(iso).toLocaleString('ja-JP') : 'まだありません');
  return `
      <dt>端末の中の記録</dt><dd>${sets.filter((r) => !r.deleted).length} 件（未送信 ${S.unsynced(sets).length} 件）</dd>
      <dt>最後に送受信できた時刻</dt><dd>${t(cfg.lastSyncAt)}</dd>
      <dt>PC が最後に取り込んだ時刻</dt><dd>${t(cfg.pcAt)}</dd>
      <dt>圏外で使う準備</dt><dd id="ready">確認中…</dd>
      <dt>版</dt><dd>${APP_VERSION}</dd>`;
}

function viewSettings() {
  return `
    <h2>設定</h2>
    <p class="note">この画面は、ホーム画面のアイコンから開いた状態で設定してください（Safari で開いたときの設定は、アイコンから開いたときには引き継がれません）。</p>
    <form id="cfgform" class="cfgform">
      <label>送り先の URL<input id="url" type="url" inputmode="url" autocomplete="off" autocapitalize="off" value="${esc(cfg.url)}" placeholder="https://script.google.com/macros/s/…/exec"></label>
      <label>合言葉<input id="token" type="password" autocomplete="off" autocapitalize="off" value="${esc(cfg.token)}"></label>
      <button class="primary" type="submit">保存して通信テスト</button>
      <p id="cfgresult" role="status"></p>
    </form>
    <dl class="info">${settingsInfo()}
    </dl>
    <p class="note">未送信の記録が残っているあいだは、ホーム画面のアイコンを消さないでください（端末の中の記録も消えます）。</p>
    <p class="note">絵の一部は「いらすとや」の素材です。</p>`;
}

async function showReady() {
  const ready = await isReady(globalThis.caches).catch(() => false);
  const el = document.getElementById('ready');
  if (el) el.textContent = readyText(ready);
}

function route() {
  const hash = location.hash || '#/';
  const [, page, id] = hash.split('/');
  document.querySelectorAll('nav a').forEach((a) => a.classList.toggle('on', a.dataset.page === (page || 'home') || ((page === 'ex' || page === 'day') && a.dataset.page === 'home')));
  if (page === 'ex') $app.innerHTML = viewExercise(id);
  else if (page === 'day') $app.innerHTML = viewDay();
  else if (page === 'history') $app.innerHTML = viewHistory();
  else if (page === 'settings') { $app.innerHTML = viewSettings(); showReady(); }
  else $app.innerHTML = viewHome();
  $app.dataset.page = page || 'home';
  $app.dataset.ex = page === 'ex' ? id : '';
  document.body.classList.toggle('timing', tm.mode === 'run');
  renderBar();
}

// ---------- 操作 ----------

function num(id) {
  const el = document.getElementById(id);
  if (!el || el.value.trim() === '') return null;
  return Number(el.value);
}

document.addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  if (act === 'sync') sync();
  else if (act === 'group') { ui.group = b.dataset.id; route(); }
  else if (act === 'step') {
    const el = document.getElementById(b.dataset.for);
    let v = Math.max(0, (Number(el.value) || 0) + Number(b.dataset.d));
    if (el.max) v = Math.min(Number(el.max), v);
    if (el.min) v = Math.max(Number(el.min), v);
    el.value = String(Math.round(v * 100) / 100);
  } else if (act === 'edit') { ui.editId = b.dataset.id; route(); }
  else if (act === 'canceledit') { ui.editId = null; route(); }
  else if (act === 'del') {
    if (!confirm('このセットを消しますか？')) return;
    sets = S.deleteSet(sets, b.dataset.id);
    if (ui.editId === b.dataset.id) ui.editId = null;
    save(); route(); syncSoon();
  } else if (act === 'finish') {
    // 入力中のメモを先に保存してから、その日の記録の画面へ移り、すぐ送る
    const memo = document.getElementById('memo');
    if (memo) sets = S.setMemo(sets, ui.date, $app.dataset.ex, memo.value);
    ui.editId = null;
    save();
    location.hash = '#/day';
    sync();
  } else if (act === 'sprintstop') {
    const done = T.doneRounds(tm.rounds, elapsed()); // 押した瞬間の本数で数える
    if (!confirm('タイマーをやめますか？')) return;
    sprintEnd(done);
  } else if (act === 'sprintsound') {
    audioReady();
  } else if (act === 'sprintdiscard') {
    if (!confirm('この本数を記録せずに終わりますか？')) return;
    tm = { ...tm, mode: 'idle' };
    route();
  } else if (act === 'goto') { ui.date = b.dataset.date; ui.editId = null; location.hash = '#/'; route(); }
});

document.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  if (ev.target.id === 'setform') {
    const e = exOf($app.dataset.ex);
    const input = { weight: e.kind === 'body' ? null : num('weight'), reps: num('reps') };
    const err = S.checkSet(input, e.kind) || (e.timer ? T.checkRounds(input.reps) : null);
    if (err) { document.getElementById('formerror').textContent = err; return; }
    sets = ui.editId ? S.editSet(sets, ui.editId, input) : S.addSet(sets, { date: ui.date, ex: e.id, ...input });
    ui.editId = null;
    save(); route(); syncSoon();
  } else if (ev.target.id === 'sprintstart') {
    const n = num('rounds');
    tm.error = T.checkRounds(n) || '';
    if (tm.error) { document.getElementById('formerror').textContent = tm.error; return; }
    tm.rounds = n;
    sprintStart(n);
  } else if (ev.target.id === 'sprintform') {
    const n = num('rounds');
    const err = T.checkRounds(n);
    if (err) { document.getElementById('formerror').textContent = err; return; }
    sets = S.addSet(sets, { date: tm.date ?? ui.date, ex: $app.dataset.ex, weight: null, reps: n }); // 走り始めた日で記録
    tm = { ...tm, mode: 'idle', rounds: n };
    save(); route(); syncSoon();
  } else if (ev.target.id === 'cfgform') {
    const out = document.getElementById('cfgresult');
    cfg.url = document.getElementById('url').value.trim();
    cfg.token = document.getElementById('token').value.trim();
    save();
    if (!cfg.url || !cfg.token) { out.textContent = '保存しました（送り先が空なので、通信テストはしていません）。'; renderBar(); return; }
    out.textContent = '通信テスト中…';
    try {
      await Y.withTimeout(post, { action: 'ping' });
      out.textContent = '通信テストに成功しました。続けて記録を送受信します。';
      sync();
    } catch (e) {
      out.textContent = '通信テストに失敗しました：' + e.message;
    }
    renderBar();
  }
});

document.addEventListener('change', (ev) => {
  if (ev.target.id === 'date') {
    ui.date = ev.target.value || S.todayStr();
    ui.editId = null;
    route();
  } else if (ev.target.id === 'memo') {
    sets = S.setMemo(sets, ui.date, $app.dataset.ex, ev.target.value);
    save(); renderBar(); syncSoon();
  }
});

window.addEventListener('hashchange', () => {
  // タイマーが動いている間は、ほかの画面へ移らない（移ると中止ボタンが見えなくなるため）
  if (tm.mode === 'run') {
    if (location.hash !== '#/ex/' + T.SPRINT.ex) history.replaceState(null, '', '#/ex/' + T.SPRINT.ex);
    route();
    document.getElementById('sprint')?.scrollIntoView({ block: 'start' });
    return;
  }
  ui.editId = null; route(); window.scrollTo(0, 0);
});
// 開いたまま日付が変わっていたら、「今日」を選んでいた場合は新しい今日にする
function rollDate() {
  const today = S.todayStr();
  if (today === ui.today) return;
  if (ui.date === ui.today) { ui.date = today; ui.editId = null; }
  ui.today = today;
  keepInputs(document, route);
}
window.addEventListener('online', sync);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (tm.mode === 'run') { keepAwake(true); audioReady(); } // 戻ってきたら画面の消灯止めと音をやり直す
  else rollDate();
  sync();
});

// 端末への保存を受け持つ仕組み（sw.js）。新しい版が無いかは、開くたびと戻ってきたときに確かめる
function registerSw() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
  // 保存が終わったら、設定画面の表示を直す。端末の保存が消えていたら、取り直しを頼む
  navigator.serviceWorker.ready.then((r) => { r.active?.postMessage('save'); showReady(); }).catch(() => {});
  navigator.serviceWorker.addEventListener('message', showReady);
  navigator.serviceWorker.addEventListener('controllerchange', showReady);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') navigator.serviceWorker.getRegistration().then((r) => r?.update()).catch(() => {});
  });
}

async function start() {
  registerSw();
  try {
    const [d, svg] = await Promise.all([
      fetch('exercises.json').then((r) => r.json()),
      fetch('img/body.svg').then((r) => r.text()),
    ]);
    data = d;
    bodySvg = svg.replace(/<!--[\s\S]*?-->/g, '');
  } catch (e) {
    $app.innerHTML = `<p class="empty">種目の一覧を読み込めませんでした。電波のある場所で 1 度開いてください。</p>`;
    return;
  }
  route();
  sync();
  Y.startRetry(syncer, { pending: () => S.unsynced(sets).length, isVisible: () => document.visibilityState === 'visible' });
}
start();
