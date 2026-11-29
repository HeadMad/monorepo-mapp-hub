import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

// Регрессия на 0.2.0-beta.17: тихое автообновление мини-приложений на старте раньше
// писало только console.info, поэтому в доке консоли после обновления APK было пусто.
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
};

let catalog = [];
let failingArchiveIds = new Set();
const archiveCalls = [];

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

function app(id, version) {
  return { id, name: id.split(".").pop(), version, permissions: [], archive: "a.zip", sha256: "00" };
}

function installed(id, version) {
  localStorage.setItem("installed_app_" + id, JSON.stringify({ id, name: id.split(".").pop(), version, permissions: [] }));
}

// Собираем ровно то, что оболочка публикует в шину: runtime.installUi → install.*
function recorder(events = []) {
  return {
    start: (title) => events.push(["start", title]),
    log: (text) => events.push(["log", text]),
    progress: (name, percent) => events.push(["progress", name, percent]),
    finish: (text) => events.push(["finish", text]),
  };
}

beforeEach(() => {
  store.clear();
  catalog = [];
  archiveCalls.length = 0;
  failingArchiveIds = new Set();
});

test("автообновление показывает прогресс в доке консоли", async () => {
  installed("com.mapphub.launcher", "0.1.0-beta.6");
  installed("com.mapphub.market", "0.1.0-beta.2");
  catalog = [app("com.mapphub.launcher", "0.1.0-beta.7"), app("com.mapphub.market", "0.1.0-beta.3")];

  const events = [];
  const updated = await updateInstalledMiniApps({ install: recorder(events) });

  assert.equal(updated.length, 2);
  assert.equal(events[0][0], "start");
  assert.equal(events[0][1], "Обновление мини-приложений: 2");
  assert.equal(events.at(-1)[0], "finish");
  assert.equal(events.at(-1)[1], "Обновлено: 2");

  const progress = events.filter((e) => e[0] === "progress");
  assert.deepEqual(progress, [
    ["progress", "launcher", 50],
    ["progress", "market", 100],
  ]);

  const logs = events.filter((e) => e[0] === "log").map((e) => e[1]);
  assert.ok(logs.some((l) => l.includes("launcher 0.1.0-beta.6 → 0.1.0-beta.7")), logs.join(" | "));
  assert.ok(logs.includes("✓ market 0.1.0-beta.3"), logs.join(" | "));
});

test("когда обновлять нечего, док не дёргаем пустыми событиями", async () => {
  installed("com.mapphub.launcher", "0.1.0-beta.7");
  catalog = [app("com.mapphub.launcher", "0.1.0-beta.7"), app("com.mapphub.market", "0.1.0-beta.3")];

  const events = [];
  assert.deepEqual(await updateInstalledMiniApps({ install: recorder(events) }), []);
  assert.deepEqual(events, []);
});

test("сбой одного приложения виден в консоли и не срывает остальные", async () => {
  installed("com.mapphub.launcher", "0.1.0-beta.6");
  installed("com.mapphub.market", "0.1.0-beta.2");
  catalog = [app("com.mapphub.launcher", "0.1.0-beta.7"), app("com.mapphub.market", "0.1.0-beta.3")];
  failingArchiveIds = new Set(["com.mapphub.launcher"]);

  const events = [];
  const updated = await updateInstalledMiniApps({ install: recorder(events) });

  assert.deepEqual(updated, [{ id: "com.mapphub.market", from: "0.1.0-beta.2", to: "0.1.0-beta.3" }]);
  const logs = events.filter((e) => e[0] === "log").map((e) => e[1]);
  assert.ok(logs.some((l) => l.startsWith("✕ launcher: сеть недоступна")), logs.join(" | "));
  assert.deepEqual(events.filter((e) => e[0] === "progress").at(-1), ["progress", "market", 100]);
  assert.deepEqual(events.at(-1), ["finish", "Обновлено: 1"]);
});

test("если не обновилось ничего, док сообщает об ошибке, а не о готовности", async () => {
  installed("com.mapphub.launcher", "0.1.0-beta.6");
  catalog = [app("com.mapphub.launcher", "0.1.0-beta.7")];
  failingArchiveIds = new Set(["com.mapphub.launcher"]);

  const events = [];
  await updateInstalledMiniApps({ install: recorder(events) });

  assert.deepEqual(events.at(-1), ["finish", "Обновление не удалось"]);
});

test("сломанный репортёр не мешает самой установке", async () => {
  installed("com.mapphub.launcher", "0.1.0-beta.6");
  catalog = [app("com.mapphub.launcher", "0.1.0-beta.7")];

  const broken = () => {
    throw new Error("док консоли не поднят");
  };
  const updated = await updateInstalledMiniApps({
    install: { start: broken, log: broken, progress: broken, finish: broken },
  });

  assert.deepEqual(updated, [{ id: "com.mapphub.launcher", from: "0.1.0-beta.6", to: "0.1.0-beta.7" }]);
  assert.equal(archiveCalls.length, 1);
});

test("без репортёра автообновление работает как раньше", async () => {
  installed("com.mapphub.launcher", "0.1.0-beta.6");
  catalog = [app("com.mapphub.launcher", "0.1.0-beta.7")];

  const updated = await updateInstalledMiniApps();
  assert.deepEqual(updated, [{ id: "com.mapphub.launcher", from: "0.1.0-beta.6", to: "0.1.0-beta.7" }]);
});
