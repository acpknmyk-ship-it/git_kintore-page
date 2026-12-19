// スプリント8のタイマーの計算。画面にも音にも依存しない（node --test で確かめる）。
//
// 流れ：準備 5 秒 → 全力 30 秒 → 休憩 90 秒 → 全力 30 秒 → … → 最後の全力 30 秒で終了。
// 最後の 1 本のあとには休憩を入れない。時間は「開始ボタンを押してからの秒数」で数える。
import { lastSession } from './store.js';

export const SPRINT = { ex: 'sprint8', ready: 5, run: 30, rest: 90, maxRounds: 8, firstRounds: 4 };
const { ready: READY, run: RUN, rest: REST } = SPRINT;

/** n 本目の全力が始まる秒（n は 1 から） */
const runStart = (n) => READY + (n - 1) * (RUN + REST);

/** 本数の確かめ。問題があれば理由の文、なければ null */
export function checkRounds(n) {
  if (!Number.isInteger(n) || n < 1 || n > SPRINT.maxRounds) return `本数は 1〜${SPRINT.maxRounds} で入れてください`;
  return null;
}

/** 全体の長さ（秒） */
export function totalSec(rounds) {
  return runStart(rounds) + RUN;
}

/**
 * 開始から t 秒のときの状態。
 *   phase      'ready'（準備）／'run'（全力）／'rest'（休憩）／'done'（終了）
 *   round      何本目か（準備は 0。休憩は、直前に走った本の番号）
 *   remaining  その区切りの残り秒（切り上げ）
 */
export function phaseAt(rounds, t) {
  if (t >= totalSec(rounds)) return { phase: 'done', round: rounds, remaining: 0 };
  if (t < READY) return { phase: 'ready', round: 0, remaining: Math.ceil(READY - t) };
  const n = Math.floor((t - READY) / (RUN + REST)) + 1; // いま何本目の「全力＋休憩」か
  const inCycle = t - runStart(n);
  if (inCycle < RUN) return { phase: 'run', round: n, remaining: Math.ceil(RUN - inCycle) };
  return { phase: 'rest', round: n, remaining: Math.ceil(RUN + REST - inCycle) };
}

/** 開始から t 秒でやめたとき、全力 30 秒を最後まで走り終えた本数 */
export function doneRounds(rounds, t) {
  let n = 0;
  while (n < rounds && runStart(n + 1) + RUN <= t) n += 1;
  return n;
}

/**
 * 音の予定（開始からの秒と音の種類）。
 *   tick  切り替わる 3・2・1 秒前の短いピッ
 *   go    全力の始まりの長いピー
 *   rest  休憩の始まりのピッピッ
 *   end   終了の音
 */
export function beeps(rounds) {
  const out = [];
  const pre = (at) => { for (const s of [3, 2, 1]) out.push({ at: at - s, type: 'tick' }); };
  for (let n = 1; n <= rounds; n += 1) {
    pre(runStart(n));
    out.push({ at: runStart(n), type: 'go' });
    pre(runStart(n) + RUN);
    out.push({ at: runStart(n) + RUN, type: n === rounds ? 'end' : 'rest' });
  }
  return out;
}

/** 本数の最初の値：前回の本数。初めてなら 4 */
export function defaultRounds(sets, beforeDate) {
  const last = lastSession(sets, SPRINT.ex, beforeDate);
  const reps = last?.rows.at(-1)?.reps;
  return checkRounds(reps) ? SPRINT.firstRounds : reps;
}
