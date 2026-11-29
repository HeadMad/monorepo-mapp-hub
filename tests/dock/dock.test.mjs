import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  resolveDock,
  DOCK_RAIL_DEFAULT,
  DOCK_RAIL_MIN,
  DOCK_RAIL_MAX,
  DOCK_PANEL_MAX_RATIO,
} from "../../apps/shell-mobile/www/js/bridge/dockGeometry.js";

import setDock from "../../apps/shell-mobile/www/js/api/host/setDock.js";

const ROOT = resolve(import.meta.dirname, "../..");
const read = (p) => readFileSync(resolve(ROOT, p), "utf8");

test("свёрнутый и развёрнутый док резервируют одинаковое место", () => {
  const viewport = 800;
  const collapsed = resolveDock({ state: "collapsed" }, viewport);
  const expanded = resolveDock({ state: "expanded" }, viewport);
  // Главное условие задачи: место в потоке не меняется, поэтому приложение-лаунчер
  // не перестраивается при разворачивании консоли.
  assert.equal(collapsed.reserved, expanded.reserved);
  assert.equal(collapsed.reserved, collapsed.rail);
  assert.equal(expanded.reserved, expanded.rail);
});

test("развёрнутый док занимает половину окна", () => {
  assert.equal(resolveDock({ state: "expanded" }, 800).panel, 400);
  assert.equal(resolveDock({ state: "expanded" }, 1000).panel, 500);
});

test("свёрнутый док — полоска 40px по умолчанию", () => {
  const dock = resolveDock({ state: "collapsed" }, 800);
  assert.equal(dock.rail, DOCK_RAIL_DEFAULT);
  assert.equal(dock.reserved, DOCK_RAIL_DEFAULT);
});

test("высота полоски ограничена разумными пределами", () => {
  assert.equal(resolveDock({ state: "collapsed", rail: 1 }, 800).rail, DOCK_RAIL_MIN);
  assert.equal(resolveDock({ state: "collapsed", rail: 9999 }, 800).rail, DOCK_RAIL_MAX);
  assert.equal(resolveDock({ state: "collapsed", rail: "56" }, 800).rail, 56);
});

test("панель не выше 85% окна и выше полоски", () => {
  const tall = resolveDock({ state: "expanded", panel: 5000 }, 800);
  assert.equal(tall.panel, Math.round(800 * DOCK_PANEL_MAX_RATIO));
  const tiny = resolveDock({ state: "expanded", rail: 40, panel: 10 }, 800);
  assert.ok(tiny.panel > tall.rail);
});

test("скрытый док не занимает места", () => {
  const dock = resolveDock({ state: "hidden" }, 800);
  assert.deepEqual(dock, { state: "hidden", rail: 0, panel: 0, reserved: 0 });
});

test("по умолчанию док свёрнут", () => {
  assert.equal(resolveDock({}, 800).state, "collapsed");
});

test("неизвестное состояние дока — ошибка", () => {
  assert.throws(() => resolveDock({ state: "fullscreen" }, 800), /Неизвестное состояние дока/);
});

test("без высоты окна берётся запасная, а не нули", () => {
  const dock = resolveDock({ state: "expanded" }, 0);
  assert.ok(dock.panel >= dock.rail + 80);
  assert.equal(dock.reserved, dock.rail);
});

test("host.setDock обращается к доку вызывающего приложения", () => {
  const seen = [];
  const res = setDock({ state: "expanded" }, { dock: (params) => (seen.push(params), { state: "expanded", rail: 40, panel: 400, reserved: 40 }) });
  assert.deepEqual(seen, [{ state: "expanded" }]);
  assert.equal(res.reserved, 40);
});

test("эндпоинт host.setDock и разрешение shell.host зарегистрированы в оболочке", () => {
  const runtime = read("apps/shell-mobile/www/js/runtime.js");
  assert.match(runtime, /"host\.setDock": "shell\.host"/);
  assert.match(runtime, /dock: \(params\) => this\.applyDock\(params, iframe\)/);
  // Прогресс установки больше не рисуется в основном WebView.
  assert.doesNotMatch(runtime, /dialogs\.installStart/);
});

test("консоль умеет разворачиваться через host.setDock и не рисует свой оверлей поверх лаунчера", () => {
  const consoleHtml = read("miniapps/console/index.html");
  assert.match(consoleHtml, /host\.setDock/);
  assert.match(consoleHtml, /data-dock="collapsed"/);
  // Полоска дока должна совпадать по высоте с --dock-rail оболочки.
  const shellCss = read("apps/shell-mobile/www/css/shell-ui.css");
  assert.match(shellCss, /--dock-rail/);
  assert.match(consoleHtml, /--rail-height: 40px/);
});

// Базовое правило #console-host iframe не задаёт height: id-селектор сильнее
// .svc-dock-expanded > iframe, и тогда полоска (height: 100% хоста = --dock-rail)
// никогда не раскрывалась. Высотой iframe дока управляют только правила дока.
test("высотой iframe дока управляют только правила .svc-dock", () => {
  const shellCss = read("apps/shell-mobile/www/css/shell-ui.css");
  const consoleRule = shellCss
    .split("\n")
    .filter((l) => /^#console-host\s+iframe/.test(l))
    .join("");
  assert.doesNotMatch(consoleRule, /height/);
  // Раскрытая панель задаётся правилом .svc-dock-expanded > iframe.
  assert.match(shellCss, /\.svc-dock-expanded > iframe\s*\{\s*height:\s*var\(--dock-panel/);
});

test("строка установки убрана из мини-приложения диалогов", () => {
  const dialogsHtml = read("miniapps/dialogs/index.html");
  const dialogsApp = read("miniapps/dialogs/app.js");
  assert.doesNotMatch(dialogsHtml, /install-bar/);
  assert.doesNotMatch(dialogsApp, /installStart/);
  // Резерв: оболочка больше не переключает слой диалогов в режим бара.
  assert.doesNotMatch(read("apps/shell-mobile/www/js/dialogs/client.js"), /"bar"/);
});
