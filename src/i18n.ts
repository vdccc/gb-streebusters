import { load, save } from './storage';

type Language = 'en' | 'ru';

function supported(value: unknown): value is Language {
  return value === 'en' || value === 'ru';
}

export function preferredLanguage(languages: readonly string[]): Language {
  for (const tag of languages) {
    const code = tag.split('-', 1)[0].toLowerCase();
    if (supported(code)) return code;
  }
  return 'en';
}

function initialLanguage(): Language {
  if (typeof document === 'undefined') return 'en';
  const override = new URLSearchParams(location.search).get('lang');
  if (supported(override)) return override;
  const saved = load<unknown>('language', null);
  if (supported(saved)) return saved;
  return preferredLanguage(navigator.languages?.length ? navigator.languages : [navigator.language]);
}

// Content tables resolve once, before the garage and game are constructed.
export const language = initialLanguage();

export function t(en: string, ru: string): string {
  return language === 'ru' ? ru : en;
}

export function decimal(value: number, digits?: number): string {
  const text = digits === undefined ? String(value) : value.toFixed(digits);
  return language === 'ru' ? text.replace('.', ',') : text;
}

function translateMarkup(root: ParentNode) {
  for (const node of root.querySelectorAll<HTMLElement>('[data-ru]')) {
    node.textContent = node.dataset.ru!;
  }
  for (const node of root.querySelectorAll<HTMLElement>('[data-ru-label]')) {
    node.setAttribute('aria-label', node.dataset.ruLabel!);
  }
  for (const node of root.querySelectorAll<HTMLElement>('[data-ru-title]')) {
    node.title = node.dataset.ruTitle!;
  }
  for (const template of root.querySelectorAll('template')) translateMarkup(template.content);
}

export function mountLanguage() {
  document.documentElement.lang = language;
  if (language === 'ru') {
    translateMarkup(document);
    document.querySelector<HTMLMetaElement>('meta[name=description]')!.content =
      'Защити городские улицы. Мэрия выдала тебе шланг и наряд на работу.';
  }
  const selector = document.querySelector<HTMLSelectElement>('#language')!;
  selector.value = language;
  selector.addEventListener('change', () => {
    const url = new URL(location.href);
    // Stay in the garage even if the player returned here from a quick-start link.
    url.searchParams.delete('short');
    url.searchParams.delete('yokai');
    if (save('language', selector.value)) url.searchParams.delete('lang');
    else url.searchParams.set('lang', selector.value);
    history.replaceState(history.state, '', url);
    location.reload();
  });
}
