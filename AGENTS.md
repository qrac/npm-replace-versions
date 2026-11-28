# 開発ルール

- 作業を始める前に [仕様と進捗](context/README.md) を読む。CLI の挙動や検証結果が変わったら、該当箇所を更新する。
- 実装は ECMAScript Modules (ESM) の JavaScript と JSDoc で書く。TypeScript は型チェックに使い、配布用の JavaScript は生成しない。
- 実行時は Node.js 標準 API を使う。開発時の確認は `npm run typecheck` と `npm test` で行う。
- バージョンの変更内容を表示し、利用者の確認を受けてから書き込む。探索対象の指定にかかわらず `node_modules` 以下は除外する。
- CLI の使い方が変わったら README を更新する。
