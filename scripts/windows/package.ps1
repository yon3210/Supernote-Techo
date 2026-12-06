# Windows port of scripts/package.sh for the normal build.
# Signing: the normal build must be signed with the same keystore as the installed
# plugin (PLANNER_SIGNING_STORE). This script never creates a key.
# -OutDir lets a dry run write somewhere other than artifacts/.
param([string]$OutDir = "artifacts")
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Set-Location (Join-Path $PSScriptRoot "..\..")
$base = $env:LOCALAPPDATA
if (-not $env:JAVA_HOME) { $env:JAVA_HOME = "$base\Programs\jdk-21" }
$node = if ($env:PLANNER_NODE_DIR) { $env:PLANNER_NODE_DIR } else { "$base\Programs\node-v24.23.0-win-x64" }
$env:Path = "$env:JAVA_HOME\bin;$node;$env:Path"
$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { "$base\Android\Sdk" }
$bt = "$sdk\build-tools\$(if ($env:BUILD_TOOLS_VERSION) { $env:BUILD_TOOLS_VERSION } else { '35.0.0' })"
$android = "$sdk\platforms\$(if ($env:ANDROID_PLATFORM) { $env:ANDROID_PLATFORM } else { 'android-35' })\android.jar"
$key = if ($env:PLANNER_SIGNING_STORE) { $env:PLANNER_SIGNING_STORE } else { "build\planner-test.jks" }
if (-not (Test-Path $key)) { throw "Set PLANNER_SIGNING_STORE to the existing keystore of the installed plugin" }
# The keystore password is read from the environment and never written in this script.
if (-not $env:PLANNER_SIGNING_PASS) { throw "Set PLANNER_SIGNING_PASS to the keystore password" }

function Assert-Code($what) { if ($LASTEXITCODE -ne 0) { throw "$what failed ($LASTEXITCODE)" } }
function Get-Dep($url, $dest, $hash) {
  if (-not (Test-Path $dest)) { curl.exe -fLsS $url -o "$dest.tmp"; Assert-Code "download"; Move-Item "$dest.tmp" $dest }
  if ((Get-FileHash $dest -Algorithm SHA256).Hash -ne $hash) { throw "SHA-256 mismatch for $dest" }
}
New-Item -ItemType Directory -Force build\deps, $OutDir | Out-Null
Get-Dep 'https://repo.maven.apache.org/maven2/com/facebook/react/react-android/0.79.2/react-android-0.79.2-release.aar' 'build\deps\react.aar' 'DED89E9C812BAAE6B4FDDE639CBAD64740134B8D6090AAFFD2D1CF9DBD1096B2'
Get-Dep 'https://repo.maven.apache.org/maven2/org/jetbrains/kotlin/kotlin-stdlib/2.0.21/kotlin-stdlib-2.0.21.jar' 'build\deps\kotlin.jar' 'F31CC53F105A7E48C093683BBD5437561D1233920513774B470805641BEDBC09'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$aar = [IO.Compression.ZipFile]::OpenRead("$PWD\build\deps\react.aar")
try { [IO.Compression.ZipFileExtensions]::ExtractToFile($aar.GetEntry('classes.jar'), "$PWD\build\deps\react.jar", $true) } finally { $aar.Dispose() }

$out = Join-Path $PWD ("build\package-" + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Force "$out\classes", "$out\dex", "$out\plugin\drawable-mdpi", "$out\plugin\licenses" | Out-Null
javac --release 8 -Xlint:-options -classpath "$android;build\deps\react.jar;build\deps\kotlin.jar" -d "$out\classes" (Get-ChildItem native\*.java).FullName; Assert-Code "javac"
jar cf "$out\planner.jar" -C "$out\classes" .; Assert-Code "jar"
& "$bt\d8.bat" --min-api 26 --lib $android --classpath build\deps\react.jar --classpath build\deps\kotlin.jar --output "$out\dex" "$out\planner.jar"; Assert-Code "d8"
& "$bt\aapt2.exe" link --manifest native\AndroidManifest.xml -I $android -o "$out\app.apk"; Assert-Code "aapt2"
jar uf "$out\app.apk" -C "$out\dex" classes.dex; Assert-Code "jar uf"
& "$bt\zipalign.exe" -f 4 "$out\app.apk" "$out\aligned.apk"; Assert-Code "zipalign"
& "$bt\apksigner.bat" sign --v4-signing-enabled false --ks $key --ks-pass env:PLANNER_SIGNING_PASS --out "$out\plugin\app.npk" "$out\aligned.apk"; Assert-Code "apksigner sign"
& "$bt\apksigner.bat" verify "$out\plugin\app.npk"; Assert-Code "apksigner verify"
$env:NODE_ENV = 'production'
node scripts\bundle.cjs "$out\plugin"; Assert-Code "bundle"
Get-ChildItem assets\*.png | ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination ("$out\plugin\drawable-mdpi\assets_" + $_.Name) }
Copy-Item PluginConfig.json, assets\icon.png "$out\plugin"
Copy-Item THIRD_PARTY_NOTICES.md "$out\plugin\SOURCES.md"
Copy-Item LICENSE "$out\plugin\licenses\Techo.txt"
# Every bundled npm package that ships a license file (see THIRD_PARTY_NOTICES.md).
foreach ($pkg in '@babel/runtime', 'abort-controller', 'base64-js', 'event-target-shim', 'ical.js', 'invariant',
  'memoize-one', 'moment', 'moment-timezone', 'nullthrows', 'promise', 'react', 'react-native', 'regenerator-runtime',
  'scheduler', 'sn-plugin-lib', 'stacktrace-parser', 'whatwg-fetch') {
  Copy-Item -LiteralPath "node_modules\$pkg\LICENSE" -Destination ("$out\plugin\licenses\" + $pkg.Replace('/', '_') + ".txt")
}
$version = (Get-Content PluginConfig.json -Raw -Encoding UTF8 | ConvertFrom-Json).versionName
$artifact = Join-Path (Resolve-Path $OutDir) "Techo-$version.snplg"
if (Test-Path $artifact) { Remove-Item $artifact }
[IO.Compression.ZipFile]::CreateFromDirectory("$out\plugin", $artifact)
Remove-Item -Recurse -Force $out
Get-FileHash $artifact -Algorithm SHA256
