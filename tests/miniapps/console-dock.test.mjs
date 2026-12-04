import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

// Регрессия: MappHub.call резолвится прямо результатом host.setDock ({ state, rail, panel, reserved })
// и отклоняется при ошибке. Раньше консоль проверяла res.ok / res.result.state, из-за чего успешный
// ответ всегда показывал «Док недоступен».

const file = join(import.meta.dirname, "../../miniapps/console/index.html");
const html = readFileSync(file, "utf8");
const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes("function setDock"));
assert.ok(script, "inline-скрипт консоли найден");

// Вырезаем applyDock + setDock из скрипта (до toggleDock), чтобы проверить именно их.
const start = script.indexOf("function applyDock(state)");
const end = script.indexOf("function toggleDock()");
assert.ok(start > 0 && end > start, "блок applyDock/setDock найден");
const fragment = script.slice(start, end);

function makeEnv(callImpl) {
  const calls = [];
  const env = {
    dockState: "collapsed",
    railEl: { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } },
    listEl: { scrollTop: 0, scrollHeight: 0 },
    railStatus: { textContent: "" },
    document: { body: { dataset: { dock: "collapsed" } } },
    MappHub: {
      calls: [],
      call(method, params) {
        this.calls.push({ method, params });
        return callImpl(method, params);
      },
    },
  };
  vm.createContext(env);
  vm.runInContext(`${fragment}\n;this.__setDock = setDock; this.__applyDock = applyDock;`, env);
  return env;
}

test("успешный host.setDock применяет состояние и не пишет ошибку", async () => {
  const env = makeEnv(async () => ({ state: "expanded", rail: 40, panel: 380, reserved: 40 }));
  await env.__setDock("expanded");
  assert.equal(env.MappHub.calls[0].method, "host.setDock");
  assert.equal(JSON.stringify(env.MappHub.calls[0].params), JSON.stringify({ state: "expanded" }));
  assert.equal(env.document.body.dataset.dock, "expanded");
  assert.equal(env.railEl.attrs["aria-expanded"], "true");
  assert.equal(env.railStatus.textContent, "");
});

test("сворачивание возвращает data-dock в collapsed", async () => {
  const env = makeEnv(async (_m, p) => ({ state: p.state, rail: 40, panel: 380, reserved: 40 }));
  await env.__setDock("expanded");
  await env.__setDock("collapsed");
  assert.equal(env.document.body.dataset.dock, "collapsed");
  assert.equal(env.railEl.attrs["aria-expanded"], "false");
});

test("ошибка host.setDock показывается в полоске и не меняет состояние", async () => {
  const env = makeEnv(async () => {
    throw new Error("Док недоступен для этого приложения");
  });
  await env.__setDock("expanded");
  assert.equal(env.railStatus.textContent, "Док недоступен для этого приложения");
  assert.equal(env.document.body.dataset.dock, "collapsed");
});

// Панель консоли: одна строка с иконками, тап по полоске разворачивает,
// «Закрыть» убирает док с экрана, тап вне панели сворачивает.
test("в полоске нет стрелки, а на панели три иконки без текстовых кнопок", () => {
  assert.doesNotMatch(html, /rail-grip/);
  assert.match(html, /<button id="copy" class="icon-btn"/);
  assert.match(html, /<button id="clear" class="icon-btn"/);
  assert.match(html, /<button id="close" class="icon-btn"/);
  assert.doesNotMatch(html, />Копировать</);
  assert.doesNotMatch(html, />Свернуть</);
  assert.match(html, /id="copy"[\s\S]*?<svg /);
});

test("тап по полоске переключает док, «Закрыть» убирает его с экрана", () => {
  assert.match(script, /railEl\.onclick = \(\) => toggleDock\(\)/);
  assert.match(script, /closeBtn\.onclick = \(\) => setDock\("hidden"\)/);
});

test("тап вне панели сворачивает развёрнутую консоль", () => {
  assert.match(script, /document\.addEventListener\("click"/);
  assert.match(script, /setDock\("collapsed"\)/);
});

test("у свёрнутой полоски нет тени, а у дока есть волосяная рамка сверху", () => {
  const css = readFileSync(join(import.meta.dirname, "../../apps/shell-mobile/www/css/shell-ui.css"), "utf8");
  assert.doesNotMatch(css, /box-shadow/);
  assert.match(css, /\.svc-dock > iframe \{[\s\S]*?border-top: 1px solid/);
  assert.match(css, /#console-scrim \{[\s\S]*?z-index: 7400/);
});
