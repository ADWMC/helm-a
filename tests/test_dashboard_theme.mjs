// Dependency-free VM regressions; no live host, data directory or chat writes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../sidecars/dashboard/theme.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../sidecars/dashboard/styles.css', import.meta.url), 'utf8');
const read = (name) => readFileSync(new URL(`../sidecars/dashboard/${name}`, import.meta.url), 'utf8');

// Small CSS canvas model: deliberately implements only the test fixture colors.
// It also verifies that bare host HSL channels are wrapped as a CSS color.
function canvasContext() {
  let fill = '#000000';
  let pixel = [0, 0, 0, 255];
  const colors = {
    'hsl(0 0% 8%)': [20, 20, 20, 255],
    'hsl(0 0% 96%)': [245, 245, 245, 255],
    'rgb(24, 24, 24)': [24, 24, 24, 255],
    'rgb(240, 240, 240)': [240, 240, 240, 255],
    transparent: [0, 0, 0, 0],
  };
  function parse(value) {
    if (colors[value]) return colors[value];
    if (/^#[\da-f]{6}$/i.test(value)) return [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)).concat(255);
    return null;
  }
  return {
    set fillStyle(value) { if (parse(value)) fill = value; },
    get fillStyle() { return fill; },
    clearRect() { pixel = [0, 0, 0, 0]; },
    fillRect() { pixel = parse(fill); },
    getImageData() { return { data: pixel }; },
  };
}

function frame({ osDark = false, embedded = true, initial = {} } = {}) {
  const attrs = new Map();
  const props = new Map(Object.entries(initial));
  const listeners = [];
  const domReady = [];
  const writes = [];
  let observer;
  let observerOptions;
  const root = {
    style: {
      getPropertyValue: (key) => props.get(key) || '',
      setProperty(key, value) { props.set(key, value); writes.push(key); },
    },
    getAttribute: (key) => attrs.get(key) || null,
    setAttribute(key, value) {
      attrs.set(key, value);
      if (observerOptions?.attributeFilter.includes(key)) observer();
    },
  };
  const media = { matches: osDark, addEventListener(_name, fn) { this.change = fn; } };
  const body = { style: {} };
  const parent = {};
  const window = {
    matchMedia: () => media,
    addEventListener(type, fn, capture) {
      if (type === 'message') listeners.push({ fn, capture: capture === true });
    },
  };
  window.parent = embedded ? parent : window;
  const document = {
    documentElement: root, body, readyState: 'loading',
    createElement: () => ({ getContext: () => canvasContext() }),
    addEventListener(type, fn) { if (type === 'DOMContentLoaded') domReady.push(fn); },
  };
  const context = vm.createContext({
    window, document,
    MutationObserver: class {
      constructor(fn) { observer = fn; }
      observe(target, options) { assert.equal(target, root); observerOptions = options; }
    },
  });
  vm.runInContext(source, context);
  // Official preload theme/body behavior, including the missing source check.
  vm.runInContext(`
    window.addEventListener('message', (event) => {
      if (event.data?.type === 'theme-change') {
        for (const [key, value] of Object.entries(event.data.payload.cssVariables)) {
          document.documentElement.style.setProperty(key, value);
        }
      }
    });
    document.addEventListener('DOMContentLoaded', () => {
      document.body.style.background = 'var(--background, #fafafa)';
      document.body.style.color = 'var(--foreground, #333)';
    });
  `, context);
  return {
    root, props, attrs, writes, body, media,
    ready() { for (const fn of domReady) fn(); },
    theme(cssVariables, extra = {}, from = parent) {
      const event = {
        source: from, data: { type: 'theme-change', payload: { cssVariables, ...extra } },
        stopped: false, stopImmediatePropagation() { this.stopped = true; },
      };
      for (const { fn } of [...listeners].sort((a, b) => Number(b.capture) - Number(a.capture))) {
        fn(event);
        if (event.stopped) break;
      }
      return event;
    },
  };
}

for (const [name, osDark, themeType, background, foreground] of [
  ['light OS / dark host', false, 'dark', '#181818', '#eeeeee'],
  ['dark OS / light host', true, 'light', '#fafafa', '#242424'],
]) {
  test(`theme: ${name} survives SDK root and body writes`, () => {
    const f = frame({ osDark });
    f.theme({ '--background': background, '--foreground': foreground }, { theme: 'Host label', themeType });
    f.ready();
    assert.equal(f.attrs.get('data-ha-theme'), themeType);
    assert.equal(f.props.get('--ha-bg'), background);
    assert.equal(f.props.get('--ha-fg'), foreground);
    assert.equal(f.props.get('--background'), background, 'SDK still receives the official variables');
    assert.equal(f.body.style.background, 'var(--background, #fafafa)', 'SDK body update really ran');
    // VM does not implement the cascade: assert the required CSS bridge contract separately.
    assert.match(css, /body\s*\{[^}]*background:\s*var\(--ha-bg\)\s*!important;[^}]*color:\s*var\(--ha-fg\)\s*!important;/s);
    f.media.matches = !osDark;
    f.media.change();
    assert.equal(f.attrs.get('data-ha-theme'), themeType, 'OS cannot override a host theme');
  });
}

test('theme: dynamic host switches, raw HSL channels and RGB colors', () => {
  const f = frame();
  f.theme({ '--background': '0 0% 8%', '--foreground': '0 0% 96%', '--theme-type': 'dark' });
  assert.equal(f.props.get('--ha-bg'), 'rgb(20, 20, 20)');
  assert.equal(f.props.get('--ha-fg'), 'rgb(245, 245, 245)');
  assert.equal(f.attrs.get('data-ha-theme'), 'dark');
  f.theme({ '--background': 'hsl(0 0% 96%)', '--foreground': 'hsl(0 0% 8%)' });
  assert.equal(f.attrs.get('data-ha-theme'), 'light', 'background luminance replaces stale host metadata');
  f.theme({ '--background': 'rgb(24, 24, 24)', '--foreground': 'rgb(240, 240, 240)' });
  assert.equal(f.attrs.get('data-ha-theme'), 'dark');
  f.theme({ '--background': '#fff', '--foreground': '#222' });
  assert.equal(f.attrs.get('data-ha-theme'), 'light');
});

test('theme: validates type, falls back to background, and uses OS only without host information', () => {
  const f = frame({ osDark: true });
  assert.equal(f.attrs.get('data-ha-theme'), 'dark');
  f.media.matches = false;
  f.media.change();
  assert.equal(f.attrs.get('data-ha-theme'), 'light');
  f.theme({}, { themeType: 'dark', theme: 'Arbitrary label' });
  assert.equal(f.attrs.get('data-ha-theme'), 'dark');
  f.theme({ '--theme-type': 'light' }, { themeType: 'unknown' });
  assert.equal(f.attrs.get('data-ha-theme'), 'light');
  f.theme({ '--background': '#111111' }, { themeType: 'unknown', theme: 'Light label' });
  assert.equal(f.attrs.get('data-ha-theme'), 'dark');
  f.theme({ '--background': 'not-a-color', '--foreground': 'transparent' }, { themeType: 'dark' });
  assert.equal(f.props.get('--ha-bg'), '#181818');
  assert.equal(f.props.get('--ha-fg'), '#e6e6e6');
  f.theme({ '--background': '#111111', '--foreground': '#121212' });
  assert.equal(f.props.get('--ha-fg'), '#e6e6e6', 'unreadable host text gets a readable fallback');
});

test('theme: rejects foreign windows before the SDK listener, including malformed payloads', () => {
  const f = frame();
  const before = [...f.props];
  assert.equal(f.theme({ '--background': '#000', '--ha-bg': '#f00' }, {}, {}).stopped, true);
  assert.deepEqual([...f.props], before);
  for (const malformed of [null, [], 'bad']) assert.equal(f.theme(malformed).stopped, true);
  const standalone = frame({ embedded: false });
  assert.equal(standalone.theme({ '--background': '#000' }).stopped, true);
});

test('theme: preview overrides and restores host without style observer feedback', () => {
  const f = frame({ osDark: true });
  f.theme({ '--background': '#fafafa', '--foreground': '#242424' }, { themeType: 'light' });
  f.root.setAttribute('data-theme', 'dark');
  assert.equal(f.attrs.get('data-ha-theme'), 'dark');
  assert.equal(f.props.get('--ha-bg'), '#181818');
  f.root.setAttribute('data-theme', 'light');
  assert.equal(f.attrs.get('data-ha-theme'), 'light');
  f.root.setAttribute('data-theme', 'auto');
  assert.equal(f.props.get('--ha-bg'), '#fafafa');
  const count = f.writes.length;
  f.media.change();
  assert.equal(f.writes.length, count, 'unchanged role values cause no new writes');
});

test('templates: theme loads before styles/preload, settings closed, flat sections and i18n keys match', () => {
  const translated = new Set();
  const context = { navigator: { language: 'en' }, localStorage: { getItem() {} }, window: {} };
  vm.runInNewContext(read('i18n.js'), context);
  for (const page of ['index.html', 'full.html']) {
    const html = read(page);
    assert.ok(html.indexOf('/theme.js') < html.indexOf('/styles.css'));
    assert.ok(html.indexOf('/theme.js') < html.indexOf('/preload.js'));
    assert.doesNotMatch(html, /<details[^>]*\bopen\b/);
    assert.doesNotMatch(html, /stat-grid|stat-tile|class="card|brand-mark|TASK TOKEN|DISPATCH|DOCTRINE|药丸/);
    assert.equal((html.match(/class="btn"/g) || []).length, 1);
    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(ids.length, new Set(ids).size);
    for (const m of html.matchAll(/data-i18n(?:-placeholder|-aria|-alt)?="([^"]+)"/g)) translated.add(m[1]);
    for (const m of read(page === 'index.html' ? 'app.js' : 'full.js').matchAll(/\$\('([^']+)'\)/g)) {
      assert.ok(ids.includes(m[1]), `${page} missing JS target ${m[1]}`);
    }
  }
  for (const key of translated) assert.notEqual(context.window.HELM_I18N.t(key), key, `missing translation ${key}`);
  assert.match(read('main.mjs'), /\['\/theme\.js', loadPage\('theme\.js'/);
  assert.doesNotMatch(css, /gradient\(|box-shadow\s*:|--ha-accent|stat-grid|stat-tile/);
  assert.match(css, /min-width:\s*900px/);
  assert.match(css, /grid-template-columns:\s*minmax\(0, 3fr\) minmax\(0, 2fr\)/);
});
