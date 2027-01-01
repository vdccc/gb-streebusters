import assert from 'node:assert/strict';
import type { Page } from 'playwright-core';

type Rect = { left: number; right: number; top: number; bottom: number };

async function readModal(page: Page, selector: string) {
  return page.evaluate((selector) => {
    const dialog = document.querySelector<HTMLElement>(selector);
    if (!dialog) return null;
    const visible = (el: Element) => {
      const style = getComputedStyle(el);
      return (
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        (el as HTMLElement).getClientRects().length > 0
      );
    };
    const clipped = (el: Element) => {
      const box = el.getBoundingClientRect();
      for (let parent = el.parentElement; parent && parent !== dialog; parent = parent.parentElement) {
        const style = getComputedStyle(parent);
        const clip = parent.getBoundingClientRect();
        if (
          /(auto|scroll|hidden)/.test(style.overflowX) &&
          (box.left < clip.left - 0.5 || box.right > clip.right + 0.5)
        )
          return true;
        if (
          /(auto|scroll|hidden)/.test(style.overflowY) &&
          (box.top < clip.top - 0.5 || box.bottom > clip.bottom + 0.5)
        )
          return true;
      }
      return false;
    };
    const rect = dialog.getBoundingClientRect();
    const viewport = { width: innerWidth, height: innerHeight };
    const outside = Array.from(dialog.querySelectorAll('*'))
      .filter(visible)
      .filter((el) => {
        if (clipped(el)) return false;
        const box = el.getBoundingClientRect();
        return (
          box.left < -0.5 ||
          box.right > viewport.width + 0.5 ||
          box.top < -0.5 ||
          box.bottom > viewport.height + 0.5
        );
      })
      .map((el) => `${el.tagName.toLowerCase()}.${(el as HTMLElement).className}`);
    const actions = Array.from(
      dialog.querySelectorAll<HTMLElement>(
        '.sheet-actions > :is(a, button), .briefing-actions > :is(a, button), .kit-draft footer > :is(a, button)',
      ),
    ).filter(visible);
    const badActions = actions
      .filter((el) => {
        const box = el.getBoundingClientRect();
        return (
          box.left < rect.left - 0.5 ||
          box.right > rect.right + 0.5 ||
          box.top < rect.top - 0.5 ||
          box.bottom > rect.bottom + 0.5 ||
          box.width < 44 ||
          box.height < 44
        );
      })
      .map((el) => {
        const box = el.getBoundingClientRect();
        return `${(el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 28)} (${Math.round(box.width)}x${Math.round(box.height)})`;
      });
    const cards = Array.from(
      dialog.querySelectorAll<HTMLElement>('.kit-options > button, #upgrade-choices > button'),
    ).filter(visible);
    const badCards = cards
      .filter((el) => {
        const box = el.getBoundingClientRect();
        return (
          box.left < rect.left - 0.5 ||
          box.right > rect.right + 0.5 ||
          box.width < 44 ||
          box.height < 44 ||
          el.scrollHeight > el.clientHeight + 1 ||
          el.scrollWidth > el.clientWidth + 1
        );
      })
      .map((el) => {
        const box = el.getBoundingClientRect();
        return `${(el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 28)} (${Math.round(box.width)}x${Math.round(box.height)})`;
      });
    return {
      viewport,
      rect: {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
      } satisfies Rect,
      documentWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth,
      scrollWidth: dialog.scrollWidth,
      clientWidth: dialog.clientWidth,
      outside,
      badActions,
      badCards,
    };
  }, selector);
}

export async function assertModalFits(page: Page, selector: string, name: string) {
  const modal = await readModal(page, selector);
  assert(modal, `${name}: missing visible modal ${selector}`);
  assert(
    modal.documentWidth <= modal.viewport.width,
    `${name}: document overflows horizontally (${modal.documentWidth}/${modal.viewport.width})`,
  );
  assert(
    modal.bodyWidth <= modal.viewport.width,
    `${name}: body overflows horizontally (${modal.bodyWidth}/${modal.viewport.width})`,
  );
  assert(
    modal.scrollWidth <= modal.clientWidth + 1,
    `${name}: modal scrolls horizontally (${modal.scrollWidth}/${modal.clientWidth})`,
  );
  assert.deepEqual(
    modal.outside,
    [],
    `${name}: unclipped content leaves the viewport (${modal.outside.slice(0, 5).join(', ')})`,
  );
  assert.deepEqual(
    modal.badActions,
    [],
    `${name}: actions leave the modal or are under 44px (${modal.badActions.join(', ')})`,
  );
  assert.deepEqual(
    modal.badCards,
    [],
    `${name}: cards clip content or are under 44px (${modal.badCards.join(', ')})`,
  );
  const left = modal.rect.left;
  const right = modal.viewport.width - modal.rect.right;
  const top = modal.rect.top;
  const bottom = modal.viewport.height - modal.rect.bottom;
  assert(
    left >= -0.5 && right >= -0.5 && top >= -0.5 && bottom >= -0.5,
    `${name}: modal leaves the viewport (${left}, ${right}, ${top}, ${bottom})`,
  );
  assert(
    Math.abs(left - right) <= 1,
    `${name}: modal is not centered horizontally (${left.toFixed(1)} vs ${right.toFixed(1)})`,
  );
  assert(
    Math.abs(top - bottom) <= 1,
    `${name}: modal is not centered vertically (${top.toFixed(1)} vs ${bottom.toFixed(1)})`,
  );
}
