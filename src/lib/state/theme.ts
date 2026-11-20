// The color theme: the system's scheme, or light or dark as the player chose. A choice is
// data-theme on <html> (layout.css keys the dark tokens on it) and is kept in this browser;
// src/app.html sets it again before the first paint, so it repeats THEME_KEY.
import { storage } from './storage';

export type Theme = 'system' | 'light' | 'dark';

export const THEME_KEY = 'genshin-gacha-calc:theme';

/** The theme in effect, as src/app.html (or a later choice) set it. */
export function currentTheme(): Theme {
	const t = document.documentElement.dataset.theme;
	return t === 'light' || t === 'dark' ? t : 'system';
}

export function applyTheme(theme: Theme): void {
	const root = document.documentElement;
	if (theme === 'system') delete root.dataset.theme;
	else root.dataset.theme = theme;
	try {
		if (theme === 'system') storage()?.removeItem(THEME_KEY);
		else storage()?.setItem(THEME_KEY, theme);
	} catch {
		// Without storage the choice lasts until the page is reloaded.
	}
}
