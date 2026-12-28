// 圏外で使う準備ができたかの確かめと、画面を作り直すときに入力を守る仕組み。

const READY = '__ready'; // 全部保存できたしるし。sw.js と同じ名前

/** このアプリの保存場所のどれかに、全部保存できたしるしがあるか */
export async function isReady(cacheStorage) {
  if (!cacheStorage) return false;
  for (const name of await cacheStorage.keys()) {
    if (name.startsWith('kintore-') && await (await cacheStorage.open(name)).match(READY)) return true;
  }
  return false;
}

export const readyText = (ready) => (ready ? '圏外でも使えます' : '圏外で使う準備ができていません。電波のある所で開いてください');

/** render で画面を作り直す。書きかけの入力欄の値と、選んでいた欄は元に戻す */
export function keepInputs(root, render) {
  const fields = () => [...root.querySelectorAll('input[id], textarea[id]')];
  const dirty = fields().filter((f) => f.value !== f.defaultValue).map((f) => [f.id, f.value]);
  const focused = root.activeElement?.id;
  render();
  for (const [id, value] of dirty) {
    const el = root.querySelector(`#${id}`);
    if (el) el.value = value;
  }
  if (focused) root.querySelector(`#${focused}`)?.focus();
}
