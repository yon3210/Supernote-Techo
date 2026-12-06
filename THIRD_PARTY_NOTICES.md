# 第三者のライセンス・出典・謝辞

Techo 本体は [MIT License](LICENSE) で配布します。配布パッケージ（`.snplg`）には、次のソフトウェアとデータが含まれます。各ライセンスの全文は、パッケージ内の `licenses/` に入っています。

## 同梱しているソフトウェア

いずれも npm で配布されている版をそのまま使い、改変していません。版と取得元は `package-lock.json` に記録しています。

| パッケージ | 版 | ライセンス | 権利者 |
| --- | --- | --- | --- |
| [ical.js](https://github.com/kewisch/ical.js/tree/v2.2.1) | 2.2.1 | MPL-2.0 | ical.js の貢献者 |
| [moment](https://github.com/moment/moment) | 2.31.0 | MIT | OpenJS Foundation and other contributors |
| [moment-timezone](https://github.com/moment/moment-timezone/tree/0.6.0) | 0.6.0 | MIT | JS Foundation and other contributors |
| [react](https://github.com/facebook/react) | 19.0.0 | MIT | Meta Platforms, Inc. and affiliates |
| [scheduler](https://github.com/facebook/react) | 0.25.0 | MIT | Meta Platforms, Inc. and affiliates |
| [react-native](https://github.com/facebook/react-native) | 0.79.2 | MIT | Meta Platforms, Inc. and affiliates |
| @react-native/assets-registry | 0.79.2 | MIT | Meta Platforms, Inc. and affiliates（※） |
| @react-native/js-polyfills | 0.79.2 | MIT | Meta Platforms, Inc. and affiliates（※） |
| @react-native/normalize-colors | 0.79.2 | MIT | Meta Platforms, Inc. and affiliates（※） |
| @react-native/virtualized-lists | 0.79.2 | MIT | Meta Platforms, Inc. and affiliates（※） |
| [metro-runtime](https://github.com/facebook/metro) | 0.82.5 | MIT | Meta Platforms, Inc. and affiliates（※） |
| [@babel/runtime](https://github.com/babel/babel) | 7.29.16 | MIT | Sebastian McKenzie and other contributors |
| [regenerator-runtime](https://github.com/facebook/regenerator) | 0.13.11 | MIT | Facebook, Inc. |
| [sn-plugin-lib](https://www.npmjs.com/package/sn-plugin-lib) | 0.2.3 | MIT | xiaodong.xu |
| [abort-controller](https://github.com/mysticatea/abort-controller) | 3.0.0 | MIT | Toru Nagashima |
| [event-target-shim](https://github.com/mysticatea/event-target-shim) | 5.0.1 | MIT | Toru Nagashima |
| [base64-js](https://github.com/beatgammit/base64-js) | 1.5.1 | MIT | Jameson Little |
| [invariant](https://github.com/zertosh/invariant) | 2.2.4 | MIT | Facebook, Inc. |
| [memoize-one](https://github.com/alexreardon/memoize-one) | 5.2.1 | MIT | Alexander Reardon |
| [nullthrows](https://github.com/zertosh/nullthrows) | 1.1.1 | MIT | Andres Suarez |
| [promise](https://github.com/then/promise) | 8.3.0 | MIT | Forbes Lindesay |
| [stacktrace-parser](https://github.com/errwischt/stacktrace-parser) | 0.1.11 | MIT | Georg Tavonius |
| [whatwg-fetch](https://github.com/github/fetch) | 3.6.20 | MIT | GitHub, Inc. |

※ この5件の npm パッケージには LICENSE ファイルが入っていません。各パッケージの `package.json` が MIT と表示し、ソースのリポジトリ（[facebook/react-native](https://github.com/facebook/react-native)、[facebook/metro](https://github.com/facebook/metro)）は react-native と同じ MIT License の本文（Copyright (c) Meta Platforms, Inc. and affiliates）を示しています。全文はパッケージ内の `licenses/react-native.txt` を参照してください。

ical.js は MPL-2.0 です。改変していないため、ソースは上記リンク、または npm の [配布アーカイブ](https://registry.npmjs.org/ical.js/-/ical.js-2.2.1.tgz) から入手できます。

## データ

- **日本の祝日**：内閣府「[国民の祝日について](https://www8.cao.go.jp/chosei/shukujitsu/gaiyou.html)」で公表されている祝日のCSV（1955〜2027年、2026-12-02取得）を加工して作成しました。出典：内閣府ホームページ
- **月相・旧暦・二十四節気などの暦データ**：[Astronomy Engine](https://github.com/cosinekitty/astronomy) 2.1.19（MIT License、Copyright (c) Donald Cross）で計算した結果を収録しています。エンジン自体は同梱していません。
- **タイムゾーン**：moment-timezone に含まれる IANA Time Zone Database（パブリックドメイン）を使用しています。

## 謝辞

開発にあたり、次のプラグインと技術情報を参考にしました。これらのソースコードは取り込んでいません。

- [Supernote プラグイン開発ドキュメント](https://docs.supernote.com/)（Ratta）と sn-plugin-lib
- [SNFolio](https://github.com/Taoist22-Supernote/SNFolio)（Apache-2.0）：ICS の読み込みと予定表示の考え方
- [Task Hub](https://github.com/Sparkinman/task-hub-supernote-plugin)（GPL-3.0-or-later）：プラグインの挙動
- [SuperDashboard](https://github.com/AgP42/SuperDashboard)（MIT）：プラグインの構成
- [supernote-plugin-template](https://github.com/Ziv-Ink/supernote-plugin-template)（MIT）：開発時の転送と更新の手順

Supernote は Ratta の製品名です。Techo は非公式の個人開発プラグインで、Ratta とは関係ありません。
