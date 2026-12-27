export const THEME_KEY = 'theme';

/**
 * Выполняется до первой отрисовки, чтобы тёмная страница не мигала светлой.
 * Выбор пользователя важнее; пока его нет, тема следует за настройкой системы.
 */
export const THEME_SCRIPT = `(function () {
  var system = matchMedia('(prefers-color-scheme: dark)');
  function apply() {
    var saved = null;
    try { saved = localStorage.getItem('${THEME_KEY}'); } catch (e) {}
    document.documentElement.dataset.theme =
      saved === 'dark' || saved === 'light' ? saved : system.matches ? 'dark' : 'light';
  }
  apply();
  system.addEventListener('change', apply);
  addEventListener('storage', apply);
})();`;
