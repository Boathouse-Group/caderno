import { baseLocale, overwriteGetLocale, toLocale } from '#lib/paraglide/runtime.js';

/*
 * In the browser the language is the one the server rendered the page in (`<html lang>`): the
 * stored choice, else the browser's language, else English (hooks.server.ts). This replaces
 * Paraglide's own resolution in the browser, which writes the first language it resolves to the
 * cookie: only the language switch stores one (src/routes/locale/+server.ts).
 */
overwriteGetLocale(() => toLocale(document.documentElement.lang) ?? baseLocale);
