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

export async function updateInstalledMiniApps({ timeoutMs = CATALOG_TIMEOUT_MS } = {}) {
  const plugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.MappSystem;
  if (!plugin || typeof plugin.installMiniAppArchive !== "function") return [];

  const catalog = await withTimeout(fetchCatalog(), timeoutMs);
  const updated = [];

  for (const app of catalog) {
    const prior = getInstalled(app.id);
    if (!prior || !prior.version) continue; // ставим только поверх уже установленного
    let newer = false;
    try {
      newer = compareVersions(app.version, prior.version) > 0;
    } catch (e) {
      continue; // некорректная версия в манифесте — пропускаем это приложение
    }
    if (!newer) continue;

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
    } catch (e) {
      // Сбой на одном приложении не должен срывать обновление остальных.
    }
  }

  return updated;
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
