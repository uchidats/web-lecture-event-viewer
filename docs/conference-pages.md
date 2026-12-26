# 学会ごとのページ

学会1つにつき1ページを公開する。同僚に特定の学会のリンクを送れるようにし、検索エンジンやAI(Muse、ChatGPTなど)が日程と締切を文章として読めるようにするため。

| URL | 内容 |
| --- | --- |
| `https://medconf.jp/ophthalconf/conferences/<学会ID>/` | 学会のページ |
| `https://medconf.jp/ophthalconf/conferences/` | 学会の一覧(表) |
| `https://medconf.jp/ophthalconf/sitemap.xml` | 検索エンジン向けのURLの一覧。`https://medconf.jp/robots.txt` で案内する |

公開のたびに `scripts/build-dual-site.js` が `events.js` から作る(`scripts/conference-pages.js`)。リポジトリには置かない。公開は、mainへのpushと、監視が成功したあとに行われる。テストは `scratch/test_conference_pages.js`。

**学会IDは変えない。** URLに使っているので、変えると共有されたリンクが切れる。終了した学会のページも残す。

## 載せるもの

- 会期、会場、開催地、会長、主催、認定単位。整え方は一覧のカードと同じ関数(`script.js`)を使う。
- 演題募集と参加登録の全期間。年・曜日・時刻まで書き、海外の時刻には日本時間を添える。時刻がなければ補わない。
- 分からないことは「未発表、または未確認です。」と書く。
- 「受付中・あと◯日」「締切済」は、ページを開いた時点で `conference-page.js` が計算する。公開の処理が止まっても、古い状態が残らない。HTMLには日時だけを書く。
- 「近くのホテル」「航空券」「交通」「締切を追加」は一覧と同じ機能。ダイアログは公開時に `index.html` から取り出すので、変更は `index.html` だけで行う。
- 参加予定やGoogleへのログインは一覧の画面だけにある。

## 検索エンジンとリンクのプレビュー

- `og:` のタグで、LINEなどに貼ったときに学会名・会期・開催地・締切が出る。画像は全ページ共通の `ogp.png`。
- 構造化データ(schema.org の Event)を付ける。会期か開催地が決まっていない学会には付けない。
- 同じページが `https://medconf.jp/conferences/…` にもできるので、`canonical` で `/ophthalconf/` を正しいURLとして示す。
- アクセス解析は入れていない(`analytics.js` は一覧の画面だけで動く)。

## 共有

カードの右上のアイコンと、ページの「リンクを共有」。スマートフォンでは共有画面を開き、パソコンではリンクをコピーする。どの画面から共有しても、公開中のページのURLになる。
