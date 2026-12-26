# 締切カレンダー

演題締切と参加登録締切を、利用者のカレンダーに表示する機能。コードは [deadline-calendar.js](../deadline-calendar.js)、テストは `scratch/test_deadline_calendar.js`。

## 使い方は2通り

| 方法 | 入口 | 延長・新しい締切 |
| --- | --- | --- |
| まとめて購読 | 一覧の上の「締切カレンダー」 | 自動で反映される |
| 1件だけ追加 | カードの「締切を追加」 | 反映されない |

「締切を追加」は、これからの締切が1件以上ある学会にだけ表示する。

## 配信ファイル

公開のたびに `scripts/build-dual-site.js` が `events.js` から作る。リポジトリには置かない。公開は、mainへのpushと、監視が成功したあとに行われる。

| ファイル | 内容 |
| --- | --- |
| `https://medconf.jp/ophthalconf/calendar/deadlines.ics` | すべて |
| `https://medconf.jp/ophthalconf/calendar/deadlines-domestic.ics` | 国内学会 |
| `https://medconf.jp/ophthalconf/calendar/deadlines-international.ics` | 国際学会(日本で開かれるものを含む) |

**URLと予定のUIDは変えない。** 変えると、購読中の利用者のカレンダーが更新されなくなったり、予定が二重になったりする。

## 載せる締切

- `abstractSubmission.deadline`(演題締切)
- `registration.periods[].deadline`(`category` が `early` なら早期登録締切、それ以外は参加登録締切)

次のものは載せない。

- 当日参加の受付(`category: onsite`、`advanceEligible: false`)
- 会期の初日以降に終わる参加登録。後期登録や通常登録の多くは会期中まで受け付けており、早めに知らせる締切ではないため
- 会期の初日より後の演題締切(データの誤り)
- 締切日が分からないもの

過ぎた締切は残す。配信から消すと、利用者のカレンダーからも消えるため。

## 日付と時刻

- 締切日の終日予定にし、時刻が分かるときは題名に「演題締切 12:00」のように書く。時刻がないときは補わない。
- 海外の締切は日本時間を題名に書く。予定は、公式の日付と日本時間の日付の**早いほう**に置く。例: 協定世界時 1月19日 23:59 は日本時間の1月20日 08:59 なので、1月19日の予定「演題締切(日本時間 1/20 08:59)」になる。
- 日付だけの海外の締切は「(現地の日付)」と書き、日本時間には直さない。

## カレンダーアプリごとの動き

- Googleカレンダー: URLでの購読はパソコンのブラウザーからだけできる([Googleの説明](https://support.google.com/calendar/answer/37100))。更新は半日から1日ほどかかり、配信側からは早められない。配信ファイルの通知は使われないので、利用者がカレンダーの設定で追加する。
- iPhone・iPad・Mac: `webcal://` のリンクで登録画面が開く。通知は1週間前と前日の午前9時。
- `https://calendar.google.com/calendar/r?cid=` は公式の説明がない登録用リンク。使えなくなった場合は、画面のURLを「URLで追加」に貼り付ければ登録できる。
