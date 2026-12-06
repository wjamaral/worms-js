'use client';
import { useSyncExternalStore } from 'react';
import { en, ru, type TranslationKey } from './translations';
export type Language = 'ru' | 'en';
const DEFAULT_LANGUAGE: Language = 'en';
let language: Language = DEFAULT_LANGUAGE;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
};
export function setLanguage(value: Language) {
	try {
		localStorage.setItem('worms-language', value);
	} catch {
		/* Language remains usable without storage. */
	}
	applyLanguage(value);
}
function applyLanguage(value: Language) {
	language = value;
	document.documentElement.lang = value;
	listeners.forEach((listener) => {
		listener();
	});
}
export function initializeLanguage() {
	try {
		const saved = localStorage.getItem('worms-language');
		applyLanguage(saved === 'ru' || saved === 'en' ? saved : DEFAULT_LANGUAGE);
	} catch {
		applyLanguage(DEFAULT_LANGUAGE);
	}
}
export function useI18n() {
	const locale = useSyncExternalStore(
		subscribe,
		() => language,
		() => DEFAULT_LANGUAGE
	);
	return {
		language: locale,
		setLanguage,
		t: (key: TranslationKey) => (locale === 'ru' ? ru : en)[key],
	};
}
