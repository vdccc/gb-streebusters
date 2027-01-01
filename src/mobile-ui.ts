import { t } from './i18n';

type Drawer = 'build' | 'status';

type MovedNode = { node: HTMLElement; parent: Node; next: Node | null };

export class MobileHud {
  private readonly root = document.documentElement;
  private readonly hud = document.getElementById('hud')!;
  private readonly street = document.getElementById('street')!;
  private readonly dock = document.createElement('div');
  private readonly scrim = document.createElement('div');
  private readonly sheet = document.createElement('section');
  private readonly sheetBody = document.createElement('div');
  private readonly buildTab = document.createElement('button');
  private readonly statusTab = document.createElement('button');
  private readonly buildClose = document.createElement('button');
  private readonly statusClose = document.createElement('button');
  private readonly moved: MovedNode[] = [];
  private readonly observer: MutationObserver;
  private active = false;
  private drawer: Drawer | null = null;

  constructor() {
    this.buildTab.type = 'button';
    this.buildTab.id = 'mobile-build-tab';
    this.buildTab.textContent = t('Field works', 'Оборона');
    this.buildTab.setAttribute('aria-controls', 'build-tools');
    this.buildTab.setAttribute('aria-expanded', 'false');
    this.statusTab.type = 'button';
    this.statusTab.id = 'mobile-status-tab';
    this.statusTab.textContent = t('Status', 'Статус');
    this.statusTab.setAttribute('aria-controls', 'mobile-status-sheet');
    this.statusTab.setAttribute('aria-expanded', 'false');
    this.dock.id = 'mobile-prep-dock';
    this.dock.setAttribute('role', 'group');
    this.dock.setAttribute('aria-label', t('Prep controls', 'Управление подготовкой'));
    this.dock.append(this.buildTab, this.statusTab);

    this.scrim.className = 'mobile-scrim';
    this.scrim.setAttribute('aria-hidden', 'true');

    this.sheet.id = 'mobile-status-sheet';
    this.sheet.className = 'mobile-sheet';
    this.sheet.setAttribute('role', 'region');
    this.sheet.setAttribute('aria-label', t('Shift status', 'Статус смены'));
    const header = document.createElement('header');
    const heading = document.createElement('h2');
    heading.textContent = t('Status', 'Статус');
    this.statusClose.type = 'button';
    this.statusClose.className = 'mobile-sheet-close';
    this.statusClose.textContent = t('Close', 'Закрыть');
    header.append(heading, this.statusClose);
    this.sheetBody.className = 'mobile-sheet-body';
    this.sheet.append(header, this.sheetBody);

    this.buildClose.type = 'button';
    this.buildClose.className = 'mobile-sheet-close';
    this.buildClose.textContent = t('Close', 'Закрыть');
    this.buildClose.setAttribute('aria-label', t('Close field works', 'Закрыть оборону'));
    document.getElementById('build-tools')!.append(this.buildClose);

    this.hud.append(this.scrim, this.dock, this.sheet);

    this.buildTab.addEventListener('click', () => this.toggle('build'));
    this.statusTab.addEventListener('click', () => this.toggle('status'));
    this.buildClose.addEventListener('click', () => this.closeDrawer(true));
    this.statusClose.addEventListener('click', () => this.closeDrawer(true));
    this.scrim.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      this.closeDrawer(true);
    });
    document.getElementById('build-buttons')!.addEventListener('click', (event) => {
      if (this.active && event.target instanceof Element && event.target.closest('.build-button'))
        this.closeDrawer();
    });
    document.querySelector('#build-tools .build-heading')?.addEventListener('click', () => {
      if (this.active && !this.drawer && this.hud.dataset.phase === 'prep') this.openDrawer('build');
    });
    this.street.addEventListener('pointerdown', () => {
      if (this.drawer) this.closeDrawer();
    });
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Escape' || !this.drawer) return;
        event.preventDefault();
        event.stopPropagation();
        this.closeDrawer(true);
      },
      { capture: true },
    );
    this.observer = new MutationObserver(() => this.sync());
    this.observer.observe(this.root, { attributes: true, attributeFilter: ['class'] });
    this.sync();
  }

  closeDrawer(restoreFocus = false) {
    const drawer = this.drawer;
    if (!drawer) return;
    this.drawer = null;
    delete this.hud.dataset.mobileDrawer;
    this.buildTab.setAttribute('aria-expanded', 'false');
    this.statusTab.setAttribute('aria-expanded', 'false');
    if (restoreFocus) {
      const active = document.activeElement;
      if (active instanceof Node && this.hud.contains(active))
        (drawer === 'build' ? this.buildTab : this.statusTab).focus({ preventScroll: true });
    }
  }

  private toggle(drawer: Drawer) {
    if (this.drawer === drawer) this.closeDrawer();
    else this.openDrawer(drawer);
  }

  private openDrawer(drawer: Drawer) {
    if (!this.active) return;
    this.drawer = drawer;
    this.hud.dataset.mobileDrawer = drawer;
    this.buildTab.setAttribute('aria-expanded', String(drawer === 'build'));
    this.statusTab.setAttribute('aria-expanded', String(drawer === 'status'));
  }

  private sync() {
    const next = this.root.classList.contains('mobile-ui');
    if (next === this.active) return;
    this.active = next;
    if (next) this.mount();
    else this.unmount();
  }

  private mount() {
    if (this.moved.length) return;
    const move = (node: Element | null, parent: HTMLElement) => {
      if (!(node instanceof HTMLElement)) return;
      this.moved.push({ node, parent: node.parentNode!, next: node.nextSibling });
      parent.append(node);
    };
    move(document.querySelector('.shift-clock'), this.sheetBody);
    const prep = document.getElementById('prep-actions');
    const bench = document.getElementById('open-bench');
    const repair = document.getElementById('repair-mech');
    move(prep, this.dock);
    move(bench, this.dock);
    move(repair, this.dock);
    move(document.querySelector('.objectives'), this.sheetBody);
    move(document.querySelector('.kit-meter'), this.sheetBody);
    move(document.querySelector('.tank-rack'), this.sheetBody);
    move(document.getElementById('policy-notice'), this.sheetBody);
    move(document.getElementById('impeller-ready'), this.sheetBody);
  }

  private unmount() {
    this.closeDrawer();
    for (const entry of [...this.moved].reverse()) {
      const ref = entry.next && entry.next.parentNode === entry.parent ? entry.next : null;
      entry.parent.insertBefore(entry.node, ref);
    }
    this.moved.length = 0;
  }
}
