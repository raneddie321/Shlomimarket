#!/bin/bash
# Builds the Google Play bundle. SDK is the Android SDK folder and BUNDLETOOL the bundletool jar
# (or a Java classpath holding bundletool and its dependencies).
# Set KEYSTORE, KEY_ALIAS and KEY_PASS to sign it; otherwise the output is unsigned.
set -eu
cd "$(dirname "$0")"
BT="$SDK/build-tools/${BT_VERSION:-36.0.0}"
JAR="$SDK/platforms/android-36/android.jar"
EXE=""; D8="$BT/d8"; SEP=:
if [ -f "$BT/aapt2.exe" ]; then EXE=.exe; D8="$BT/d8.bat"; SEP=";"; fi
TMP=../build/aab
rm -rf "$TMP"
mkdir -p "$TMP/res/drawable" "$TMP/gen" "$TMP/classes" "$TMP/dex" "$TMP/module"
cp ../public/logo.png "$TMP/res/drawable/logo.png"
"$BT/aapt2$EXE" compile --dir "$TMP/res" -o "$TMP/res.zip"
"$BT/aapt2$EXE" link --proto-format --auto-add-overlay -I "$JAR" --manifest AndroidManifest.xml --java "$TMP/gen" -o "$TMP/base.apk" "$TMP/res.zip"
javac -nowarn -encoding UTF-8 -source 8 -target 8 -bootclasspath "$JAR$SEP$BT/core-lambda-stubs.jar" -d "$TMP/classes" Market.java "$TMP/gen/il/market/shlomi/R.java"
(cd "$TMP/classes" && jar cf ../classes.jar .)
"$D8" --release --min-api 26 --lib "$JAR" --output "$TMP/dex" "$TMP/classes.jar"
cd "$TMP/module"
jar xf ../base.apk
mkdir manifest dex
mv AndroidManifest.xml manifest/
cp ../dex/classes.dex dex/
jar cMf ../base.zip .
cd ../..
rm -f ShlomiMarket.aab
java -cp "$BUNDLETOOL" com.android.tools.build.bundletool.BundleToolMain build-bundle --modules=aab/base.zip --output=ShlomiMarket.aab
java -cp "$BUNDLETOOL" com.android.tools.build.bundletool.BundleToolMain validate --bundle=ShlomiMarket.aab
if [ -n "${KEYSTORE:-}" ]; then
  jarsigner -keystore "$KEYSTORE" -storepass:env KEY_PASS ShlomiMarket.aab "$KEY_ALIAS"
  jarsigner -verify ShlomiMarket.aab
else
  echo "Unsigned bundle: sign it before uploading to Google Play"
fi
