import { BUILD } from './content';
import { t } from './i18n';
import type { BuildKind } from './model';
import { itemArt } from './upgrade-art';

export function mountBuildHelp(toolbar: HTMLElement): void {
  for (const button of toolbar.querySelectorAll<HTMLButtonElement>('.build-button')) {
    const kind = button.dataset.kind as BuildKind;
    const tool = BUILD[kind];
    const help = document.createElement('span');
    help.className = 'build-help';
    // The button already announces the name, price and description.
    help.setAttribute('aria-hidden', 'true');
    const heading = document.createElement('strong');
    heading.textContent = `${tool.name} · ${tool.cost} ${t('CP', 'ГО')}`;
    help.append(itemArt(`build:${kind}`, 'demo'), heading, tool.description);
    button.append(help);
  }
}
