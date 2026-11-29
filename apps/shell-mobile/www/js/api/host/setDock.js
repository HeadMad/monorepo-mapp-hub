// Управление доком мини-приложения у нижней кромки окна оболочки.
// Меняет док ТОГО приложения, из iframe которого пришёл вызов (см. runtime.applyDock).
export default function (params = {}, context) {
  return context.dock(params);
}
