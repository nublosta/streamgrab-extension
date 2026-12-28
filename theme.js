// Theme mode persistence, system preference detection, and live DOM sync.

export const THEME_MODES = ['light', 'auto', 'dark'];
export const THEME_STORAGE_KEY = 'themeMode';
const LEGACY_THEME_KEYS = [THEME_STORAGE_KEY, 'theme', 'settings'];

/**
 * Normalize an arbitrary value into a valid theme mode.
 * @param {unknown} value
 * @returns {'light' | 'auto' | 'dark'}
 */
export function normalizeThemeMode(value) {
  const v = String(value ?? '').trim().toLowerCase();
  return THEME_MODES.includes(v) ? /** @type {'light' | 'auto' | 'dark'} */ (v) : 'auto';
}

/**
 * Resolve theme mode from chrome.storage.local object with legacy key fallback.
 * @param {Record<string, any> | null | undefined} stored
 * @returns {'light' | 'auto' | 'dark'}
 */
export function resolveStoredThemeMode(stored) {
  if (!stored || typeof stored !== 'object') return 'auto';
  if (stored[THEME_STORAGE_KEY] != null) return normalizeThemeMode(stored[THEME_STORAGE_KEY]);
  if (stored.theme != null) return normalizeThemeMode(stored.theme);
  if (stored.settings?.themeMode != null) return normalizeThemeMode(stored.settings.themeMode);
  if (stored.settings?.theme != null) return normalizeThemeMode(stored.settings.theme);
  return 'auto';
}

/**
 * Resolve the effective visual theme given the selected mode and OS preference.
 * @param {'light' | 'auto' | 'dark' | string} mode
 * @param {boolean} systemPrefersDark
 * @returns {'light' | 'dark'}
 */
export function resolveEffectiveTheme(mode, systemPrefersDark) {
  const m = normalizeThemeMode(mode);
  if (m === 'light') return 'light';
  if (m === 'dark') return 'dark';
  return systemPrefersDark ? 'dark' : 'light';
}

/**
 * Read current OS dark-mode preference safely.
 * @param {any} [win]
 * @returns {boolean}
 */
export function readSystemPrefersDark(win = globalThis.window) {
  try {
    const mq = win?.matchMedia?.('(prefers-color-scheme: dark)');
    if (mq && typeof mq.matches === 'boolean') return mq.matches;
  } catch {
    // Ignore when matchMedia is unavailable.
  }
  return true;
}

/**
 * Apply resolved theme ('light' | 'dark') to a Document root element.
 * @param {'light' | 'dark'} theme
 * @param {Document | undefined} [root]
 * @returns {'light' | 'dark'}
 */
export function applyThemeToDocument(theme, root = globalThis.document) {
  const effective = theme === 'light' ? 'light' : 'dark';
  const docEl = root?.documentElement;
  if (docEl) {
    docEl.dataset.theme = effective;
    docEl.classList.toggle('dark', effective === 'dark');
    docEl.classList.toggle('light', effective === 'light');
    if (docEl.style) docEl.style.colorScheme = effective;
  }
  return effective;
}

/**
 * Initialize theme synchronization for an extension UI page (popup or transfer window).
 * Listens to both OS prefers-color-scheme changes and chrome.storage.local updates.
 * @param {{ onChange?: (state: { mode: 'light' | 'auto' | 'dark', theme: 'light' | 'dark' }) => void }} [opts]
 */
export function initThemeSync(opts = {}) {
  const onChange = typeof opts.onChange === 'function' ? opts.onChange : null;
  let currentMode = 'auto';
  let currentTheme = applyThemeToDocument(resolveEffectiveTheme('auto', readSystemPrefersDark()));

  const notify = () => {
    if (onChange) onChange({ mode: currentMode, theme: currentTheme });
  };

  const applyMode = (mode) => {
    currentMode = normalizeThemeMode(mode);
    currentTheme = applyThemeToDocument(resolveEffectiveTheme(currentMode, readSystemPrefersDark()));
    notify();
  };

  const storageLocal = globalThis.chrome?.storage?.local;
  const storageOnChanged = globalThis.chrome?.storage?.onChanged;

  if (storageLocal?.get) {
    try {
      Promise.resolve(storageLocal.get(LEGACY_THEME_KEYS)).then((res) => {
        applyMode(resolveStoredThemeMode(res));
      }).catch(() => {});
    } catch {
      // Ignore outside extension context.
    }
  }

  let mq = null;
  const onMqChange = () => {
    if (currentMode === 'auto') {
      currentTheme = applyThemeToDocument(resolveEffectiveTheme('auto', !!mq?.matches));
      notify();
    }
  };
  try {
    mq = globalThis.window?.matchMedia?.('(prefers-color-scheme: dark)') ?? null;
    if (mq?.addEventListener) mq.addEventListener('change', onMqChange);
    else if (mq?.addListener) mq.addListener(onMqChange);
  } catch {
    // Ignore when matchMedia listener is unavailable.
  }

  const onStorageChange = (changes, areaName) => {
    if (areaName && areaName !== 'local') return;
    if (!changes || typeof changes !== 'object') return;
    if (changes[THEME_STORAGE_KEY]) {
      applyMode(changes[THEME_STORAGE_KEY].newValue);
    } else if (changes.theme) {
      applyMode(changes.theme.newValue);
    } else if (changes.settings) {
      applyMode(resolveStoredThemeMode({ settings: changes.settings.newValue }));
    }
  };

  try {
    storageOnChanged?.addListener?.(onStorageChange);
  } catch {
    // Ignore outside extension context.
  }

  const setMode = (nextMode) => {
    const normalized = normalizeThemeMode(nextMode);
    applyMode(normalized);
    try {
      storageLocal?.set?.({ [THEME_STORAGE_KEY]: normalized });
    } catch {
      // Ignore outside extension context.
    }
    return normalized;
  };

  const dispose = () => {
    try {
      if (mq?.removeEventListener) mq.removeEventListener('change', onMqChange);
      else if (mq?.removeListener) mq.removeListener(onMqChange);
    } catch {}
    try {
      storageOnChanged?.removeListener?.(onStorageChange);
    } catch {}
  };

  return {
    getMode: () => currentMode,
    getTheme: () => currentTheme,
    setMode,
    dispose,
  };
}
