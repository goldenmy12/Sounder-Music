# Sounder Music

Local-files music player focused on real-time listening statistics. It is a React web app,
installable as a PWA, and shipped mainly as an offline Android APK through Capacitor
(`com.sounder.music`). The app was started in Google AI Studio/Antigravity and is now developed with Claude Code.

## Commands

- `npm install --legacy-peer-deps`: install. The flag is required because of Capacitor peer ranges, and CI uses it too.
- `npm run dev`: Vite dev server on port 3000.
- `npm run lint`: `tsc --noEmit`. This is the only static check, so run it before every commit.
- `npm run build`: production bundle in `dist/`, plus the PWA service worker.
- There is no test suite yet.

The APK is built only in CI (`.github/workflows/build-android-apk.yml`), on every push to `main` or by manual dispatch.
The workflow runs `npx cap add android` from scratch, patches `AndroidManifest.xml`, `MainActivity.java`,
`styles.xml` and `build.gradle` with inline Node scripts, then copies in everything from `android-native/`.
`android/` is generated and never committed.

## Layout

- `src/App.tsx` is the root. It holds navigation (`navStack` of `AppScreen`), the player state, the library and the modals.
  Secondary screens are lazy-loaded.
- `src/screens/`: full screens (Home, Library/Search, Player/Lyrics, Stats, Playlist, Profile/Settings, Equalizer, Onboarding).
- `src/components/`: shared UI. `PlayerMorphIsland` (the mini-player that expands into the full player) and `SounderCharts` are the big ones.
- `src/audio/`: playback and library.
  - `soundEngine.ts`: the audio engine. It uses Web Audio plus a 5-band EQ in the browser and delegates to native playback on Android.
  - `nativeBridge.ts`: the only place that talks to the custom Capacitor plugin (`SounderNativePlugin`), for file scanning, playback, widget and device id.
  - `metadataParser.ts`: reads ID3/FLAC/etc. tags in the browser.
  - `*Store.ts` modules: IndexedDB/localStorage persistence (library, lyrics, album/artist metadata, tag overrides, sleep timer).
  - `billingService.ts`: 14-day trial plus founder license keys (shares a salt with `scripts/generate-key.mjs`) and RevenueCat.
- `src/analytics/`: `statsEngine.ts` turns `ListeningEvent`s into all the stats, plus daily mixes, share cards and stats backup/restore.
- `src/services/dynamicPlaylists.ts`: auto-generated "house" playlists.
- `src/types/music.ts`: the core domain types (`Track`, `ListeningEvent`, `EqualizerState`, …).
- `android-native/`: Java sources (plugin, foreground `SounderPlaybackService`, home-screen widget), resources, ProGuard rules and
  the shared debug keystore that keeps APK signatures stable between builds.
- `docs/design/`: design mockups and screenshots from the AI Studio phase. These are reference only and are not bundled.

## Conventions

- UI text is bilingual and Portuguese comes first: `const { tr } = useI18n(); tr('Português', 'English')`. Never hard-code a single language.
- The main target is low-end Android WebViews. `utils/devicePerformance.ts` sets `html[data-perf="lite"]`, so respect it in CSS and canvas work.
  Avoid re-render cascades in `App.tsx`, and use `VirtualList`/`VirtualGrid` (`components/VirtualWindow.tsx`) for long lists.
- Motion: use the springs in `utils/motion.ts` and `styles/motion.css`, and `utils/haptics.ts` for touch feedback.
- Everything is offline. There is no backend. Data lives in IndexedDB/localStorage inside the WebView (`https://localhost`).
- Commits: Conventional Commits in English (`feat(player): …`, `fix(android): …`, `perf: …`).
- Native changes need both sides: the Java in `android-native/` and the TypeScript wrapper in `nativeBridge.ts`.
  New manifest entries must also be patched in by the CI workflow.
