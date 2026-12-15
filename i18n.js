// WebExtension i18n wrapper with safe fallback outside browser contexts (e.g. Deno tests).

/**
 * Look up a localized message by key with optional substitutions and fallback.
 * @param {string} key
 * @param {string | string[] | undefined} subs
 * @param {string} [fallback]
 * @returns {string}
 */
export function t(key, subs, fallback = '') {
  try {
    const msg = globalThis.chrome?.i18n?.getMessage?.(key, subs);
    if (msg) return msg;
  } catch {
    // Ignore when chrome.i18n is unavailable.
  }
  return fallback || key;
}

/**
 * Apply chrome.i18n translations to HTML elements marked with data-i18n / data-i18n-title.
 * @param {Document} [root]
 */
export function applyHtmlI18n(root = document) {
  if (!root) return;
  try {
    const uiLang = globalThis.chrome?.i18n?.getUILanguage?.();
    if (uiLang && root.documentElement) {
      root.documentElement.lang = uiLang.replace('_', '-');
    }
  } catch {
    // Ignore outside extension context.
  }

  root.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (!key) return;
    const msg = t(key);
    if (msg && msg !== key) el.textContent = msg;
  });

  root.querySelectorAll('[data-i18n-title]').forEach((el) => {
    const key = el.getAttribute('data-i18n-title');
    if (!key) return;
    const msg = t(key);
    if (msg && msg !== key) el.setAttribute('title', msg);
  });
}
