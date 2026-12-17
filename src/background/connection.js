// Describe the failing stage without reading chat contents or authentication data.
export function connectionIssue({hasPermission, tabs, monitors, now = Date.now()}) {
  if (!hasPermission) return 'Нет разрешения на сайт. Нажмите «Разрешить доступ к Школково», затем обновите вкладку чата.';
  if (!tabs.length) return 'Откройте https://1.shkolkovo.online/chat и войдите в аккаунт.';
  const active = tabs.find(tab => tab.active) || tabs[0];
  const monitor = monitors[active.id];
  if (!monitor || now - Math.max(monitor.contentAt || 0, monitor.at || 0) > 45000) {
    return 'Скрипт помощника не подключён к вкладке. После установки или перезагрузки расширения обновите страницу чата (Ctrl+Shift+R).';
  }
  if (!monitor.bridgeSeen) return 'Плашка подключена, но данные страницы не поступают. Обновите страницу чата (Ctrl+Shift+R).';
  if (!monitor.ready) return 'Страница ещё не передала список чатов и аккаунт. Дождитесь загрузки чата; если список уже виден, адаптер сайта требует проверки.';
  if (!monitor.online) return 'Сайт сообщает об отключении чата. Проверьте соединение и обновите страницу.';
  return '';
}
