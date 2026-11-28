import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

// Окружение оболочки: localStorage и мост Capacitor, к которому обращается модуль.
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
};

let catalog = [];
const archiveCalls = [];
let failingArchiveIds = new Set();

globalThis.window = {
  Capacitor: {
    Plugins: {
      MappSystem: {
        fetchMiniAppCatalog: async () => ({ body: JSON.stringify({ apps: catalog }) }),
        installMiniAppArchive: async (opts) => {
          if (failingArchiveIds.has(opts.appId)) throw new Error("сеть недоступна");
          archiveCalls.push(opts);
        },
      },
    },
  },
};

const { updateInstalledMiniApps } = await import("../../apps/shell-mobile/www/js/installer/updates.js");

function app(id, version, permissions = []) {
  return { id, name: id, version, permissions, archive: `${id.split(".").pop()}.zip`, sha256: "00" };
}

function install(record) {
  localStorage.setItem("installed_app_" + record.id, JSON.stringify(record));
}

beforeEach(() => {
  store.clear();
  catalog = [];
  archiveCalls.length = 0;
  failingArchiveIds = new Set();
});

test("установленное приложение обновляется до версии из каталога", async () => {
  install({ id: "com.mapphub.launcher", name: "Launcher", version: "0.1.0-beta.6", permissions: [] });
  catalog = [app("com.mapphub.launcher", "0.1.0-beta.7")];

  const updated = await updateInstalledMiniApps();

  assert.deepEqual(updated, [{ id: "com.mapphub.launcher", from: "0.1.0-beta.6", to: "0.1.0-beta.7" }]);
  assert.equal(archiveCalls.length, 1);
  assert.equal(archiveCalls[0].version, "0.1.0-beta.7");
  assert.equal(localStorage.getItem("installed_app_com.mapphub.launcher"), JSON.stringify(JSON.parse(localStorage.getItem("installed_app_com.mapphub.launcher"))));
  const saved = JSON.parse(localStorage.getItem("installed_app_com.mapphub.launcher"));
  assert.equal(saved.version, "0.1.0-beta.7");
  assert.equal(saved.updatedFrom, "0.1.0-beta.6");
});

test("приложение той же версии не переустанавливается", async () => {
  install({ id: "com.mapphub.launcher", name: "Launcher", version: "0.1.0-beta.7", permissions: [] });
  catalog = [app("com.mapphub.launcher", "0.1.0-beta.7")];

  const updated = await updateInstalledMiniApps();

  assert.deepEqual(updated, []);
  assert.equal(archiveCalls.length, 0);
});

test("приложение, которого нет на устройстве, не устанавливается само", async () => {
  catalog = [app("com.mapphub.market", "0.1.0-beta.2")];

  const updated = await updateInstalledMiniApps();

  assert.deepEqual(updated, []);
  assert.equal(archiveCalls.length, 0);
  assert.equal(localStorage.getItem("installed_app_com.mapphub.market"), null);
});

test("установленная версия не откатывается к более старой из каталога", async () => {
  install({ id: "com.mapphub.market", name: "Market", version: "0.1.0-beta.2", permissions: [] });
  catalog = [app("com.mapphub.market", "0.1.0-beta.1")];

  const updated = await updateInstalledMiniApps();

  assert.deepEqual(updated, []);
  assert.equal(archiveCalls.length, 0);
});

test("ранее выданные разрешения сохраняются, новые молча не выдаются", async () => {
  install({
    id: "com.mapphub.samplegame",
    name: "Sample",
    version: "0.1.0-beta.2",
    permissions: ["device.info"],
    requestedPermissions: ["device.info", "notifications.alert"],
  });
  catalog = [app("com.mapphub.samplegame", "0.1.0-beta.3", ["device.info", "notifications.alert", "storage.get"])];

  const updated = await updateInstalledMiniApps();

  assert.equal(updated.length, 1);
  const saved = JSON.parse(localStorage.getItem("installed_app_com.mapphub.samplegame"));
  assert.deepEqual(saved.permissions, ["device.info"]);
  assert.deepEqual(saved.requestedPermissions, ["device.info", "notifications.alert", "storage.get"]);
  assert.equal(saved.version, "0.1.0-beta.3");
});

test("сбой на одном приложении не мешает обновить остальные", async () => {
  install({ id: "com.mapphub.launcher", name: "Launcher", version: "0.1.0-beta.6", permissions: [] });
  install({ id: "com.mapphub.samplegame", name: "Sample", version: "0.1.0-beta.2", permissions: [] });
  catalog = [app("com.mapphub.launcher", "0.1.0-beta.7"), app("com.mapphub.samplegame", "0.1.0-beta.3")];
  failingArchiveIds = new Set(["com.mapphub.launcher"]);

  const updated = await updateInstalledMiniApps();

  assert.deepEqual(updated, [{ id: "com.mapphub.samplegame", from: "0.1.0-beta.2", to: "0.1.0-beta.3" }]);
  assert.equal(archiveCalls.length, 1);
  assert.equal(JSON.parse(localStorage.getItem("installed_app_com.mapphub.launcher")).version, "0.1.0-beta.6");
});

test("битая версия в каталоге пропускается, остальные обновляются", async () => {
  install({ id: "com.mapphub.browser", name: "Browser", version: "0.1.0-beta.4", permissions: [] });
  install({ id: "com.mapphub.market", name: "Market", version: "0.1.0-beta.1", permissions: [] });
  catalog = [app("com.mapphub.browser", "не-версия"), app("com.mapphub.market", "0.1.0-beta.2")];

  const updated = await updateInstalledMiniApps();

  assert.deepEqual(updated, [{ id: "com.mapphub.market", from: "0.1.0-beta.1", to: "0.1.0-beta.2" }]);
});

test("без нативного плагина обновление просто не запускается", async () => {
  const saved = globalThis.window;
  globalThis.window = {};
  try {
    assert.deepEqual(await updateInstalledMiniApps(), []);
  } finally {
    globalThis.window = saved;
  }
});
