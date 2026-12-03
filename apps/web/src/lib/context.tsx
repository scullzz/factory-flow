import { createContext, useContext } from 'react';
import type { Language } from './types';
import { translate, type Key } from './i18n';
export const LanguageContext = createContext<Language>('ru');
export function useLocale() { const lang = useContext(LanguageContext); return { lang, t: (k: Key) => translate(lang,k), name: (p?: { name: string; name_uz: string }) => p ? (lang === 'uz' ? p.name_uz : p.name) : '—', num: (v: number, max = 2) => new Intl.NumberFormat(lang === 'ru' ? 'ru-RU' : 'uz-UZ', { maximumFractionDigits: max }).format(v), date: (v: string) => new Date(v.length === 10 ? v+'T00:00:00' : v).toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'uz-UZ', { day:'2-digit',month:'short',year:'numeric',timeZone:'Asia/Tashkent' }) }; }
export function today() { return new Intl.DateTimeFormat('en-CA', { timeZone:'Asia/Tashkent', year:'numeric',month:'2-digit',day:'2-digit' }).format(new Date()); }
