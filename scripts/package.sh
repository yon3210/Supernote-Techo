#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export JAVA_HOME="${JAVA_HOME:-/Applications/Android Studio.app/Contents/jbr/Contents/Home}"
export PATH="$JAVA_HOME/bin:$PATH"
sdk="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
bt="$sdk/build-tools/${BUILD_TOOLS_VERSION:-36.0.0}"
android="$sdk/platforms/${ANDROID_PLATFORM:-android-37.0}/android.jar"
deps=build/deps
mkdir -p "$deps" artifacts
out=$(mktemp -d "$PWD/build/package.XXXXXX")
mkdir "$out/classes" "$out/dex" "$out/plugin"
fetch() {
  if [[ ! -f "$2" ]]; then curl -fLsS "$1" -o "$2.tmp"; mv "$2.tmp" "$2"; fi
  echo "$3  $2" | shasum -a 256 -c -
}
fetch https://repo.maven.apache.org/maven2/com/facebook/react/react-android/0.79.2/react-android-0.79.2-release.aar "$deps/react.aar" ded89e9c812baae6b4fdde639cbad64740134b8d6090aaffd2d1cf9dbd1096b2
fetch https://repo.maven.apache.org/maven2/org/jetbrains/kotlin/kotlin-stdlib/2.0.21/kotlin-stdlib-2.0.21.jar "$deps/kotlin.jar" f31cc53f105a7e48c093683bbd5437561d1233920513774b470805641bedbc09
unzip -p "$deps/react.aar" classes.jar > "$deps/react.jar"
javac --release 8 -classpath "$android:$deps/react.jar:$deps/kotlin.jar" -d "$out/classes" native/*.java
jar cf "$out/planner.jar" -C "$out/classes" .
"$bt/d8" --min-api 26 --lib "$android" --classpath "$deps/react.jar" --classpath "$deps/kotlin.jar" --output "$out/dex" "$out/planner.jar"
"$bt/aapt2" link --manifest native/AndroidManifest.xml -I "$android" -o "$out/app.apk"
(cd "$out/dex" && zip -q "$out/app.apk" classes.dex)
# PluginHost loads the native ReactPackage from the embedded APK.
"$bt/zipalign" -f 4 "$out/app.apk" "$out/aligned.apk"
key="${PLANNER_SIGNING_STORE:-build/planner-test.jks}"
[[ -f "$key" ]] || { echo "Set PLANNER_SIGNING_STORE to the existing test keystore"; exit 1; }
# The keystore password is read from the environment and never written in this script.
[[ -n "${PLANNER_SIGNING_PASS:-}" ]] || { echo "Set PLANNER_SIGNING_PASS to the keystore password"; exit 1; }
"$bt/apksigner" sign --v4-signing-enabled false --ks "$key" --ks-pass env:PLANNER_SIGNING_PASS --out "$out/plugin/app.npk" "$out/aligned.apk"
"$bt/apksigner" verify "$out/plugin/app.npk"
NODE_ENV=production node scripts/bundle.cjs "$out/plugin"
mkdir -p "$out/plugin/drawable-mdpi"
for image in assets/*.png; do
  cp "$image" "$out/plugin/drawable-mdpi/assets_${image##*/}"
done
cp PluginConfig.json assets/icon.png "$out/plugin/"
cp THIRD_PARTY_NOTICES.md "$out/plugin/SOURCES.md"
mkdir "$out/plugin/licenses"
cp LICENSE "$out/plugin/licenses/Techo.txt"
# Every bundled npm package that ships a license file (see THIRD_PARTY_NOTICES.md).
for pkg in @babel/runtime abort-controller base64-js event-target-shim ical.js invariant \
  memoize-one moment moment-timezone nullthrows promise react react-native regenerator-runtime \
  scheduler sn-plugin-lib stacktrace-parser whatwg-fetch; do
  cp node_modules/"$pkg"/LICENSE "$out/plugin/licenses/${pkg//\//_}.txt"
done
(cd "$out/plugin" && zip -qr "$out/plugin.snplg" .)
version=$(node -p 'require("./PluginConfig.json").versionName')
artifact="artifacts/Techo-$version.snplg"
mv "$out/plugin.snplg" "$artifact"
unzip -tq "$artifact"
