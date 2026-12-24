# leaddrive-mtm — заметки для Claude

## Порядок доставки — `docs/DELIVERY-ARCHITECTURE.md`

Этот документ главнее всего остального в том, что касается пути изменения до
полевых агентов, и действует одинаково для Claude, Codex и любых будущих сессий.
Коротко: в `main` только через PR; обязательные проверки — `scope` и `tests`
из `ci.yml` (jest и tsc; платного ИИ-ревьюера нет, `agent-review` снят
2026-09-14); APK собирается в CI с fail-closed подписью; перед мержем того, что
увидит агент в поле, владельцу показывают короткий список человеческим языком и
ждут «давай».

Мобильное приложение полевых агентов LeadDrive CRM (React Native 0.84, bare,
Android-first) + admin-panel/backend (легаси, не трогать без задачи).
Приложение живёт в `MTMobileApp/`. Владелец русскоязычный — отвечать по-русски.

## Рабочий цикл релиза (локально на Mac)

- Сборка + файл на рабочий стол: `./MTMobileApp/build-local.sh`
  (release-APK, ~1–5 мин на тёплом gradle). Перед сборкой прогнать тесты.
- Тесты: `cd MTMobileApp && npx jest` (базлайн: все зелёные, ~128).
- Зависимости ставить ТОЛЬКО `npm install --legacy-peer-deps` (peer-конфликт
  @types/react у RN 0.84 — обычный `npm ci` падает).
- `npx tsc --noEmit`: базлайн ~16 строк пре-существующих ошибок (App.tsx
  Platform.Version, Ionicons types, location.ts, global в api-client.test) —
  сравнивать с базлайном, новых не добавлять.
- Эмулятор: `cd MTMobileApp && npx react-native run-android`.

## Версия — менять В ТРЁХ местах одновременно

1. `MTMobileApp/android/app/build.gradle` → versionCode + versionName
2. `MTMobileApp/App.tsx` → `ANDROID_VERSION_CODE` (Sentry-релиз)
3. `MTMobileApp/package.json` → version (его читает build-local.sh и CI)

Версия из `package.json` вдобавок штампуется в EXIF (Model) каждого полевого
фото как provenance — держать её строго `major.minor.patch` без суффиксов:
сервер валидирует тег по `/^v\d+\.\d+\.\d+$/` и иначе отклоняет загрузку с
`invalid_model`. Формат стережёт `__tests__/photo-watermark/provenance-constants.test.ts`.

## Подпись

- Релизный ключ `MTMobileApp/android/app/mtm-release.keystore` живёт только
  локально (в .gitignore). Есть локально → APK подписан релизным ключом и
  обновляет установленное приложение.
- В CI без секрета `MTM_RELEASE_KEYSTORE_B64` сборка фолбэчится на
  debug-подпись (ставится только через удаление старого приложения) —
  gradle сам предупредит.

## Контракт сервера (критично)

Сервер: leaddrive-v2 (прод https://app.leaddrivecrm.org). После LeadShelf-split
(#288/#302 в leaddrive-v2) у сервера ЕСТЬ ТОЛЬКО:
`/api/v1/mtm/mobile/{auth,ping,location,profile,notifications,sync/pull,sync/push}`,
`/api/v1/mtm/{routes,visits,tasks,customers,photos,alerts}`,
`/api/v1/mtm/agents/push-token`.
Домен оборудования УДАЛЁН — не добавлять его обратно в приложение. Заказы вернулись в другом виде (владелец, 2026-12-14): «Sifariş» в визите и «Daha çox → Sifarişlər», сервер `/api/v1/mtm/mobile/orders`, код — `src/services/agent-orders.ts`, `src/store/orders.ts`, `src/screens/orders`. Прежние SKU-экраны не возвращать. Заказ, который офис не принял, остаётся на экране с причиной и сам не удаляется.

**Правила заказа компании** (CRM, плитка «Sifariş qaydaları», 2026-12-24) приходят полем `rules` страницы заказов: `atClient`, `routeDay`, `shelfPhoto`, каждое `off`, `ask` или `required`. Решает сервер. Телефон только заранее говорит, что не так (`orderReminder`), и присылает, где стоял при «Göndər» (`point`), — и то лишь если `atClient` не `off`. Если правило `required` не выполнено, сервер отвечает 422 с кодом, и заказ остаётся на экране с причиной (`notAtClient`, `notOnRoute`, `needsPhoto`). Заказ, которому не хватило только фото полки, телефон отправляет снова сам: фото может ещё лежать в очереди (`PHOTO_RESENDS`).

**Планограмма снова здесь, но другая** (владелец, 2026-12-13: «ты не будешь
делать новое приложение, а добавляешь ещё одну кнопку»): кнопка «Planoqram» в
идущем визите, экран `src/screens/visit/VisitPlanogramsScreen.tsx`. Сервер —
`GET /mobile/planograms` (все полки магазинов агента разом, с картинкой),
`POST /mobile/planograms/reports` (его отметки), фото — обычный `POST /photos` с
`planogramId` и `planogramStage`. Кнопки нет, пока офис не опубликовал полку для
этого магазина. Картинку ничего не распознаёт: отмечает человек, решает офис —
не обещать и не писать в приложении иного. Отдельной вкладки, потока
синхронизации и `commercial` в манифесте для этого нет и не нужно.

**«Necə edim?» — ролик функции на её экране** (владелец, 2026-12-21: «Добавляй»):
восемь роликов лежат внутри APK (`android/app/src/field/res/raw/how_to_*.mp4`, 720p, вместе 3,5 МБ) —
вопрос возникает в клинике, где связи нет. Список и правило «какой на „Bu gün“» — `src/how-to/films.ts`,
кнопка с окном — `src/components/how-to/HowToButton.tsx`, проигрыватель — `HowToFilmView.kt` (свой, без библиотеки).
Места утвердил владелец по макету: «Bu gün» и «Marşrut» — у даты, визит — у «Ziyarət davam edir», карточка клиники, «Yeni həkim»,
«İş yerini dəyiş», «Tapşırıqlar». Окно ничего не знает об экране под ним: ни навигации, ни запросов. Ролики говорят по-азербайджански, поэтому под
другим языком кнопки нет. Изменился экран — пересними его ролик. В LeadDrive Time роликов нет.

**Вход: номер или почта — выбором** (владелец, 2026-12-22: «выбор вход по емеилу или по номеру телефона, если по номеру — список
стран с кодом и потом только формат номера»). На вкладке «Giriş» — «Telefon nömrəsi / E-poçt», по умолчанию номер; телефон,
помнящий почту, открывается на почте. Номер — `src/components/auth/PhoneNumberField.tsx`: страна с флагом и кодом (список —
`src/lib/phone-countries.ts`, тот же, что у поля номера в CRM, Азербайджан первым), рядом только цифры номера, «7/9», короткий
номер до сервера не уходит. Серверу уходит как раньше — `+994501234567`. То же поле — в «İlk giriş» и «Şifrəni unutmusunuz?».
Автопроверки входят почтой: Python-скрипты жмут «E-poçt» через `emulator_signin.email_form_shown`, Maestro —
`route-field/shared/email-way-in.yaml`; «вошёл» проверяется по `login-password`, а не по `login-email`.

Фото визита уходит с `clientPhotoId` и `takenAt` (`photoIdentity`): снятое без
связи доезжает после отметки об уходе, и сервер принимает его, только зная, когда
оно снято. Новый путь отправки фото — с ними же.
Камера визита на любом экране — с `watermark={visitPhotoWatermark(…)}`
(`src/services/visit-photo-watermark.ts`): без него файл уходит без отметки, кто,
где и у кого снял.

- Ошибки API: `api.request()`/`uploadPhoto` пробрасывают `err.code`/`err.status`;
  обрабатываются коды `PHOTO_REQUIRED` (чек-аут без фото) и
  `MAX_PHOTOS_REACHED` (лимит фото) — тексты в i18n `visit.*`.
- sync/pull entities: `routes,customers,visits,tasks`; sync/push: visits
  create/update, tasks update. Полная спека контракта:
  `leaddrive-v2/docs/mtm-mobile-update-spec-2026-07-11.md` и
  `leaddrive-v2/docs/mtm-offline-sync-spec.md`.

## i18n

Три локали: `MTMobileApp/src/i18n/locales/{en,ru,az}.json` — ключи держать
в паритете во всех трёх.

## CI

`.github/workflows/build-apk.yml`: пуш в main/claude/** (с изменениями в
MTMobileApp/) → jest → assembleRelease → APK артефактом и prerelease-релизом
(`Releases` в GitHub). Архитектуры сборки: armeabi-v7a + arm64-v8a
(x86 вырезаны намеренно — время сборки).

`.github/workflows/e2e-emulator.yml` + `scripts/e2e/emulator_signin.py`: ставит
ВЫЛОЖЕННЫЙ APK (по умолчанию — свежую сборку `main`, сверив контрольную сумму)
на чистый эмулятор Android 14 на hosted-раннере и проходит вход против прода:
шаг «компания», её отказы, вкладка «Первый вход», на которой открывается
чистый телефон (код в WhatsApp не запрашивает), форма входа за вкладкой «Вход»,
её отказ, путь назад. Затем входит
тестовым агентом из секретов (`E2E_COMPANY`, `E2E_AGENT_EMAIL`,
`E2E_AGENT_PASSWORD`), открывает шесть вкладок, карточку клиента и форму
«предложить изменение», профиль, сверяет версию и выходит. Только читает: день
не начинает и ничего не отправляет (в форме жмёт «отправить» без изменений и
ждёт отказа приложения — до сервера запрос не доходит) — агент живёт в
настоящей компании. **Репозиторий публичный**: с момента ввода компании агента
скрипт не сохраняет ни снимков, ни дампов, ни журнала устройства, а в отчёте
оставляет только слова из словарей приложения; не выводи оттуда текст экрана
и не называй компанию в файлах, входных параметрах и логах. К агенту привязаны
два клиента — без них шаги карточки красные. Отправка заявки, визит, начало
дня, GPS и камера не покрыты: это запись в чужие данные или железо телефона. Запускается после каждой сборки
`main` и вручную: `gh workflow run e2e-emulator.yml -f release_tag=v3.3.0-build382`.
Обязательной проверкой не является: тестирует уже собранное. Эмулятора нет ни на
Mac владельца, ни на dev-боксе — это единственный. Телефонный APK на Intel-
эмуляторе сам не стартует; что для этого делает скрипт и почему — в
`unpack_handset_code`. Проверку на телефоне (`MTMobileApp/docs/e2e-adb-checklist.md`)
он не заменяет: GPS, камера и ARM-код без трансляции есть только там.
