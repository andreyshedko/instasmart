# УмЛента: мобильные приложения и подготовка к сторам

Здесь лежат материалы для Google Play и App Store, а также инструкции по сборке нативных приложений Capacitor.


## RuStore (первый приоритет)

- Тексты и чек-лист: `store/rustore/listing.md`.
- Иконка: `store/rustore/icon-512.png`; скриншоты 16:9 (1080×1920): `store/rustore/screenshots/`.
- Для загрузки использовать подписанный APK: `android/app/build/outputs/apk/release/app-release.apk`.
- Регистрация в RuStore Консоли бесплатная (VK ID); физлицу-резиденту РФ нужен VK Бизнес ID, подтверждённый через Госуслуги. Закрытое тестирование 12 тестеров не требуется.
- После публикации APK при необходимости добавить SHA-256 upload-сертификата в `ANDROID_CERT_SHA256` и передеплоить сайт — для App Links.

## Структура

- `store/rustore/listing.md` — карточка RuStore, комментарии модераторам, сборка APK.
- `store/google-play/listing.md` — название, описания, Data Safety, контент-рейтинг.
- `store/google-play/icon-512.png` — иконка 512×512 без альфа-канала.
- `store/google-play/feature-graphic.png` — feature graphic 1024×500.
- `store/google-play/screenshots/` — 4 скриншота телефона 1170×2532.
- `store/app-store/listing.md` — название, подзаголовок, описание, ключевые слова, App Privacy.
- `store/app-store/icon-1024.png` — иконка 1024×1024 без альфа-канала.
- `store/app-store/screenshots/6.7/` — 4 скриншота 1290×2796 (iPhone 6.7").
- `store/app-store/screenshots/6.5/` — 4 скриншота 1242×2688 (iPhone 6.5").

Пересобрать графику и скриншоты:

```sh
npm run build
npm run store:assets
```

Скрипт `scripts/store-assets.mjs` сам поднимает `vite preview` на `127.0.0.1:4173`, если он ещё не запущен.

## Нативные идентификаторы

- Bundle ID / applicationId: `ru.umlenta.app`
- Название: `УмЛента`
- Версия: `0.2.0` (`versionCode 1`)
- Capacitor `appId`: `ru.umlenta.app`

Нативные иконки и splash-экраны пересобираются из `design/icon-source.jpg` командой:

```sh
npm run native:assets
```

Она также входит в `prebuild`/`predev`.

## Android: сборка

Требования: JDK 21 и Android SDK (platform 36, build-tools 36.0.0). На этом Mac:

- JDK: `/opt/homebrew/opt/openjdk@21`
- SDK: `~/Library/Android/sdk`
- `android/local.properties` создаётся локально и не коммитится.

```sh
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
export PATH="$JAVA_HOME/bin:$PATH"

npm run build
npx cap copy android

# debug APK
cd android
./gradlew assembleDebug
# → app/build/outputs/apk/debug/app-debug.apk

# подписанный release AAB
./gradlew bundleRelease
# → app/build/outputs/bundle/release/app-release.aab
```

Подпись release берётся из `android/keystore.properties` (не коммитится). Keystore и реквизиты лежат в `~/umlenta-keys/` (см. `credentials.txt`). **Обязательно сделай резервную копию keystore и пароля** — без него нельзя будет обновлять приложение в Google Play.

SHA-256 upload-сертификата:

```sh
/opt/homebrew/opt/openjdk@21/bin/keytool -list -v \
  -keystore ~/umlenta-keys/umlenta-release.jks -alias umlenta
```

Для Google Play App Links после включения Play App Signing возьми SHA-256 **app signing certificate** из Play Console → Setup → App signing и добавь в Vercel env `ANDROID_CERT_SHA256` (можно несколько отпечатков через запятую).

## Deep links

Сервер отдаёт ассоциации по адресам:

- `https://umlenta.app/.well-known/apple-app-site-association`
- `https://umlenta.app/.well-known/assetlinks.json`

При сборке (`npm run build`) файлы `dist/.well-known/*` создаются автоматически, если переменные заданы в окружении; сервер также отдаёт их через API. Пока переменные не заданы, оба адреса отвечают `404`. Задай в Vercel (или `.env`) и передеплой проект (изменение env требует нового деплоя):

```sh
APPLE_TEAM_ID=XXXXXXXXXX          # 10 символов, Apple Developer → Membership
APPLE_BUNDLE_ID=ru.umlenta.app
ANDROID_CERT_SHA256=AA:BB:...      # через запятую, если несколько сертификатов
ANDROID_PACKAGE_NAME=ru.umlenta.app
```

Что уже сделано в приложении:

- Android: intent-filter `https://umlenta.app/card/...` с `autoVerify`;
- iOS: `App.entitlements` с `applinks:umlenta.app`;
- `@capacitor/app`: обработка `appUrlOpen` и `getLaunchUrl()` открывает карточку внутри WebView.

На iOS в Apple Developer → App ID нужно включить **Associated Domains**, а в Xcode — capability Associated Domains для `applinks:umlenta.app`. После настройки Team ID и пересборки ссылки `https://umlenta.app/card/...` будут открывать приложение.

## Push-уведомления в нативных приложениях

Сейчас push работает в **PWA** (Web Push + VAPID). В нативной оболочке Web Push не работает, нужен отдельный нативный канал:

1. Установить `@capacitor/push-notifications`.
2. Android: создать проект Firebase, положить `android/app/google-services.json`, настроить FCM HTTP v1 на сервере (service account JSON).
3. iOS: создать APNs Auth Key (`.p8`), загрузить в Firebase, включить Push Notifications capability и `GoogleService-Info.plist`.
4. Добавить на сервер хранение FCM/APNs-токенов и отправку через FCM/APNs (сейчас `/api/admin/push/test` и `/api/cron/push` отправляют только Web Push).

До этого момента в первой нативной версии можно не заявлять Push Notifications capability (iOS) — приложение будет работать без нативных пушей.

## Чек-лист публикации в Google Play

1. Оплатить регистрацию ($25 разово), пройти верификацию личности.
2. Создать приложение: `ru.umlenta.app`, язык по умолчанию — русский.
3. Загрузить `app-release.aab` в Internal testing / Closed testing.
4. Закрытое тестирование: **12 тестеров, 14 дней** (для новых личных аккаунтов), затем Production.
5. Заполнить Store listing (`store/google-play/listing.md`), графику, Data Safety, Content rating, Target audience (13+), Ads = No.
6. Указать privacy policy: `https://umlenta.app/privacy`, support email (завести `support@umlenta.app`).
7. После Play App Signing прописать SHA-256 в `ANDROID_CERT_SHA256` и проверить App Links.

## Чек-лист публикации в App Store

1. Оформить Apple Developer Program ($99/год), получить Team ID.
2. Создать App ID `ru.umlenta.app`, включить Associated Domains (и Push Notifications, если нужны пуши).
3. Создать приложение в App Store Connect, заполнить метаданные из `store/app-store/listing.md`.
4. Загрузить скриншоты, иконку 1024×1024 (без альфы), политику конфиденциальности и App Privacy.
5. Собрать и загрузить архив через Xcode (нужен Mac с Xcode), проверить в TestFlight, отправить на ревью.

## Юридические страницы

- Политика конфиденциальности: `https://umlenta.app/privacy` (обновлена: аккаунт, синхронизация, push, журнал ошибок, удаление аккаунта).
- Условия использования: `https://umlenta.app/terms`.
