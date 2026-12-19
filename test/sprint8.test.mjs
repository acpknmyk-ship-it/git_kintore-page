// スプリント8のタイマーと記録（期待値の表 #1〜#16。#15・#17 は画面で確かめる）
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import * as T from '../sprint.js';
import * as S from '../store.js';

test('#1 本数 8・開始から 0 秒は「準備」で残り 5 秒', () => {
  assert.deepEqual(T.phaseAt(8, 0), { phase: 'ready', round: 0, remaining: 5 });
});

test('#2 本数 8・5 秒たつと「全力」の 1 本目で残り 30 秒', () => {
  assert.deepEqual(T.phaseAt(8, 5), { phase: 'run', round: 1, remaining: 30 });
});

test('#3 本数 8・35 秒たつと 1 本目のあとの「休憩」で残り 90 秒', () => {
  assert.deepEqual(T.phaseAt(8, 35), { phase: 'rest', round: 1, remaining: 90 });
});

test('#4 本数 8・125 秒たつと「全力」の 2 本目', () => {
  assert.deepEqual(T.phaseAt(8, 125), { phase: 'run', round: 2, remaining: 30 });
});

test('#5 本数 8 の全体は 875 秒で、そこで「終了」', () => {
  assert.equal(T.totalSec(8), 875);
  assert.equal(T.phaseAt(8, 874).phase, 'run');
  assert.equal(T.phaseAt(8, 875).phase, 'done');
});

test('#6 本数 3 の全体は 275 秒', () => {
  assert.equal(T.totalSec(3), 275);
});

test('#7 本数 1 は 35 秒で終わり、休憩がない', () => {
  assert.equal(T.totalSec(1), 35);
  assert.equal(T.phaseAt(1, 34).phase, 'run');
  assert.equal(T.phaseAt(1, 35).phase, 'done');
  assert.ok(!T.beeps(1).some((b) => b.type === 'rest'));
});

test('#8 本数 2 の音の予定', () => {
  assert.deepEqual(T.beeps(2), [
    { at: 2, type: 'tick' }, { at: 3, type: 'tick' }, { at: 4, type: 'tick' },
    { at: 5, type: 'go' },
    { at: 32, type: 'tick' }, { at: 33, type: 'tick' }, { at: 34, type: 'tick' },
    { at: 35, type: 'rest' },
    { at: 122, type: 'tick' }, { at: 123, type: 'tick' }, { at: 124, type: 'tick' },
    { at: 125, type: 'go' },
    { at: 152, type: 'tick' }, { at: 153, type: 'tick' }, { at: 154, type: 'tick' },
    { at: 155, type: 'end' },
  ]);
});

test('#9 2 本目の全力を 10 秒走ってやめると、走り終えた本数は 1', () => {
  assert.equal(T.doneRounds(8, 125 + 10), 1);
});

test('#10 3 本目のあとの休憩中にやめると、走り終えた本数は 3', () => {
  assert.equal(T.doneRounds(8, 275), 3);
  assert.equal(T.doneRounds(8, 300), 3);
});

test('#11 準備中にやめると、走り終えた本数は 0', () => {
  assert.equal(T.doneRounds(8, 3), 0);
});

test('#12 本数が 1〜8 の整数でなければ理由の文を返す', () => {
  const msg = '本数は 1〜8 で入れてください';
  for (const bad of [0, 9, 2.5, null, NaN]) assert.equal(T.checkRounds(bad), msg, String(bad));
  assert.equal(T.checkRounds(1), null);
  assert.equal(T.checkRounds(8), null);
});

test('#13 種目の一覧に、区分「走る」のスプリント8（自重・本）がある', () => {
  const data = JSON.parse(readFileSync(new URL('../exercises.json', import.meta.url), 'utf8'));
  const e = data.exercises.find((x) => x.id === 'sprint8');
  assert.ok(e, 'sprint8 が無い');
  assert.equal(e.name, 'スプリント8');
  assert.equal(e.kind, 'body');
  assert.equal(e.unit, 'hon');
  assert.equal(data.groups.find((g) => g.id === e.group)?.name, '走る');
  assert.ok(e.img && existsSync(new URL('../' + e.img, import.meta.url)), '絵のファイルが無い');
});

test('#14 本数の最初の値は前回の本数、初めてなら 4', () => {
  assert.equal(T.defaultRounds([], '2026-01-10'), 4);
  let sets = S.addSet([], { date: '2026-01-05', ex: 'sprint8', weight: null, reps: 6 }, new Date('2026-01-05T10:00:00Z'));
  assert.equal(T.defaultRounds(sets, '2026-01-10'), 6);
});

test('#16 スプリント8の記録は「8本」と表示する', () => {
  assert.equal(S.setText({ weight: null, reps: 8 }, { unit: 'hon' }), '8本');
});
