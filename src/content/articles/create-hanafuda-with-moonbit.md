---
title: '年末年始は花札をやろう！MoonBitで花札ゲームを書く'
description: 'オンラインで花札の「こいこい」を遊べるゲームをMoonBitで実装しました。ルールからサーバーまでをMoonBitで書いた構成とその利点をまとめます。'
pubDate: 2026-12-26
---

年末も近づいてきましたので、実家に帰る方が増えてくる時期ですね。ですが皆さん、地元で年末年始を快適に過ごす準備は十分にできていますでしょうか？

お正月に家族や親戚と集まって遊ぶのが定番の *Traditional Japanese Games* といえばなんでしょうか。そう、 **花札** ですね。家族団欒の中で遊ぶものといえば花札ではないでしょうか。

しかし、花札は旅先にたまに持っていく程度のもので、時には持ち歩くのを忘れてしまうこともあります。花札が見つからない！花札を実家に持って帰ってくるのを忘れた！そういった経験で困ったことが誰しも一度はあるのではないでしょうか？ありますよね？

<span style="font-weight: bold;font-size: 2.5em;">そう、あるんですよ。</span>

そんな困り事を解消すべく、オンラインで花札の「こいこい」を遊べるゲームを [MoonBit](https://www.moonbitlang.com/) で実装してみました[^1]。

[^1]: MoonBit は WebAssembly や JavaScript などにコンパイルできる静的型付き言語。

## 作ったもの

冗談はさておき、2026年12月時点で MoonBit は v1 の RC 版が公開されています。最近追加された `moonbitlang/core/async` と `moonbitlang/core/archive` などのコアライブラリはまだ調整が入る可能性がありますが、それ以外は安定してきています。

https://www.moonbitlang.com/blog/moonbit-1-0-rc

そこで、 MoonBit で Web アプリをどの程度作れるのかを試す目的で、ゲーム形式で遊べるものを作ってみました。 CPU との対戦と、部屋コードを共有する2人でのオンライン対戦ができます。

![役が完成した対局画面](../../assets/images/create-hanafuda-with-moonbit/play-desktop.png)

https://kagetsu.connect0459.workers.dev/

デザイン周りは Gemini さんに原案を出してもらってから CSS に落としています。花札の画像は Wikimedia Commons から [FLOWER-CARDS](https://commons.wikimedia.org/wiki/File:FLOWER-CARDS_(1910)_-_illustration_-_page_321.png?uselang=ja) を拝借しました。

## 構成

ソースコードは非公開ですが、概要は以下の通りです。 Vite の標準的なレイアウトに MoonBit のソースを置いています。

```txt
.
├── .github/             # CI・デプロイ
├── public/              # 静的アセット
├── scripts/             # ブラウザ操作ツールなど
├── src-mbt/             # ← MoonBit
│   ├── app/            # CPU対戦の画面遷移とコマンド
│   ├── card/           # 札の定義とシャッフル
│   ├── cpu/            # CPUの戦略
│   ├── edge/           # Cloudflare Workersとの境界（js専用）
│   ├── game/           # 1局・1試合のルール
│   ├── online/         # 人間2人のオンライン対戦
│   ├── server/         # 部屋・ロビー・ルーティングのサーバーロジック
│   ├── view/           # ゲームを描画
│   ├── web/            # ブラウザの入口（js専用）
│   └── yaku/           # 役の判定と得点
├── src/                 # ← TypeScript
│   ├── client/         # ページのエントリとCSS
│   ├── shared/         # ページとデプロイ設定で共有する機能フラグ
│   └── worker/         # edgeのビルド出力と型定義
├── tests/               # MoonBitのビルドやブラウザを必要とするテスト
│   ├── e2e/
│   └── integration/
├── cloudflare.config.ts
├── index.html
├── justfile
├── moon.mod
├── package-lock.json
├── package.json
├── tsconfig.json
├── vite.config.ts
└── vitest.config.ts
```

テストを除いた MoonBit が約9,400行、 `src/` の TypeScript は約240行で、その大半は型定義です。ゲームのルールからサーバーの処理まで、ロジックは MoonBit に載っています。

## 設計

### クライアント

クライアントは UI ライブラリも DOM ライブラリも特に使わず、 `view` パッケージが状態を受け取って HTML の文字列を返し、 `web` パッケージがそれをブラウザに描画する素朴な作りにしました。

```moonbit
// view: 状態 → マークアップ
pub fn render_online(client : @online.Client, ...) -> String
```

ボタンには `data-action="play:12"` のように操作を表す属性を付けておき、クリックされたらその文字列をコマンドに戻します。画面が文字列なので、画面・表示言語・状態の組み合わせを、 DOM なしの普通のテストで検証できるようになっています。

```moonbit
// online/command.mbt
pub fn Command::parse(text : String) -> Command? {
  if @game.Action::parse(text) is Some(action) {
    return Some(Act(action))
  }
  if text == "next" {
    Some(NextRound)
  } else {
    None
  }
}
```

オンライン対戦の場合、クリックから再描画までのデータフローは以下のようになっています。クリックした時点ではクライアントの状態を更新せず、サーバーから届いた状態を受けて再描画します。 MoonBit で書いた部分は `online` / `view` / `web` で、ブラウザが関わるのは `web` の `extern "js"` を通した部分だけです。

```mermaid
sequenceDiagram
    actor P as プレイヤー
    participant B as ブラウザ(DOM)
    participant W as web (extern js)
    participant O as online
    participant V as view
    participant S as サーバー

    P->>B: 札をクリック
    B->>W: on_action("play:12")
    W->>O: 文字列をコマンドに変換
    O-->>W: 送信する文字列
    W->>S: ws_send("play:12")
    S-->>W: 自分が見てよい状態
    W->>O: client.receive(text)
    O-->>W: 新しいClient
    W->>V: render_online(client)
    V-->>W: HTML文字列
    W->>B: paint_animated(id, html)
    Note over W,B: 札の移動アニメーションを再生
```

<details><summary>クリックから再描画までの実装</summary>

まず `web` がクリックを拾い、 `data-action` の文字列を MoonBit の関数に渡します。

```moonbit
// web/main.mbt
extern "js" fn on_action(handler : (String) -> Unit) -> Unit =
  #|(handler) => {
  #|  document.addEventListener("click", (event) => {
  #|    const target = event.target.closest("[data-action]");
  #|    if (target) { handler(target.getAttribute("data-action")); }
  #|  });
  #|}

fn on_online_command(client : @online.Client, text : String) -> Unit {
  match text {
    // ...
    _ =>
      if @online.Command::parse(text) is Some(command) {
        if client.command_text(command) is Some(message) {
          ws_send(message)
        }
      }
  }
}
```

送信できるのは対局中だけです。それ以外の状態では `None` になり、何も送りません。

```moonbit
// online/client.mbt
pub fn Client::command_text(self : Client, command : Command) -> String? {
  match self.link {
    Playing(_) => Some(command.encode())
    Entering
    | Composing
    // ...
    | Disconnected => None
  }
}
```

サーバーからメッセージが届くと、 `Client::receive` が新しい `Client` を作り、 `web` がそれを差し替えて描画します。

```moonbit
// online/client.mbt
pub fn Client::receive(self : Client, text : String) -> Client {
  match ServerMessage::decode(text) {
    None => self
    Some(Welcome(token)) => { ..self, token: Some(token), }
    Some(Waiting) => { ..self, link: Waiting, notice: None, }
    Some(State(snapshot)) => { ..self, link: Playing(snapshot), notice: None, }
    // ...
  }
}
```

```moonbit
// web/main.mbt
fn on_server_text(text : String) -> Unit {
  if online.val is Some(client) {
    let next = client.receive(text)
    // ...
    online.val = Some(next)
    paint()
  }
}
```

</details>

### サーバー

オンライン対戦を追加するにあたり、サーバーは山札と手札を持ち、各プレイヤーには見えてよい情報だけを送る「権威サーバー」にしました。相手の手札が通信から見えてしまうのを防ぐためです。

当初はサーバーを TypeScript で書いていましたが、 MoonBit で書ける範囲のギリギリを攻めたかったので、この部分も MoonBit として書き直しました。役割ごとに3つのパッケージに分かれています。

| パッケージ | 担当 |
| :--- | :--- |
| `online` | 対戦のルールを管理する純粋なステートマシン |
| `server` | オンライン部屋の寿命、保存する内容、ロビー、ルーティングなど |
| `edge` | Durable Object 、 WebSocket などを扱う Cloudflare Workers との境界 |

部屋を表す `online` の `Hub` は時刻と入力を引数で受け取り、新しい `Hub` と「誰に何を送るか」を返すだけにしています。

```moonbit
// online/hub.mbt
pub(all) struct Outgoing {
  to : String
  text : String
}

pub fn Hub::receive(
  self : Hub,
  token : String,
  text : String,
  now : Int64,
) -> (Hub, Array[Outgoing]) { ... }
```

`server` パッケージはソケットやストレージを持たせず、ホスト側から関数として渡す設計としました。そのため、 Cloudflare のランタイムなしで、普通の MoonBit のテストとして部屋の挙動を検証できます。

```moonbit
// server/room_runtime.mbt
pub(all) struct RoomPorts {
  now : () -> Int64
  set_alarm : (Int64) -> Unit
  cancel_alarm : () -> Unit
  decks : (Int32) -> String
  token : () -> String
  save_meta : (RoomMeta) -> Unit
  append : (Int32, Operation) -> Unit
  clear : () -> Unit
  lobby : RoomLobby?
  report : (Error) -> Unit
}
```

これを Cloudflare Workers で動かします。 Workers では、状態を持つ部屋を **Durable Object** で表します。 Durable Object は ID （今回は部屋コード）ごとに1つだけ立ち上がる、状態を持てるサーバーレスの実行単位です。

部屋を作る流れは以下のようになっています。乱数は `edge` が `crypto.getRandomValues` から取得し、札を切るのは `server` です。

```mermaid
sequenceDiagram
    actor P as プレイヤー
    participant C as ブラウザ
    participant W as Worker (edge)
    participant S as server
    participant D as GameRoom Durable Object (edge)

    P->>C: 部屋を作る
    C->>W: POST /rooms
    W->>S: route(request, ports)
    S->>S: Originの検査・レート制限
    S->>W: 部屋コードを要求
    W-->>S: 部屋コード (乱数から生成)
    S->>D: create() ※部屋コードごとのDurable Object
    D->>S: RoomRuntime::create()
    S->>D: 乱数を要求
    D-->>S: crypto.getRandomValues
    S->>D: 全局分の札の並びと設定を保存
    D-->>S: 作成結果
    S-->>W: Created
    W-->>C: 部屋コード (例: KQ7MX4TP)
    Note over S,D: 同じコードの部屋が既にあれば、コードを引き直す
```

<details><summary>部屋を作る流れの実装</summary>

`server` の `route` は、検査を通ったリクエストに対して部屋を作ります。部屋コードの生成と Durable Object の呼び出しは、引数の `ports` 越しに行います。

```moonbit
// server/route.mbt
async fn create(
  request : HttpRequest,
  ports : RoutePorts,
  headers : Array[(String, String)],
  features : @online.Features,
) -> Reply {
  // ...
  let address = client_key(request.address)
  let verdict = rate_limit(ports.create_limiter, address, ports.report)
  if verdict != Allowed {
    return refusal(verdict, headers~)
  }
  // ...
  match open_room(ports.code, ports.create_room, listing) {
    Ok(code) => Created(code~, headers~)
    Err(reason) => {
      // ...
    }
  }
}

pub async fn open_room(
  code : () -> String,
  create_room : async (String, PublicRoom?) -> Result[Unit, String],
  listing : PublicRoom?,
) -> Result[String, String] {
  for _ in 0..<max_code_attempts {
    let candidate = code()
    match create_room(candidate, listing) {
      Ok(_) => return Ok(candidate)
      Err("exists") => continue
      Err(reason) => return Err(reason)
    }
  }
  Err("unavailable")
}
```

`edge` は、部屋コードから Durable Object を引く処理を `ports` の実装として渡します。

```moonbit
// edge/route.mbt
extern "js" fn room_stub(env : Value, code : String) -> Value =
  #|(env, code) => env.GAME_ROOM.get(env.GAME_ROOM.idFromName(code))
```

Durable Object の中では `RoomRuntime` が札を配り、設定と一緒に保存します。同じコードの部屋があれば `false` を返します。

```moonbit
// server/room_runtime.mbt
fn RoomRuntime::open(
  self : RoomRuntime,
  listed : String?,
) -> Bool raise ServerError {
  if self.hub is Some(_) {
    return false
  }
  let decks = (self.ports.decks)(self.settings.rounds)
  let opened_at = self.current()
  self.hub = Some(build_hub(self.settings, decks, opened_at))
  self.listed_as = listed
  self.save({
    version: format_version,
    decks,
    opened_at,
    settings: self.settings,
    closed_at: None,
    listed,
  })
  self.after_change()
  true
}
```

札を切る処理は、乱数の取得元を関数として受け取る Fisher–Yates シャッフルです。

```moonbit
// server/shuffle.mbt
fn shuffled_deck(random : () -> UInt32) -> Array[Int32] {
  let deck = Array::makei(cards, id => id)
  for i = cards - 1; i > 0; i = i - 1 {
    deck.swap(i, random_below(i + 1, random))
  }
  deck
}
```

</details>

部屋を作ったあと、プレイヤー2人が `/ws/<部屋コード>` に接続すると対局が始まります。

```mermaid
sequenceDiagram
    actor P as プレイヤー
    participant C as ブラウザ
    participant D as GameRoom Durable Object (edge)
    participant S as server::RoomSession
    participant H as online::Hub

    P->>C: 札をクリック
    C->>D: WebSocketで "play:12"
    D->>S: session.message("play:12")
    S->>H: hub.receive(token, text, now)
    H-->>S: 新しいHub と Outgoing(誰に何を送るか)
    S-->>C: 各プレイヤーが見てよい情報だけを送信
    S->>D: 状態が変わったら操作を保存し、アラームを張り直す
```

<details><summary>札を出してから配信するまでの実装</summary>

`edge` は WebSocket のイベントを `RoomSession` に渡すだけです。

```moonbit
// edge/room.mbt
listen(socket, "message", event => {
  let data = event.get("data")
  session.message(if data.is_text() { Some(data.text()) } else { None })
})
```

`RoomSession::message` は `Hub` を更新して配信し、 `revision` が変わった場合だけ操作を保存します。

```moonbit
// server/room_runtime.mbt
pub fn RoomSession::message(self : RoomSession, data : String?) -> Unit {
  // ...
  let room = self.room
  room.catch_up()
  guard room.hub is Some(hub) else { return }
  let now = room.current()
  let (next, outgoing) = hub.receive(self.token, text, now)
  room.hub = Some(next)
  room.deliver_all(outgoing)
  if next.revision() == hub.revision() {
    self.refuse()
    return
  }
  self.unchanged = 0
  room.remember(Received(token=self.token, text~, at=now))
  room.after_change()
}
```

`Hub::receive` は操作が通れば全員に配信し、拒否した場合は送ってきた本人にだけ理由を返します。

```moonbit
// online/hub.mbt
pub fn Hub::receive(
  self : Hub,
  token : String,
  text : String,
  now : Int64,
) -> (Hub, Array[Outgoing]) {
  // ...
  guard Command::parse(text) is Some(command) else {
    return (self, [say(token, Rejected(BadCommand))])
  }
  match room.handle(seat, command, now) {
    Ok(next) => {
      let hub = self.with_room(next, now)
      (hub, hub.broadcast())
    }
    Err(error) =>
      (self, [say(token, Rejected(Rejection::of_room_error(error)))])
  }
}
```

配信する内容は、席ごとに `snapshot_for` で作り分けます。

```moonbit
// online/hub.mbt
fn Hub::state_for(self : Hub, token : String, seat : @game.Player) -> Outgoing {
  match self.room {
    Some(room) => say(token, State(room.snapshot_for(seat)))
    None => say(token, Waiting)
  }
}

fn Hub::broadcast(self : Hub) -> Array[Outgoing] {
  [@game.Player::First, Second].filter_map(fn(seat) {
    self.tokens
    .get(seat_index(seat))
    .map(fn(token) { self.state_for(token, seat) })
  })
}
```

</details>

保存するのは局面そのものではなく、部屋を作ったときに決めた全局分の札の並びと設定、そしてその後に加えられた操作の列です。ルールが変わらない限り `Hub` は同じ入力に対して同じ結果を返すので、 Durable Object がメモリから追い出されても、操作を順に適用し直せば同じ局面に戻せます。イベントソージングの考え方と近い方式になっています。

<details><summary>保存した操作から局面を戻す実装</summary>

```moonbit
// server/room_runtime.mbt
let mut hub = build_hub(meta.settings, meta.decks, meta.opened_at)
// ...
for operation in operations {
  let at = match operation {
    Joined(token~, at~) => {
      if hub.join(token, at) is Ok((next, _)) {
        hub = next
      }
      at
    }
    Received(token~, text~, at~) => {
      hub = hub.receive(token, text, at).0
      at
    }
    Ticked(at~) => {
      hub = hub.tick(at).0
      at
    }
  }
  // ...
}
```

</details>

## MoonBit の強み

結局 JavaScript にトランスパイルするんだったら、最初から JavaScript （or TypeScript）で書けば良いのでは？と思った方もいらっしゃると思います。開発者体験という意味では別に間違いではないと思っていて、依然として TypeScript は手軽に書ける・読みやすい・ライブラリが充実しているなどメリットは多くあります。

では、 MoonBit を使うことで何か良いことがあるのでしょうか？よく言われるのは、代数的データ型や `Result` 型などのモダンな言語機能が組み込まれていることです。もちろん TypeScript でも Discriminated Union や [Effect-TS/effect](https://github.com/Effect-TS/effect) などで近いことはできます。ただ、標準にない書き方をライブラリや自前の規約で支え続けるのは結構コストがかかるので、デフォルトで言語機能が強いのは推せますね。

https://github.com/Effect-TS/effect

以下に具体例を交えていくつかご紹介します。

### 状態遷移を列挙型とパターンマッチで書ける

こいこい花札の1手は、「いまのフェーズ」と「プレイヤーの操作」の組み合わせで決まります。役ができたら、勝負して得点にするか、こいこいで続けるかを選びます。

MoonBit では、これを列挙型にしてそのままパターンマッチで書けます。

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
    (SelectingHand, Choose(_) | Koikoi | Shobu)
    | (ChoosingHandMatch(_), PlayHand(_) | Koikoi | Shobu)
    | (ChoosingDrawMatch(_), PlayHand(_) | Koikoi | Shobu)
    | (DecidingKoikoi, PlayHand(_) | Choose(_))
    | (Finished(_), PlayHand(_) | Choose(_) | Koikoi | Shobu) =>
      Err(ActionNotAllowed)
  }
}
```

`(フェーズ, 操作)` のタプルでマッチし、組み合わせごとに選んだ札などのデータを取り出しています。フェーズや操作を追加すると、扱いを決めていない組み合わせをコンパイラがエラーにします[^4]。

[^4]: 注意点として、全てのパターンを列挙せずに `_ => Err(ActionNotAllowed)` などでまとめると、 `Phase` にバリアントを足してもコンパイラは警告を出さない。

MoonBit では許される組み合わせが1行ずつ並ぶので、ルールの一覧としてそのまま読めます。

<details><summary>TypeScript で書いた場合との比較</summary>

TS でも、拒否する操作を型引数に列挙すれば網羅性を検査できます。ただし、 TS にはタプルのパターンマッチがないため、フェーズで分岐してから操作を絞り込む2段の構造になり、検査のための補助関数も自分で用意する必要があります。 MoonBit では、言語の標準機能だけで組み合わせを1か所に並べられる点が違います。

```typescript
function reject<K extends Action["kind"]>(_: K): Result {
  return err("actionNotAllowed");
}

function apply(phase: Phase, action: Action): Result {
  switch (phase.kind) {
    case "selectingHand":
      if (action.kind === "playHand") return playHand(action.card);
      return reject<"choose" | "koikoi" | "shobu">(action.kind);
    case "choosingHandMatch":
      if (action.kind === "choose") return chooseHandMatch(phase.played, action.target);
      return reject<"playHand" | "koikoi" | "shobu">(action.kind);
    case "choosingDrawMatch":
      if (action.kind === "choose") return chooseDrawMatch(phase.drawn, action.target);
      return reject<"playHand" | "koikoi" | "shobu">(action.kind);
    case "decidingKoikoi":
      if (action.kind === "koikoi") return koikoi();
      if (action.kind === "shobu") return shobu();
      return reject<"playHand" | "choose">(action.kind);
    case "finished":
      return reject<"playHand" | "choose" | "koikoi" | "shobu">(action.kind);
  }
}
```

</details>

### 例外ではなく値でエラーを返す

不正な操作は例外ではなく `Result[Round, GameError]` の `Err` として返しています。 MoonBit には型検査される例外機構 `raise` もありますが、ルールによる拒否は異常事態ではなく通常の結果の一つで、呼び出し側がその場で分岐して扱うため、戻り値として表現できる `Result` を使いました。

エラーの種類は `GameError` として列挙しています。呼び出し側の `online` パッケージは、 `Result` をパターンマッチで受け、部屋のエラーである `Illegal` に包んで返します。

```moonbit
// game/types.mbt
pub(all) enum GameError {
  InvalidDeck
  ActionNotAllowed
  CardNotInHand
  NotAMatchingCard
  InvalidRoundCount
}
```

```moonbit
// online/room.mbt
fn Room::act(
  self : Room,
  seat : @game.Player,
  action : @game.Action,
  now : Int64,
) -> Result[Room, RoomError] {
  if self.game.round().current() != seat {
    return Err(NotYourTurn)
  }
  match self.game.apply(action) {
    Ok(game) => Ok(self.after(game, now))
    Err(error) => Err(Illegal(error))
  }
}
```

### ドキュメントも検証対象になる

これは個人的に好きな機能なんですが、 `*.mbt.md` として命名した Markdown ファイルは MoonBit コンパイラのチェック対象になります。言語識別子を `mbt check` としてコードブロックに MoonBit コードを書くと、 `moon test` の対象になります。ドキュメントの例が古くなればテストが落ちるので、説明と実装がずれにくくなります。

````markdown
<!-- yaku/README.mbt.md -->
```mbt check
///|
test "three hikari without the rain man score Sanko" {
  let crane = @card.Card::from_id(0).unwrap()
  let curtain = @card.Card::from_id(8).unwrap()
  let phoenix = @card.Card::from_id(44).unwrap()
  let found = @yaku.Achievement::detect(
    [crane, curtain, phoenix],
    [],
    month=Jan,
  )
  assert_eq(found.map(fn(a) { (a.yaku(), a.points()) }), [(Sanko, 5)])
}
```
````

他言語にも Doctest のような機能はありますが、 MoonBit の `*.mbt.md` はパッケージのテストとしてコンパイルされるので、あるコードブロックで定義した関数を他のブロックからも使えます。

### 公開インターフェースが生成物として残る

`moon info` は、パッケージの公開シグネチャを `pkg.generated.mbti` として書き出します。このファイルは Git 管理下に置くため、 CI で diff の有無を確認して「この生成物が最新か」を検証できます。公開 API を変えると PR の差分に必ず現れます。

```moonbit
// yaku/pkg.generated.mbti から抜粋
type Achievement
pub fn Achievement::detect(Array[@card.Card], Array[@card.Card], month~ : @card.Month) -> Array[Self]
pub fn Achievement::points(Self) -> Int32
pub fn Achievement::total_points(Array[Self]) -> Int32
pub fn Achievement::yaku(Self) -> Yaku
```

AIエージェントで開発する際は「公開 API の変更が意図したものだけか」をコミット前にこの差分で確認できるので、レビューがしやすくて良いですね。

## JavaScript との境界

ロジックを MoonBit に寄せても、 JavaScript との境界はなくなりません。ブラウザ API を呼ぶ場所もソース自体は MoonBit になっていますが、中身では `extern "js"` で書いた JavaScript が処理しているので、ほぼ JavaScript みたいなものです。

```moonbit
extern "js" fn storage_get(key : String) -> String =
  #|(key) => { try { return localStorage.getItem(key) || ""; } catch (e) { return ""; } }

extern "js" fn after(milliseconds : Int32, callback : () -> Unit) -> Unit =
  #|(milliseconds, callback) => { setTimeout(callback, milliseconds); }
```

サーバー側も同様で、 `edge` の約2割は `extern "js"` に書いた JavaScript の文字列です。ここは MoonBit のコンパイラが型を検査しません。

そのため、ビルドした出力を Node と偽のソケットで動かす統合テストと、ローカルの Workers ランタイムに対する E2E テストを別途用意しています。

<details><summary>DOM バインディングの選定とビルド設定</summary>

DOM のバインディング方法を選ぶにあたって、なるべく依存は薄くしようと考えていたので、 MoonBit 公式やその周辺で使えるものがないか探しました。公式の `moonbitlang` パッケージには DOM を扱うものを見つけられず、 webapi の MoonBit バインディングである `bikallem/webapi` は現行のツールチェーンと噛み合わせが悪かったのか、うまく利用できませんでした[^2]。結局、必要な分だけを最小の `extern "js"` で書く方針にしています。

[^2]: `moon 0.1.20261218` と v0.5.0 の組み合わせでは、手元でビルドが通らなかった。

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

クライアント側の TypeScript はエントリと設定だけです。ゲームのロジックは入っていません。

</details>

### Durable Object はクラスが必要

課題になったのは、 Durable Object はクラスである必要がある一方、 MoonBit がエクスポートするのは関数だという点です。 Worker のエントリポイントは本来オブジェクトでも書けます。しかし MoonBit からはオブジェクトをエクスポートできないので、エントリポイントもクラスとして組み立てています。

<details><summary>MoonBit で Durable Object を定義する方法</summary>

Workers API の MoonBit バインディングは mizchi さんが [mizchi/cloudflare.mbt](https://github.com/mizchi/cloudflare-mbt) を公開しています。しかし、今回使う API はごく一部だったので、必要な処理だけ自作しています[^3]。

[^3]: JavaScript では、`new` で呼んだ関数がオブジェクトを返すと、それが `new` の結果になる。そこで、エクスポートする関数の中で `Reflect.construct` を使って継承元のインスタンスを作って返し、プロトタイプチェーンは `define_class` で後からつないでいる。

```moonbit
// edge/worker.mbt
extern "js" fn define_class(
  ctor : (Value, Value) -> Value,
  base : Value,
  methods : Value,
) -> Unit =
  #|(ctor, base, methods) => {
  #|  Object.setPrototypeOf(ctor.prototype, base.prototype);
  #|  Object.setPrototypeOf(ctor, base);
  #|  for (const [name, method] of Object.entries(methods)) {
  #|    Object.defineProperty(ctor.prototype, name, { value: method, configurable: true, writable: true });
  #|  }
  #|}

extern "js" fn construct(
  base : Value,
  ctx : Value,
  env : Value,
  ctor : (Value, Value) -> Value,
) -> Value =
  #|(base, ctx, env, ctor) => Reflect.construct(base, [ctx, env], ctor)

#export_name("GameRoom")
pub fn game_room(ctx : Value, env : Value) -> Value {
  let instance = construct(runtime_class("DurableObject"), ctx, env, game_room)
  ...
  instance
}

fn init {
  define_class(game_room, runtime_class("DurableObject"), room_methods())
  ...
}
```

MoonBit には JavaScript のモジュールから import する `#module` 属性がありますが、 import した名前は常に関数として呼ばれるため、継承元のクラスを値として受け取れません。そこで `cloudflare:workers` のクラスは `process.getBuiltinModule` で読み込んでいます。

</details>

## まとめ

作ってみた範囲では、ルール・サーバーの判断・画面の組み立ては MoonBit で書けました。一方、 DOM と Workers の境界には JavaScript が残ります。

v1 RC の発表までは API の破壊的変更もちらほらありました。しかし最近は、コンパイラも安定してきて Warning の修正に時間を取られることも少なくなり、開発しやすい言語になってきているのではないかと感じます。

まだ実例は多くないのでいきなりプロダクション運用に乗せるようなことは難しいと思いますが、「型の検査が効く純粋なロジックの層を厚くする」ことに関しては MoonBit は十分使えるのではないでしょうか。出力が JavaScript であっても、列挙型・パターンマッチ・ `Result` といった言語機能でロジックを安全に書くことができるので、部分的にでも使う価値はあると思います。

最後に、作成したゲームはしばらく公開しておくので、ぜひこちらも遊んでみてください↓

https://kagetsu.connect0459.workers.dev/

<details><summary>動作確認した環境</summary>

- MoonBit: `moon 0.1.20261218`
- vite-plugin-moonbit: `0.5.2`
- Vite: `8.4.2`
- @cloudflare/vite-plugin: `2.0.3`
- TypeScript: `7.0.2`

</details>
