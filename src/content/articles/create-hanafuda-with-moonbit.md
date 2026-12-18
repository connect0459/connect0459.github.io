---
title: '年末年始は花札をやろう！MoonBitで花札ゲームを書く'
description: 'オンラインで花札の「こいこい」を遊べるゲームをMoonBitで実装しました。ロジックをMoonBit、ランタイムに触れる部分をTypeScriptに分担した構成と、列挙型・Result・トレイトなど、MoonBitで書いて嬉しかった点をまとめます。'
pubDate: 2026-12-18
---

年末も近づいてきましたので、実家に帰る方が増えてくる時期ですね。ですが皆さん、地元で年末年始を快適に過ごす準備は十分にできていますでしょうか？

お正月に家族や親戚と集まって遊ぶのが定番の *Traditional Japanese Games* といえばなんでしょうか。そう、 **花札** ですね。家族団欒の中で遊ぶものといえば花札ではないでしょうか。

しかし、花札は旅先にたまに持っていく程度のもので、時には持ち歩くのを忘れてしまうこともあります。花札が見つからない！花札を実家に持って帰ってくるのを忘れた！そういった経験で困ったことが誰しも一度はあるのではないでしょうか？ありますよね？

<span style="font-weight: bold;font-size: 2.5em;">そう、あるんですよ。</span>

そんな困り事を解消すべく、オンラインで花札の「こいこい」を遊べるゲームを [MoonBit](https://www.moonbitlang.com/) で実装してみました。

## 作ったもの

冗談はさておき、2026年12月時点で MoonBit は v1 の RC 版が公開されています。列挙型やトレイト、非同期処理など、アプリを書くための機能は一通り揃ってきています。

https://www.moonbitlang.com/blog/moonbit-1-0-rc

そこで、 MoonBit で Web アプリをどの程度作れるのかを試す目的で、ゲーム形式で遊べるものを作ってみました。 CPU との対戦と、2人でのオンライン対戦ができます。

https://kagetsu.connect0459.workers.dev/

デザイン周りは Gemini さんに原案を出してもらってから CSS に落としています。花札の画像は Wikimedia Commons から [FLOWER-CARDS](https://commons.wikimedia.org/wiki/File:FLOWER-CARDS_(1910)_-_illustration_-_page_321.png?uselang=ja) を拝借しました。

## 構成

構成は次の通りです。

```txt
.
├── src-mbt/             # ← MoonBit
│   ├── card/            # 札・デッキ
│   ├── yaku/            # 役の判定と得点
│   ├── game/            # 1ラウンド・1試合のルール
│   ├── cpu/             # CPUの戦略
│   ├── app/             # CPU対戦の画面遷移とコマンド
│   ├── online/          # 人間2人のオンライン対戦
│   ├── view/            # ゲームを描画
│   ├── web/             # ブラウザの入口（js専用）
│   └── edge/            # JavaScriptのホストから呼ぶサーバー用の関数群
├── src/                 # ← TypeScript
│   ├── client/          # ページのエントリとCSS
│   ├── shared/          # クライアントとWorkerで共有する設定
│   └── worker/          # Cloudflare Workers
├── public/              # 静的アセット
├── tests/               # MoonBitのビルドやブラウザを必要とするテスト
│   ├── integration/
│   └── e2e/
├── scripts/             # ブラウザ操作ツールなど
├── .github/             # CI・デプロイ
├── index.html
├── moon.mod
├── vite.config.ts
├── vitest.config.ts
├── cloudflare.config.ts
├── package.json
└── justfile
```

行数を数えると、テストを除いた MoonBit が約6,800行、 `src/worker/` と `src/shared/` の TS が約1,200行でした。ロジックの大部分は MoonBit に載っています。

## クライアントロジック

クライアントは UI ライブラリも DOM ライブラリも使っていません。 `view` パッケージが状態を受け取って HTML の文字列を返し、 `web` パッケージがそれをブラウザに描画する素朴な作りにしました。

```moonbit
// view: 状態 → マークアップ
pub fn render(app : @app.App) -> String
```

ボタンには `data-action="play:12"` のように操作を表す属性を付けておき、クリックされたらその文字列を `app` に渡してコマンドに戻します。画面が文字列なので、画面・表示言語・状態の組み合わせを、 DOM なしの普通のテストで検証できます。「 CPU の手札が HTML に現れない」といった検査もこの形でテストしています。

クリックから再描画までのデータフローは次の通りです。 MoonBit で書いた部分は `app` / `view` / `web` で、ブラウザが関わるのは `web` の `extern "js"` を通した部分だけです。

```mermaid
sequenceDiagram
    actor P as プレイヤー
    participant B as ブラウザ(DOM)
    participant W as web (extern js)
    participant A as app
    participant V as view

    P->>B: 札をクリック
    B->>W: on_action("play:12")
    W->>A: 文字列をコマンドに変換して適用
    A-->>W: 新しい状態
    W->>V: render(状態)
    V-->>W: HTML文字列
    W->>B: paint_animated(id, html)
    Note over W,B: 札の移動アニメーションを再生
    opt CPUの番
        W->>W: after(delay, CPUの手を打つ)
    end
```

ブラウザ API との接点は、 `extern "js"` で書いた十数個の関数です。

```moonbit
extern "js" fn storage_get(key : String) -> String =
  #|(key) => { try { return localStorage.getItem(key) || ""; } catch (e) { return ""; } }

extern "js" fn after(milliseconds : Int32, callback : () -> Unit) -> Unit =
  #|(milliseconds, callback) => { setTimeout(callback, milliseconds); }
```

DOM のバインディング方法を選ぶにあたって、なるべく依存は薄くしようと考えていたので、 MoonBit 公式やその周辺で使えるものがないか探しました。公式の `moonbitlang` パッケージには DOM を扱うものが（ざっと見たところ）なく、 webapi の MoonBit バインディングである `bikallem/webapi` は現行のツールチェーンと噛み合わせが悪かったのか、うまく利用できませんでした[^1]。最終的には依存を増やさず、必要な分だけを最小の `extern "js"` で書く方針にしています。

[^1]: 検証した時点では、パッケージ側が旧形式の `moon.mod.json` のままで、ビルドが通らなかった。設定が悪かっただけの可能性もある。

ビルドは mizchi さん作の [vite-plugin-moonbit](https://github.com/mizchi/vite-plugin-moonbit) を使い、 Vite の通常のフローに MoonBit を載せています。

https://github.com/mizchi/vite-plugin-moonbit

```typescript
// vite.config.ts
plugins: [moonbit({ root: here("./"), target: "js", watch: false }), cloudflare()],
```

```typescript
// src/client/entry.ts: MoonBitのパッケージをそのままimportする
import "mbt:connect0459/kagetsu/web";
```

クライアント側の TS は、エントリと設定だけです。ゲームのロジックは入っていません。

## サーバーロジック

オンライン対戦は、サーバーが札の山と手札を持ち、各プレイヤーには見えてよい情報だけを送る「権威サーバー」にしました。そうしないと、相手の手札が通信から見えてしまうためです。

サーバーのルールは、 MoonBit の `online` パッケージが純粋な状態機械として持っています。部屋を表す `Hub` は、時刻と入力を引数で受け取り、新しい `Hub` と「誰に何を送るか」を返すだけで、ソケットもタイマーも持ちません。

これを Cloudflare Workers で動かします。 Workers では、状態を持つ部屋を **Durable Object** で表します。 Durable Object は、部屋コードごとに1つだけ立ち上がる、状態を持てるサーバーレスの実行単位です。 MoonBit 側は、 `edge` パッケージで文字列・数値・コールバックと、中身を TS から触らない値だけを受け渡す関数群にして、 ES Modules として出力しています。

```moonbit
#export_name("receive")
pub fn receive(
  server : Server,
  token : String,
  text : String,
  now : Double,
  send : (String, String) -> Unit,
) -> Unit {
  let (hub, outgoing) = server.hub.receive(token, text, now.to_int64())
  server.hub = hub
  deliver(send, outgoing)
}
```

```moonbit
// edge/moon.pkg
pkgtype(kind: "foreign_library")

options(
  link: { "js": { "format": "esm" } },
)
```

部屋の進行で JS 側のホストが主に呼ぶのは、 `create` ・ `join` ・ `receive` の3つです。

```typescript
import * as kagetsu from "./kagetsu.js";

const ROUNDS = 3;
const TURN_LIMIT_MS = 30000;
const CONFIRM_LIMIT_MS = 10000;
const OPEN_WINDOW_MS = 600000;
const FINISHED_GRACE_MS = 300000;

const room = kagetsu.create(
  decks,
  ROUNDS,
  TURN_LIMIT_MS,
  CONFIRM_LIMIT_MS,
  OPEN_WINDOW_MS,
  FINISHED_GRACE_MS,
  Date.now(),
);
const send = (token: string, text: string) => sockets.get(token)?.send(text);

kagetsu.join(room, token, Date.now(), send);
kagetsu.receive(room, token, "play:12", Date.now(), send);
```

まず、部屋を作る流れです。乱数は `crypto.getRandomValues` を使える TS 側が引き受け、 MoonBit は渡されたデッキと部屋コードを検証・利用します。デッキはサーバーの中に保存されるだけで、プレイヤーには送られません。

```mermaid
sequenceDiagram
    actor P as プレイヤー
    participant C as ブラウザ
    participant W as Worker (TS)
    participant D as GameRoom Durable Object (TS)
    participant E as edge (MoonBit)

    P->>C: 部屋を作る
    C->>W: POST /rooms
    W->>W: Originの検査・レート制限
    W->>W: 乱数8バイトを生成 (crypto.getRandomValues)
    W->>E: room_code(b0..b7)
    E-->>W: 部屋コード
    W->>D: create() ※部屋コードごとのDurable Object
    D->>D: 全ラウンド分のデッキをシャッフル (crypto.getRandomValues)
    D->>E: valid_decks(decks, rounds)
    E-->>D: 検証結果
    D->>E: create(decks, rounds, 各制限時間, now)
    E-->>D: 部屋 (Server)
    D->>D: デッキと設定を保存
    D-->>W: ok
    W-->>C: 部屋コード (例: KQ7MX4TP)
    Note over W,D: 同じコードの部屋が既にあれば、コードを引き直す
```

次に、プレイヤーの操作1回分が、サーバーを通る流れです。時刻・ソケット・保存は TS 側が持ち、ルールの判定は MoonBit 側の `Hub` が行います。

```mermaid
sequenceDiagram
    actor P as プレイヤー
    participant C as ブラウザ
    participant T as Worker / Durable Object (TS)
    participant E as edge (MoonBit)
    participant H as online::Hub (MoonBit)

    P->>C: 札をクリック
    C->>T: WebSocketで "play:12"
    T->>E: receive(room, token, "play:12", now, send)
    E->>H: hub.receive(token, text, now)
    H-->>E: 新しいHub と Outgoing(誰に何を送るか)
    E-->>T: send(token, text) を宛先ごとに呼ぶ
    T-->>C: 各プレイヤーが見てよい情報だけを送信
    T->>T: 状態が変わったら操作を保存し、タイマーを張り直す
```

では、 TS は何を担当しているのでしょうか。 `src/worker/` が持っているのは、 MoonBit では書かなかった以下の部分です。

| TS の担当 | 理由 |
| :--- | :--- |
| Durable Object のクラス | `DurableObject` を継承したクラスをエントリポイントからエクスポートする必要がある |
| WebSocket の接続管理 | Workers のランタイムが提供するAPIを呼ぶ |
| タイマー | 同上 |
| `crypto.getRandomValues` | デッキのシャッフルに暗号学的な乱数を使うため |
| ルーティング・レート制限・ Origin の検査 | Workers のバインディングに依存する |

ルールや判断は MoonBit 、ランタイムに触れる部分は TS という分担になりました。

ブラウザ側は DOM を扱えるパッケージがなく、必要な関数も十数個と少なかったため、自前で書きました。一方、 Workers API の MoonBit バインディングは有志の方によって公開されているものがありますが、 Workers 側の仕様変更などが発生した際に TS で書いていたほうが追従しやすいだろうと判断しました。

### 境界で払ったコスト

TS を挟むと、境界面を書く・維持するコストが発生します。

MoonBit の `Server` 型は境界を越えると不透明な値になります。 TS 側は `kagetsu.d.ts` に型を手書きで宣言しています。 MoonBit 側のシグネチャを変えたら、この宣言も追従させる必要があります。この食い違いは、 MoonBit の出力を実際に読み込む結合テストで検出する運用にしています。

```typescript
declare const room: unique symbol;
declare const directory: unique symbol;

export type Room = { readonly [room]: true };
export type Directory = { readonly [directory]: true };
export type Send = (token: string, text: string) => void;
// ...
```

また、`extern "js"` の中身である JS 文字列は MoonBit のコンパイラが検査しません。そのため、ブラウザの挙動は別途、偽 DOM とヘッドレス Chrome で確認しています。

## MoonBitならではの嬉しさ

結局 JS にトランスパイルするんだったら最初からJS（or TS）で書けば良いのでは？と思った方もいらっしゃると思います。確かに出力は JS ですが、 MoonBit で書くから得られるものがあります。実際のコードで紹介します。

### 状態遷移を列挙型とパターンマッチで書ける

こいこい花札の1手は、「いまのフェーズ」と「プレイヤーの操作」の組み合わせで決まります。 MoonBit では、これを列挙型にしてそのままパターンマッチで書けます。

```moonbit
pub(all) enum Phase {
  SelectingHand
  ChoosingHandMatch(@card.Card)
  ChoosingDrawMatch(@card.Card)
  DecidingKoikoi
  Finished(Outcome)
}

pub(all) enum Action {
  PlayHand(@card.Card)
  Choose(@card.Card)
  Koikoi
  Shobu
}
```

```moonbit
pub fn Round::apply(self : Round, action : Action) -> Result[Round, GameError] {
  let next = self.duplicate()
  match (self.phase, action) {
    (SelectingHand, PlayHand(card)) => { ... Ok(next) }
    (ChoosingHandMatch(played), Choose(target)) => { ... Ok(next) }
    (ChoosingDrawMatch(drawn), Choose(target)) => { ... Ok(next) }
    (DecidingKoikoi, Koikoi) => { ... Ok(next) }
    (DecidingKoikoi, Shobu) => { ... Ok(next) }
    _ => Err(ActionNotAllowed)
  }
}
```

`(フェーズ, 操作)` のタプルでマッチし、組み合わせごとに選んだ札などのデータを取り出しています。許されない組み合わせは最後の `_` で `Err(ActionNotAllowed)` にまとめています。

ただし、このマッチは `_` を使っているので、 `Phase` にバリアントを足してもコンパイラは何も言いません。網羅性の検査が効くのは、 `_` を使わず全パターンを列挙したマッチです。 CPU の `Strategy` の実装は `Phase` を列挙しているため、 `Phase` にバリアントを足すと、対応していない実装はコンパイルエラーになります[^2]。

[^2]: 非網羅のマッチは `partial_match` という警告名で、既定ではエラー扱い。

TS でも、自前で判別可能ユニオンと `never` を使えば同じ検査を仕込めますが、 MoonBit では `_` を書かない限り、網羅性の漏れがビルドで検出されます。標準的な機能として手をかけずに利用できるのが良い点です。

### 例外ではなく値でエラーを返す

不正な操作は例外ではなく `Result[Round, GameError]` の `Err` として返しています。サーバーは「クライアントから何が来てもよい」前提なので、拒否も通常の戻り値として扱えるほうが、処理が追いやすくなります。 TS でも `{ ok: false }` のような型で同じ方針は取れますが、書き方は規約次第です。 MoonBit では `Result` が標準で用意されているので、このプロジェクトでは `Result` に統一しています。

`edge` の境界でも同じ方針です。拒否は例外ではなく、`full` や `owner-limit` のような単語を文字列として返しています。

### トレイトで CPU の戦略を差し替える

CPU の思考は `Strategy` トレイトで抽象化し、貪欲法の `GreedyStrategy` と、レベルごとの判断をする `CpuPlayer` が実装しています。

```moonbit
pub trait Strategy {
  fn decide(Self, @game.Round) -> @game.Action?
}

pub impl Strategy for GreedyStrategy with fn decide(self, round) {
  let me = round.current()
  match round.phase() {
    SelectingHand => { ... }
    ChoosingHandMatch(pending) | ChoosingDrawMatch(pending) => { ... }
    ...
  }
}
```

TS の interface でも同じ差し替えはできます。差は、先ほどの網羅性の検査が実装ごとに効くことです。戻り値の `Action?` は「打てる手がなければ `None` 」を表す Option 型で、 TS の `T | undefined` と近い性質ですが、 `null` と `undefined` の2種類の「ない」を気にする必要はありません。

### 同じコードを4つのバックエンドでテストできる

ルール・ CPU ・画面を作る純粋なパッケージは、 `js` だけでなく `wasm` ・ `wasm-gc` ・ `native` でもビルドとテストをしています。 CI では次のコマンドで全ターゲットを確認しています。

```bash
moon check --deny-warn --target all
moon test --target all
```

ブラウザ向けには JS に出力していますが、ロジックが JS 固有の挙動に依存していないことを、複数のバックエンドで確かめられます。たとえば、数値の扱いがバックエンドごとに違えばテストが落ちます。

各パッケージの `README.mbt.md` に書いた使用例も `moon test` の対象になります。ドキュメントの例が古くなればテストが落ちるので、説明と実装がずれにくくなります。

### 公開インターフェースが生成物として残る

`moon info` は、パッケージの公開シグネチャを `pkg.generated.mbti` として書き出します。 CI で「この生成物が最新か」を検証しているので、公開 API を変えると PR の差分に必ず現れます。

TS の型定義ファイル（ `kagetsu.d.ts` ）を手で追従させる必要がある境界部分とは対照的で、「 MoonBit の内側にいる間は型の追従コストがない」ことを実感する場面でした。

## まとめ

実装してみた感覚としては、「 JS を丸ごと置き換える」ことより、「型と網羅性の検査が効く純粋なロジックの層を厚くする」ことに MoonBit は十分使えると感じました。出力が JS であっても、列挙型・パターンマッチ・ `Result` ・トレイトといった道具で、ロジックを安全に書くことができるので、部分的にでも使う価値はあると思います。

作成したゲームはしばらく公開しておくので、本当に花札を忘れてしまった方は、ぜひ [こちら](https://kagetsu.connect0459.workers.dev/) で部屋を作って、一局どうぞ。

<details><summary>動作確認した環境</summary>

- MoonBit: `moon 0.1.20261207`
- vite-plugin-moonbit: `0.5.2`
- Vite: `8.4.2`
- @cloudflare/vite-plugin: `2.0.1`
- TS: `7.0.2`

</details>
