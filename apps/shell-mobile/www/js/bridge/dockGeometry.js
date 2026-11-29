// Геометрия дока (нижней панели мини-приложения, запущенного в параллельном iframe).
//
// Правило, ради которого всё затевалось: в свёрнутом и развёрнутом состоянии место, которое док
// занимает в потоке оболочки, ОДИНАКОВО и равно высоте полоски (rail). Поэтому основной iframe
// приложения не меняет высоту при разворачивании — вёрстка не прыгает, а развёрнутая панель просто
// накрывает содержимое сверху. Высота полоски зарезервирована всегда, пока док не скрыт.

export const DOCK_STATES = ["hidden", "collapsed", "expanded"];
export const DOCK_RAIL_DEFAULT = 40;
export const DOCK_RAIL_MIN = 24;
export const DOCK_RAIL_MAX = 160;
// Развёрнутый док — половина окна.
export const DOCK_PANEL_RATIO = 0.5;
// Но не выше 85% окна, чтобы не превращаться в полноэкранный режим.
export const DOCK_PANEL_MAX_RATIO = 0.85;
// Минимальный зазор между полоской и развёрнутой панелью.
export const DOCK_PANEL_GAP = 80;
const FALLBACK_VIEWPORT = 800;

function clampInt(value, min, max) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

/**
 * @param {{state?: "hidden"|"collapsed"|"expanded", rail?: number, panel?: number}} params
 * @param {number} viewportHeight высота окна оболочки в пикселях
 * @returns {{state: string, rail: number, panel: number, reserved: number}}
 *   reserved — сколько места док занимает в потоке (не зависит от collapsed/expanded).
 */
export function resolveDock(params = {}, viewportHeight = 0) {
  const state = params.state === undefined ? "collapsed" : String(params.state);
  if (!DOCK_STATES.includes(state)) {
    throw new Error(`Неизвестное состояние дока: ${state}`);
  }
  if (state === "hidden") return { state, rail: 0, panel: 0, reserved: 0 };

  const viewportRaw = Math.round(Number(viewportHeight));
  // Высоту окна в момент вызова может не быть (например, в вебвью до layout) — берём запасную.
  const viewport = Number.isFinite(viewportRaw) && viewportRaw > 0 ? viewportRaw : FALLBACK_VIEWPORT;
  const rail = clampInt(params.rail === undefined ? DOCK_RAIL_DEFAULT : params.rail, DOCK_RAIL_MIN, DOCK_RAIL_MAX);
  const panelMin = rail + DOCK_PANEL_GAP;
  const panelMax = Math.max(panelMin, Math.round(viewport * DOCK_PANEL_MAX_RATIO));
  const wanted = params.panel === undefined ? Math.round(viewport * DOCK_PANEL_RATIO) : Number(params.panel);
  const panel = Math.min(panelMax, Math.max(panelMin, Math.round(Number.isFinite(wanted) ? wanted : panelMin)));

  return { state, rail, panel, reserved: rail };
}
