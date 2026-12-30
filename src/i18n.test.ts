import { expect, test } from 'bun:test';
import { preferredLanguage } from './i18n';

test('uses the first supported browser language regardless of region or case', () => {
  expect(preferredLanguage(['de-DE', 'RU-kz', 'en'])).toBe('ru');
  expect(preferredLanguage(['en-GB', 'ru-RU'])).toBe('en');
  expect(preferredLanguage(['ru'])).toBe('ru');
});

test('falls back to English without matching a region as a language', () => {
  expect(preferredLanguage(['uk-RU', 'fr-FR'])).toBe('en');
  expect(preferredLanguage([])).toBe('en');
});
