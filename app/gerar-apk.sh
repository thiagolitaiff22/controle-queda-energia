#!/bin/bash
# Gera o aplicativo do prospectador (.apk assinado) e publica em app/download/ para os celulares baixarem.
# Antes de gerar uma versão nova: aumente APP_VERSAO no campo.html (e versionCode em android/app/build.gradle).
# Ferramentas (Java e Android SDK) e a chave de assinatura ficam fora do repositório, em $ANDROID_TOOLS (padrão C:\Users\Admin\android-tools).
set -e
cd "$(dirname "$0")"
T=${ANDROID_TOOLS:-/c/Users/Admin/android-tools}
# usa o Java e o SDK de $T quando existem; senão os do computador (JAVA_HOME com JDK 21, exigido pelo Capacitor 8, e ANDROID_HOME)
# PC Samsung (11/12/2026): JAVA_HOME=C:\Users\Thyag\dev\jdk-21, ANDROID_TOOLS=/c/Users/Thyag/android-tools, SDK em AppData\Local\Android\Sdk
[ -d "$T/jdk" ] && export JAVA_HOME="$(cygpath -w "$(ls -d $T/jdk/*/ | head -1)")"
[ -d "$T/sdk" ] && export ANDROID_HOME="$(cygpath -w $T/sdk)"
export ASSINATURA_APP="${ASSINATURA_APP:-$(cygpath -w $T/assinatura.properties)}"
node montar.js
npx cap sync android > /dev/null
rm -f android/app/build/outputs/apk/release/app-release.apk
(cd android && ./gradlew.bat assembleRelease --no-daemon -q 2>&1 | grep -iv "warning\|deprecat\|unchecked\|Xlint" || true)
V=$(grep -o 'var APP_VERSAO = [0-9]*' ../campo.html | grep -o '[0-9]*$')
mkdir -p download
cp android/app/build/outputs/apk/release/app-release.apk download/rl-advogados.apk
printf '{"versao": %s, "url": "https://thiagolitaiff22.github.io/controle-queda-energia/app/download/rl-advogados.apk"}\n' "$V" > versao.json
"$(cygpath -u "$ANDROID_HOME")/build-tools/$(ls "$(cygpath -u "$ANDROID_HOME")/build-tools" | sort -V | tail -1)/apksigner.bat" verify --print-certs download/rl-advogados.apk | grep -i "signer #1 certificate DN"
echo "APK pronto: app/download/rl-advogados.apk (versão $V)"
