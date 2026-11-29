import { compareVersions } from "../version.js";
import { getInstalled, saveInstalled } from "../core/store.js";
import { fetchCatalog } from "./bundle.js";

// Обновление установленных мини-приложений до версий из каталога текущей оболочки.
//
// Зачем это нужно: installPreinstalled() обновляет только встроенные архивы
// (сейчас это консоль и диалоги). Приложения, поставленные из каталога — лаунчер,
// рынок, браузер, образец, редактор тем — оставались на версии, записанной на
// диске при первой установке. После обновления APK оболочка открывала именно их,
// поэтому исправления в их коде (подключение theme.css) не доезжали до устройства.
//
// Согласия здесь не расширяются: набор разрешений берётся из уже установленной
// записи, а разрешения из манифеста только помечаются как запрошенные.
const CATALOG_TIMEOUT_MS = 8000;

export async function updateInstalledMiniApps({ timeoutMs = CATALOG_TIMEOUT_MS, install = null } = {}) {
  const plugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.MappSystem;
  if (!plugin || typeof plugin.installMiniAppArchive !== "function") return [];

  const catalog = await withTimeout(fetchCatalog(), timeoutMs);

  // Сначала считаем список, потом ставим: прогресс в доке консоли имеет смысл только
  // когда известно общее число приложений.
  const pending = [];
  for (const app of catalog) {
    const prior = getInstalled(app.id);
    if (!prior || !prior.version) continue; // ставим только поверх уже установленного
    let newer = false;
    try {
      newer = compareVersions(app.version, prior.version) > 0;
    } catch (e) {
      continue; // некорректная версия в манифесте — пропускаем это приложение
    }
    if (newer) pending.push({ app, prior });
  }

  // Тихая переустановка на старте тоже должна быть видна в доке: иначе обновление APK
  // выглядит как зависший запуск без единого сообщения.
  const ui = reporter(install);
  if (pending.length) ui.start(`Обновление мини-приложений: ${pending.length}`);

  const updated = [];
  let done = 0;

  for (const { app, prior } of pending) {
    const name = app.name || app.id;
    ui.log(`→ ${name} ${prior.version} → ${app.version}`);

    try {
      await plugin.installMiniAppArchive({
        appId: app.id,
        version: app.version,
        name: app.name,
        archiveUrl: app.archiveUrl,
        sha256: app.sha256 || null,
        manifestJson: JSON.stringify(app),
      });
      saveInstalled({
        ...prior,
        ...app,
        permissions: prior.permissions || [],
        requestedPermissions: app.permissions || prior.requestedPermissions || [],
        installedAt: new Date().toISOString(),
        updatedFrom: prior.version,
      });
      updated.push({ id: app.id, from: prior.version, to: app.version });
      ui.log(`✓ ${name} ${app.version}`);
    } catch (e) {
      // Сбой на одном приложении не должен срывать обновление остальных.
      ui.log(`✕ ${name}: ${(e && e.message) || "ошибка установки"}`);
    }

    done += 1;
    ui.progress(name, Math.round((done / pending.length) * 100));
  }

  if (pending.length) ui.finish(updated.length ? `Обновлено: ${updated.length}` : "Обновление не удалось");

  return updated;
}

// События install.* не должны ломать само обновление: док консоли может быть не поднят,
// а переданный репортёр — неполным.
function reporter(install) {
  const call = (name, ...args) => {
    const fn = install && install[name];
    if (typeof fn !== "function") return;
    try {
      fn(...args);
    } catch (e) {
      /* прогресс в консоли — не критичная часть установки */
    }
  };
  return {
    start: (title) => call("start", title),
    log: (text) => call("log", text),
    progress: (name, percent) => call("progress", name, percent),
    finish: (text) => call("finish", text),
  };
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("каталог недоступен: таймаут")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}
