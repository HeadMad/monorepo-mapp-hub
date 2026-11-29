# Конфигурация оболочки и предустановленные мини-приложения

Назад: [документация](README.md) · Смежное: [обновления и манифесты](updates-and-manifests.md) · [API](api/README.md)

Документ отвечает на три вопроса:

1. что лежит в конфиге оболочки и что из него реально читается;
2. откуда оболочка берёт список мини-приложений;
3. как мини-приложение попадает **в саму сборку** (вкомпилируется в APK), а не ставится с каталога.

## 1. Файл конфигурации

`apps/shell-mobile/www/shell-config.json` — обычный JSON внутри `www`, попадает в APK как есть.
Меняется без пересборки нативной части, но требует новой сборки APK, чтобы доехать до устройства.

```json
{
  "startAppUrl": "../launcher/index.html",
  "appId": "com.mapphub.shell",
  "channel": "stable",
  "autoCheckUpdate": true,
  "manifestUrl": "https://raw.githubusercontent.com/HeadMad/monorepo-mapp-hub/main/release-manifest.json"
}
```

| Поле | Читается сейчас | Что означает |
|---|---|---|
| `manifestUrl` | да — `www/js/api/shell/checkUpdate.js` | Адрес `release-manifest.json`: откуда брать версии оболочки и ссылки на APK |
| `autoCheckUpdate` | да — `runtime.checkShellUpdateOnStart()` | Проверять обновление оболочки при старте (молча, без окна) |
| `appId` | нет | Идентификатор приложения оболочки в системе (используется нативной частью/сборкой) |
| `channel` | нет | Канал по умолчанию; фактически канал выбирается настройкой `includeBeta` в `core/store.js` |
| `startAppUrl` | нет | Задел под запуск произвольной стартовой страницы. Сейчас стартовое приложение определяет `runtime.startAppId()`: `startAppId` из настроек → иначе лаунчер (`com.mapphub.launcher`) |

Важно: **списка мини-приложений в этом файле нет.** Конфиг описывает саму оболочку, а не её содержимое.
Список приходит из каталога релиза — см. следующий раздел.

## 2. Откуда берётся список мини-приложений

Список — это каталог релиза, `index.json`, который собирается из репозитория:

```
https://github.com/HeadMad/monorepo-mapp-hub/releases/download/v<SHELL_VERSION>/index.json
```

Адрес строится в `www/js/installer/bundle.js` из `SHELL_VERSION`, то есть **каталог всегда соответствует версии оболочки**:
оболочка `0.2.0-beta.17` смотрит каталог релиза `v0.2.0-beta.17`. Никакой внешней конфигурации для этого не нужно.

Запись каталога:

```json
{
  "id": "com.mapphub.launcher",
  "name": "Лаунчер",
  "version": "0.1.0-beta.7",
  "permissions": ["shell.host"],
  "icon": "icon.svg",
  "archive": "launcher.zip",
  "size": 12345,
  "sha256": "…"
}
```

Собирает его `scripts/pack-miniapps.mjs`: обходит `miniapps/*` (кроме `_sdk`), проверяет `mappmanifest.json`,
пакует папку в ZIP (свой минимальный писатель архива, без внешних зависимостей), считает `sha256`
и пишет `dist/miniapps/index.json` вместе с архивами.

## 3. Что компилируется в сборку: флаг `preinstalled`

Признак «это приложение должно быть в готовой сборке» живёт **в манифесте мини-приложения**:

```json
{
  "id": "com.mapphub.console",
  "name": "Консоль",
  "version": "0.1.0-beta.6",
  "service": true,
  "preinstalled": true,
  "permissions": ["shell.host"]
}
```

| Поле | Что делает |
|---|---|
| `preinstalled: true` | Сборщик кладёт архив в `apps/shell-mobile/www/preinstalled/`, оболочка ставит его на устройство при первом запуске |
| `service: true` | Приложение нельзя открыть напрямую через `shell.navigate` — только как сервисный слой (консоль, диалоги) |
| `icon` | Файл иконки внутри папки приложения, попадает в каталог |

### Конвейер сборки

1. **`node scripts/pack-miniapps.mjs`**
   - `miniapps/<app>/` → `dist/miniapps/<app>.zip`, `sha256`, `size`;
   - `dist/miniapps/index.json` — полный каталог;
   - приложения с `preinstalled` дополнительно копируются в `apps/shell-mobile/www/preinstalled/`
     и перечисляются в `apps/shell-mobile/www/preinstalled/index.json`.
2. **`npx cap sync android`** — папка `www` (вместе с `www/preinstalled`) становится assets APK.
   Это тот самый шаг, на котором «приложения, которые должны быть в готовой сборке», оказываются внутри APK.
3. **Первый старт на устройстве** — `www/js/installer/preinstalled.js`:
   - читает `preinstalled/index.json`;
   - для каждого приложения сравнивает `version` с уже установленной (`compareVersions`);
   - если на устройстве версия старше (или приложения нет) — вызывает нативный
     `MappSystem.installMiniAppArchive({ appId, version, archiveAsset: "preinstalled/<zip>", sha256, manifestJson })`,
     и архив распаковывается **в папку мини-приложений на устройстве**;
   - запись об установке сохраняется в `core/store.js` вместе с разрешениями из манифеста.
4. **Первый запуск без лаунчера** — `runBundleInstall()` предлагает поставить приложения из каталога
   (`runBundleInstall` отфильтровывает `preinstalled`: встроенные в диалог не попадают, они уже в сборке).

Так «сборщик читает конфиг, находит приложения, которые должны быть в готовой сборке, скачивает их
в папку мини-приложений на устройстве и завершает сборку» выражается в двух флагах:
`preinstalled` в манифесте (что включить) и версия каталога из `SHELL_VERSION` (откуда брать архивы).

### Обновление встроенных приложений

- Поднимите `version` в `miniapps/<app>/mappmanifest.json` — при следующем запуске после обновления APK
  `installPreinstalled()` переустановит архив, потому что сравнение версий покажет разницу.
- Разрешения встроенных приложений выдаются автоматически из манифеста: для сервисных слоёв оболочки
  это ожидаемо, для обычных мини-приложений так делать не стоит.
- Приложения, поставленные из каталога, обновляет `www/js/installer/updates.js` — он тянет каталог
  текущей версии оболочки и поднимает установленные копии. Разрешения при этом **не** расширяются:
  берётся уже выданный набор, а новые только помечаются как запрошенные.

## 4. Как добавить приложение в сборку

1. Создать `miniapps/<name>/` с `index.html` и `mappmanifest.json` (`id` в reverse-DNS, `name`, `version`).
2. Поставить `"preinstalled": true`, если приложение должно ехать внутри APK.
3. `node scripts/pack-miniapps.mjs` — проверить, что архив появился в `apps/shell-mobile/www/preinstalled/`.
4. Поднять версию оболочки и собрать APK: `pack:miniapps` и копирование `www/preinstalled` выполняет воркфлоу `.github/workflows/build-android.yml`.
5. На устройстве: приложение уже в списке установленных, ставить вручную не нужно.

## 5. Проверка

- Каталог: `dist/miniapps/index.json` — все приложения; `apps/shell-mobile/www/preinstalled/index.json` — только встроенные.
- Совпадение `sha256` проверяется и при упаковке, и на устройстве при распаковке.
- Если приложение «не обновилось» после пересборки APK — почти всегда забыта версия в его `mappmanifest.json`:
  `installPreinstalled()` пропускает запись, если установленная версия не старше.

Дальше: [обновления и манифесты](updates-and-manifests.md) · [док мини-приложений](api/host.setDock.md)
