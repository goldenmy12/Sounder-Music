# Sounder Music — Gerar APK 100% Offline para Android

O projeto já está configurado com **Capacitor** (`capacitor.config.json`) e empacota todo o aplicativo compilado (`dist/`) **dentro do próprio arquivo `.apk`**, funcionando **100% offline no Android** (sem precisar de internet, servidor ou URL externa).

---

## Opção 1: Gerar o APK automaticamente sem instalar nada no PC (GitHub Actions)

1. Exporte ou envie este projeto para um repositório no **GitHub**.
2. Abra a aba **Actions** no repositório e clique em **Build Offline Android APK** → **Run workflow**.
3. Aguarde ~3 minutos e baixe o artefato **`SounderMusic-offline-apk`** diretamente no seu celular Android.
4. Instale o `.apk` no telefone (permitindo instalação de fontes desconhecidas se o Android solicitar).

---

## Opção 2: Compilar o APK localmente no seu computador

Requisitos: Node.js 20+, Java JDK 21 e Android SDK (ou Android Studio).

```bash
npm install
npm run build
npm install @capacitor/core @capacitor/cli @capacitor/android
npx cap add android
npx cap sync android
cd android && ./gradlew assembleDebug
```

O APK offline pronto estará em:
`android/app/build/outputs/apk/debug/app-debug.apk`

---

## Permissões nativas incluídas no APK
- `READ_MEDIA_AUDIO` (Android 13+) e `READ_EXTERNAL_STORAGE` (Android 12 ou inferior) para ler suas pastas e arquivos de música locais.
- `POST_NOTIFICATIONS` para controles de reprodução.
- Armazenamento 100% local (IndexedDB + LocalStorage dentro do WebView offline `https://localhost`).
