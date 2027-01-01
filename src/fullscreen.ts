import { t } from './i18n';

type FullscreenElement = Element & {
  webkitRequestFullscreen?: () => Promise<void> | void;
  msRequestFullscreen?: () => Promise<void> | void;
};

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null;
  msFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
  msExitFullscreen?: () => Promise<void> | void;
};

type StandaloneNavigator = Navigator & { standalone?: boolean };

const CHANGE_EVENTS = ['fullscreenchange', 'webkitfullscreenchange', 'msfullscreenchange'] as const;
const AUTO_TRIGGERS = '#start-run, #start-short';

function fullscreenElement() {
  const doc = document as FullscreenDocument;
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? doc.msFullscreenElement ?? null;
}

export class FullscreenControl {
  private readonly buttons = [
    ...document.querySelectorAll<HTMLButtonElement>('[data-fullscreen-toggle]'),
  ];
  private readonly supported = (() => {
    const element = document.documentElement as FullscreenElement;
    return (
      typeof element.requestFullscreen === 'function' ||
      typeof element.webkitRequestFullscreen === 'function' ||
      typeof element.msRequestFullscreen === 'function'
    );
  })();
  private readonly standalone =
    (navigator as StandaloneNavigator).standalone === true ||
    matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches;
  private autoRequested = false;

  constructor() {
    for (const button of this.buttons) {
      button.hidden = !this.supported || this.standalone;
      button.addEventListener('click', () => this.toggle());
    }
    for (const event of CHANGE_EVENTS) document.addEventListener(event, () => this.sync());
    // Fullscreen must be requested directly from the player's start gesture. Ask once
    // per page load so dismissing fullscreen with Esc or Back never traps the player.
    window.addEventListener(
      'click',
      (event) => {
        if (this.autoRequested || !this.supported || !(event.target instanceof Element)) return;
        const root = document.documentElement;
        const mobile =
          root.classList.contains('mobile-ui') ||
          root.classList.contains('touch-play') ||
          matchMedia('(pointer: coarse)').matches;
        if (!event.target.closest(AUTO_TRIGGERS) || !mobile) return;
        this.autoRequested = true;
        void this.enter();
      },
      true,
    );
    this.sync();
    const ua = navigator.userAgent;
    const iphone =
      /iPhone|iPod/.test(ua) ||
      (/MacIntel/.test(navigator.platform) && navigator.maxTouchPoints > 1 && /Mobile/.test(ua));
    if (iphone && !this.supported && !this.standalone) this.showHomeScreenHint();
  }

  private async enter() {
    if (!this.supported || fullscreenElement()) return;
    const element = document.documentElement as FullscreenElement;
    try {
      if (element.requestFullscreen) await element.requestFullscreen({ navigationUI: 'hide' });
      else if (element.webkitRequestFullscreen) await element.webkitRequestFullscreen();
      else if (element.msRequestFullscreen) await element.msRequestFullscreen();
    } catch {
      // Browser policy or device limitations leave the page in normal windowed mode.
    }
    this.sync();
  }

  private async exit() {
    if (!fullscreenElement()) return;
    const doc = document as FullscreenDocument;
    try {
      if (doc.exitFullscreen) await doc.exitFullscreen();
      else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
      else if (doc.msExitFullscreen) await doc.msExitFullscreen();
    } catch {
      // Exit failures are harmless; fullscreenchange keeps the controls in sync.
    }
    this.sync();
  }

  private toggle() {
    if (fullscreenElement()) void this.exit();
    else void this.enter();
  }

  private sync() {
    const active = Boolean(fullscreenElement());
    const label = active
      ? t('Exit fullscreen', 'Выйти из полноэкранного режима')
      : t('Fullscreen', 'Полноэкранный режим');
    for (const button of this.buttons) {
      button.setAttribute('aria-pressed', String(active));
      button.setAttribute('aria-label', label);
      button.title = label;
      button.dataset.fullscreen = active ? 'on' : 'off';
      button
        .querySelector('use')
        ?.setAttribute('href', active ? '#fullscreen-exit-icon' : '#fullscreen-icon');
    }
    document.documentElement.dataset.fullscreen = active ? 'on' : 'off';
  }

  private showHomeScreenHint() {
    const note = document.createElement('aside');
    note.className = 'ios-fullscreen-note';
    note.setAttribute('role', 'note');
    const text = document.createElement('span');
    text.textContent = t(
      'iPhone: Share → Add to Home Screen to play without browser bars.',
      'iPhone: «Поделиться» → «На экран „Домой“», чтобы играть без панелей браузера.',
    );
    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.textContent = t('Got it', 'Понятно');
    dismiss.addEventListener('click', () => note.remove());
    note.append(text, dismiss);
    document.body.append(note);
  }
}
