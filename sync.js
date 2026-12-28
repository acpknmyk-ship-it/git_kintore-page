// 記録の送受信の段取り。画面には依存しない（node --test で確かめる）。
import * as S from './store.js';

export const TIMEOUT_MS = 30000; // 返事をこれ以上は待たない
export const RETRY_MS = 30000; // 未送信があれば、開いている間はこの間隔で送り直す
const CHUNK = 200; // 1 回の送信で送る行数の上限

/** 時間切れつきで send(body, signal) を呼ぶ */
export async function withTimeout(send, body, ms = TIMEOUT_MS) {
  const ctrl = new AbortController();
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => { ctrl.abort(); reject(new Error('電波が弱く送れませんでした')); }, ms);
  });
  try {
    return await Promise.race([send(body, ctrl.signal), late]);
  } finally {
    clearTimeout(timer);
  }
}

export function createSyncer({ getSets, setSets, getCfg, save, send, isOnline, onStart, onEnd, timeoutMs = TIMEOUT_MS }) {
  let again = false; // 送信中にもう一度頼まれた
  let changed = false; // 受け取った内容で、画面に出る中身が変わった
  const shown = () => getSets().map((r) => `${r.id} ${r.updated_at} ${r.deleted}`).sort().join('\n');

  async function once() {
    const cfg = getCfg();
    let pending = S.unsynced(getSets()).map(S.toWire);
    do {
      const part = pending.slice(0, CHUNK);
      pending = pending.slice(CHUNK);
      const json = await withTimeout(send, { action: 'sync', since: cfg.cursor || '', rows: part }, timeoutMs);
      const before = shown();
      setSets(S.mergeRemote(S.markSynced(getSets(), part), json.rows || []));
      if (shown() !== before) changed = true;
      cfg.cursor = json.cursor || cfg.cursor;
      cfg.pcAt = json.pc_at || cfg.pcAt;
      cfg.lastSyncAt = new Date().toISOString();
      save();
    } while (pending.length);
  }

  const syncer = {
    syncing: false,
    error: '',
    async run() {
      if (syncer.syncing) { again = true; return; }
      if (!getCfg().url || !getCfg().token) return;
      syncer.syncing = true; syncer.error = ''; changed = false;
      onStart();
      try {
        do { again = false; await once(); } while (again);
      } catch (e) {
        again = false;
        syncer.error = !isOnline() ? '電波がありません' : e instanceof TypeError ? '送り先につながりませんでした' : e.message;
      } finally {
        syncer.syncing = false;
        onEnd({ changed });
      }
    },
  };
  return syncer;
}

/** 開いている間、未送信があれば送り直す（iPhone は閉じている間は送れない） */
export function startRetry(syncer, { pending, isVisible, setTimer = setInterval }) {
  setTimer(() => (pending() && isVisible() ? syncer.run() : undefined), RETRY_MS);
}

/** 上の帯に出す文と色 */
export function barState({ configured, syncing, pending, error }) {
  if (!configured) return { cls: 'warn', text: `送り先が未設定です（端末の中だけに保存：${pending} 件）` };
  if (syncing) return { cls: 'info', text: '送信中…' };
  if (pending > 0) return { cls: 'warn', text: `未送信 ${pending} 件${error ? '：' + error : ''}` };
  if (error) return { cls: 'warn', text: `受信できませんでした：${error}` };
  return { cls: 'ok', text: 'すべて送信済み' };
}
