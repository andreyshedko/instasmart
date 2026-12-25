# УмЛента: мобильные приложения и подготовка к сторам

Здесь лежат материалы для Google Play и App Store, а также инструкции по сборке нативных приложений Capacitor.


## Структура

- `store/google-play/listing.md` — название, описания, Data Safety, контент-рейтинг.
- `store/google-play/icon-512.png` — иконка 512×512, 32-bit PNG с альфа-каналом.
- `store/google-play/feature-graphic.png` — feature graphic 1024×500.
- `store/google-play/screenshots/` — 4 скриншота телефона 1080×1920 (9:16).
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

1. **Аккаунт Play Console**: оплатить $25 разово, заполнить платёжный профиль (юридическое имя и адрес), пройти верификацию личности по документу, подтвердить email и телефон по OTP.
2. **Проверка устройства**: для нового личного аккаунта подтвердить доступ к физическому Android-устройству (Android 10+) через приложение Play Console.
3. **Создать приложение**: название «УмЛента», язык по умолчанию — русский, тип «Приложение», бесплатное, без рекламы и покупок.
4. **Загрузить AAB** `android/app/build/outputs/bundle/release/app-release.aab` (новые приложения принимаются только в AAB, не APK) во внутреннее тестирование (Internal testing), затем в закрытое (Closed testing).
5. **Закрытое тестирование**: для личных аккаунтов, созданных после 13.11.2023 — минимум **12 тестеров**, непрерывно подписанных на закрытый тест **14 дней**. Затем на дашборде нажать «Подать заявку на доступ к продакшену» и ответить на вопросы.
6. **Store listing**: тексты из `store/google-play/listing.md`, иконка 512×512 (32-bit PNG с альфой), feature graphic 1024×500 (24-bit PNG/JPEG без альфы), 4 скриншота 1080×1920 (9:16, без альфы). Добавить alt-текст к графике.
7. **App content**: Privacy Policy `https://umlenta.app/privacy`; App access — «все функции доступны без ограничений» (аккаунт опционален); Ads — нет; In-app purchases — нет; Data safety — по таблице из `listing.md`; Content rating — по анкете IARC (насилия/контента 18+ нет); Target audience — 13+; реклама и монетизация — нет.
8. **Контакты**: email поддержки (завести `support@umlenta.app`), сайт `https://umlenta.app`.
9. **Публикация**: после одобрения продакшена выпустить Production-релиз; ревью обычно до 7 дней.
10. **Play App Signing**: после загрузки AAB Google подписывает приложение своим app signing ключом. Взять SHA-256 из Play Console → Setup → App signing и добавить в Vercel env `ANDROID_CERT_SHA256`, передеплоить сайт — для App Links.

## Чек-лист публикации в App Store

1. Оформить Apple Developer Program ($99/год), получить Team ID.
2. Создать App ID `ru.umlenta.app`, включить Associated Domains (и Push Notifications, если нужны пуши).
3. Создать приложение в App Store Connect, заполнить метаданные из `store/app-store/listing.md`.
4. Загрузить скриншоты, иконку 1024×1024 (без альфы), политику конфиденциальности и App Privacy.
5. Собрать и загрузить архив через Xcode (нужен Mac с Xcode), проверить в TestFlight, отправить на ревью.

## Юридические страницы

- Политика конфиденциальности: `https://umlenta.app/privacy` (обновлена: аккаунт, синхронизация, push, журнал ошибок, удаление аккаунта).
- Условия использования: `https://umlenta.app/terms`.
