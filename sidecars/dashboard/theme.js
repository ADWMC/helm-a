// Resolve host colors before preload/body paint. Never inspect the parent DOM.
(() => {
  const root = document.documentElement;
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const defaults = { light: ['#fafafa', '#242424'], dark: ['#181818', '#e6e6e6'] };
  let host = {};
  let hostType = '';

  function mode(value) {
    return value === 'light' || value === 'dark' ? value : '';
  }

  // Hosts have shipped both CSS colors and bare HSL channels.
  function color(raw) {
    if (typeof raw !== 'string' || !raw.trim()) return null;
    let value = raw.trim();
    if (/^[\d.]+(?:deg)?\s+[\d.]+%\s+[\d.]+%(?:\s*\/\s*[\d.]+%?)?$/.test(value)) {
      value = `hsl(${value})`;
    }
    const hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(value);
    if (hex) {
      const digits = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join('') : hex[1];
      return { css: value, rgb: [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16)) };
    }
    // Canvas normalizes named colors, rgb/hsl and modern CSS color spaces.
    // Two sentinels distinguish an invalid assignment from a valid color.
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.fillStyle = '#010203';
    ctx.fillStyle = value;
    const first = ctx.fillStyle;
    ctx.fillStyle = '#040506';
    ctx.fillStyle = value;
    if (first !== ctx.fillStyle) return null;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    if (a !== 255) return null;
    return { css: `rgb(${r}, ${g}, ${b})`, rgb: [r, g, b] };
  }

  function luminance(rgb) {
    const linear = rgb.map((n) => {
      const v = n / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  }

  function contrast(a, b) {
    const x = luminance(a.rgb);
    const y = luminance(b.rgb);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }

  function set(name, value) {
    if (root.style.getPropertyValue(name) !== value) root.style.setProperty(name, value);
  }

  function apply() {
    const preview = mode(root.getAttribute('data-theme'));
    const background = color(host['--background']);
    const foreground = color(host['--foreground']);
    const inferred = background ? (luminance(background.rgb) < 0.179 ? 'dark' : 'light') : '';
    const selected = preview || hostType || mode(host['--theme-type']) || inferred || (media.matches ? 'dark' : 'light');
    const bg = (!preview && background) || color(defaults[selected][0]);
    const fallback = color(defaults[selected][1]);
    const fg = !preview && foreground && contrast(bg, foreground) >= 4.5 ? foreground
      : contrast(bg, fallback) >= 4.5 ? fallback
        : color(luminance(bg.rgb) < 0.179 ? '#ffffff' : '#000000');
    set('--ha-bg', bg.css);
    set('--ha-fg', fg.css);
    if (root.getAttribute('data-ha-theme') !== selected) root.setAttribute('data-ha-theme', selected);
  }

  // Capture before SDK's message listener: its current version does not check
  // event.source. Reject foreign theme messages without changing SDK code.
  window.addEventListener('message', (event) => {
    if (event.data?.type !== 'theme-change') return;
    if (window.parent === window || event.source !== window.parent) {
      event.stopImmediatePropagation();
      return;
    }
    const payload = event.data.payload;
    if (!payload || !payload.cssVariables || typeof payload.cssVariables !== 'object' || Array.isArray(payload.cssVariables)) {
      event.stopImmediatePropagation();
      return;
    }
    host = payload.cssVariables;
    hostType = mode(payload.themeType);
    apply();
  }, true);

  // Observe only the preview attribute, never style or our resolved attribute.
  new MutationObserver(apply).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  media.addEventListener('change', apply);
  for (const key of ['--background', '--foreground', '--theme-type']) {
    host[key] = root.style.getPropertyValue(key).trim();
  }
  apply();
})();
