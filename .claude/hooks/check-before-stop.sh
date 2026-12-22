#!/usr/bin/env bash
# Stop フック: 完了前に npm test を通す
input="$(cat)"
# やり直しの回数は共通の stop-check.js が数える（ここでは数えない）

repo_dir="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}"
cd "$repo_dir" || { echo "リポジトリのフォルダに移れません: $repo_dir" >&2; exit 2; }

# 未コミットの変更が無く、HEAD もセッション開始時（または前回の合格時）と同じときだけ飛ばす
session_id="$(printf '%s' "$input" | sed -n 's/.*"session_id"[[:space:]]*:[[:space:]]*"\([A-Za-z0-9_-]*\)".*/\1/p')"
base_file="$(git rev-parse --absolute-git-dir 2>/dev/null)/claude-base-${session_id:-unknown}"
head_now="$(git rev-parse HEAD 2>/dev/null)"
if [ -z "$(git status --porcelain 2>/dev/null)" ] && [ "$(cat "$base_file" 2>/dev/null)" = "$head_now" ]; then
  exit 0
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "npm が見つからないため確認できません（合格扱いにしません）" >&2
  exit 2
fi
# ライブラリを使うリポジトリだけ node_modules を求める（使わないものは無くてもテストできる）
if node -e "const p=require('./package.json');process.exit(Object.keys({...p.dependencies,...p.devDependencies}).length?0:1)" && [ ! -d node_modules ]; then
  echo "node_modules がありません。worktree なら npm ci を実行してから完了にしてください" >&2
  exit 2
fi

out="$(npm test --silent 2>&1)"
if [ $? -ne 0 ]; then
  { echo "テストが失敗しています。直してから完了にしてください。確定テストの誤りの報告や相談のために止まる場合は、落ちているテスト名を書いて終えてかまいません。"; echo "$out"; } >&2
  exit 2
fi

# 合格したコミットを新しい基準にする（次のターンで同じテストを繰り返さない）
printf '%s\n' "$head_now" > "$base_file" 2>/dev/null
exit 0
