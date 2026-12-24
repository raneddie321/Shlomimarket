#!/bin/bash
set -eu
cd "$(dirname "$0")"
BT=${BT:-/tmp/android-14}
JAR=${JAR:-/tmp/sdk/android-35/android.jar}
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
mkdir -p ../build
mkdir -p "$TMP/res/drawable" "$TMP/classes"
cp ../public/logo.png "$TMP/res/drawable/logo.png"
"$BT/aapt" package -f -M AndroidManifest.xml -S "$TMP/res" -I "$JAR" -F "$TMP/store.apk" -J "$TMP" -m
java -jar "${ECJ:-/tmp/ecj.jar}" -1.8 -proc:none -nowarn -cp "$JAR" -d "$TMP/classes" Market.java "$TMP/il/market/shlomi/admin/R.java"
"$BT/d8" --min-api 26 --lib "$JAR" --output "$TMP" $(find "$TMP/classes" -name '*.class')
(cd "$TMP"; "$BT/aapt" add store.apk classes.dex)
"$BT/zipalign" -f 4 "$TMP/store.apk" "$TMP/aligned.apk"
"$BT/apksigner" sign --ks "$KEYSTORE" --ks-pass env:KEY_PASS --out ../build/ShlomiAdmin.apk "$TMP/aligned.apk"
"$BT/apksigner" verify --verbose ../build/ShlomiAdmin.apk
"$BT/aapt" dump badging ../build/ShlomiAdmin.apk |head -10
