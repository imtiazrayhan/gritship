import { routes, type Destination, type PageCheck } from '../../shared/journey';
import { isRecord } from './ask';

const LIMIT = 1000;
type Probe = { page: PageCheck; route?: Destination; slash?: boolean };

// Only constants from the app go into the script. Even the destination comes back from
// the list, never from the link. Reading tabIndex avoids firing the site's focus handlers.
export const PROBE: string = String.raw`(() => {
  const routes = ${JSON.stringify(routes)};
  // Named forms can shadow properties on document, even in an isolated world.
  const read = key => Reflect.get(Document.prototype, key, document);
  const root = read('documentElement');
  const body = read('body');
  const scroller = read('scrollingElement') || root;
  const base = Reflect.get(Node.prototype, 'baseURI', document);
  const page = {
    blank: true,
    overflow: scroller.scrollWidth > scroller.clientWidth,
    unnamed: 0, unreachable: 0, fields: 0, forms: 0,
  };
  const count = key => { if (page[key] < ${LIMIT}) page[key]++; };
  const all = selector => Document.prototype.querySelectorAll.call(document, selector);
  const visible = el => {
    if (!Element.prototype.checkVisibility.call(el, {
      opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true,
    })) return false;
    const box = Element.prototype.getBoundingClientRect.call(el);
    return box.width > 0 && box.height > 0;
  };
  const named = el => {
    const attr = key => el.getAttribute(key)?.trim();
    if (attr('aria-label') || attr('title')) return true;
    if (attr('aria-labelledby')?.split(/\s+/).some(id =>
      Document.prototype.getElementById.call(document, id)?.textContent.trim())) return true;
    if (el.labels && Array.from(el.labels).some(label => label.textContent.trim())) return true;
    if (el instanceof HTMLInputElement) {
      if (el.type === 'image') return !!attr('alt');
      if (['submit','reset'].includes(el.type)) return true;
      return el.type === 'button' && !!attr('value');
    }
    if (el.matches('textarea,select,[contenteditable]')) return false;
    return el.innerText?.trim() || el.querySelector('svg title')?.textContent.trim()
      || Array.from(el.querySelectorAll('img[alt]')).some(img => img.alt.trim());
  };

  let best = routes.length;
  let slash = false;
  const baseTarget = all('base[target]').length > 0;
  const fields = 'input:not([type=hidden]),textarea,select,[contenteditable]:not([contenteditable=false])';
  const controls = fields + ',button,a[href],summary,[role=button],[role=link],[role=checkbox]'
    + ',[role=radio],[role=switch],[role=tab],[role=menuitem],[role=textbox],[role=combobox],[role=slider]';
  for (const el of all(controls + ',form,img,svg,video,canvas,iframe,object,embed')) {
    if (!visible(el)) continue;
    if (el instanceof HTMLFormElement) {
      count('forms');
      continue;
    }
    page.blank = false;
    if (!el.matches(controls)) continue;
    if (el.matches(fields) && !el.matches('input:is([type=submit],[type=reset],[type=image],[type=button])')) count('fields');
    if (el.matches(':disabled,[aria-disabled=true]') || el.closest('[inert]')) continue;
    if (!named(el)) count('unnamed');
    if (el.tabIndex < 0 && !el.matches('[contenteditable]:not([contenteditable=false]):not([tabindex])')) count('unreachable');

    if (!(el instanceof HTMLAnchorElement) || baseTarget || el.matches('[target],[download]')) continue;
    const raw = el.getAttribute('href');
    if (!raw || /[?#\\\s]/.test(raw)) continue;
    const url = URL.parse(raw, base);
    if (!url || url.origin !== location.origin || !/^https?:$/.test(url.protocol)
        || url.username || url.password || url.href !== url.origin + url.pathname) continue;
    const path = url.pathname;
    if (raw !== path && raw !== path.slice(1) && raw !== url.href) continue;
    const index = routes.findIndex(name => path === '/' + name || path === '/' + name + '/');
    if (index >= 0 && index < best) {
      best = index;
      slash = path.endsWith('/');
    }
  }
  if (page.blank && body) {
    const walker = Document.prototype.createTreeWalker.call(document, body, NodeFilter.SHOW_TEXT);
    const range = new Range();
    for (let text; (text = walker.nextNode());) {
      if (!text.data.trim()) continue;
      let parent = text.parentElement;
      while (parent && getComputedStyle(parent).display === 'contents') parent = parent.parentElement;
      if (!parent || !visible(parent)) continue;
      range.selectNodeContents(text);
      const box = range.getBoundingClientRect();
      if (box.width && box.height) {
        page.blank = false;
        break;
      }
    }
  }
  return best === routes.length ? { page } : { page, route: routes[best], slash };
})()`;

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= LIMIT;
}

function record(value: unknown, keys: string[]): value is Record<string, unknown> {
  return (
    isRecord(value) &&
    Reflect.ownKeys(value).length === keys.length &&
    keys.every((key) => Object.getOwnPropertyDescriptor(value, key)?.value !== undefined)
  );
}

export function probeOf(value: unknown): Probe | null {
  if (!isRecord(value)) return null;
  const keys = ['page'];
  if (Object.hasOwn(value, 'route')) {
    keys.push('route');
    if (Object.hasOwn(value, 'slash')) keys.push('slash');
  }
  if (!record(value, keys)) return null;
  const { page } = value;
  if (!record(page, ['blank', 'overflow', 'unnamed', 'unreachable', 'fields', 'forms']))
    return null;
  const { blank, overflow, unnamed, unreachable, fields, forms } = page;
  if (typeof blank !== 'boolean' || typeof overflow !== 'boolean') return null;
  if (!count(unnamed) || !count(unreachable) || !count(fields) || !count(forms)) return null;
  const result: Probe = { page: { blank, overflow, unnamed, unreachable, fields, forms } };
  if (!Object.hasOwn(value, 'route')) return result;
  const route = routes.find((name) => name === value.route);
  if (!route) return null;
  result.route = route;
  if (Object.hasOwn(value, 'slash')) {
    const { slash } = value;
    if (typeof slash !== 'boolean') return null;
    result.slash = slash;
  }
  return result;
}
