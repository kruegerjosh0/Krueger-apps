export type BaseThemeMode = 'dark' | 'oled' | 'light';
export type AccentStyleMode = 'minimal' | 'bold' | 'glow';

export interface AccentSwatch {
  hex: string;
  name: string;
  shortLabel: string;
}

export const ACCENT_SWATCHES: readonly AccentSwatch[] = [
  { hex: '#f1c40f', name: 'Brand Gold', shortLabel: 'Gold' },
  { hex: '#bf5af2', name: 'Royal Purple', shortLabel: 'Purple' },
  { hex: '#14b8a6', name: 'Electric Teal', shortLabel: 'Teal' },
  { hex: '#2563eb', name: 'Cobalt Blue', shortLabel: 'Blue' },
  { hex: '#10b981', name: 'Emerald', shortLabel: 'Emerald' },
  { hex: '#e11d48', name: 'Crimson', shortLabel: 'Crimson' },
  { hex: '#f97316', name: 'Safety Orange', shortLabel: 'Orange' },
  { hex: '#38bdf8', name: 'Sky Cyan', shortLabel: 'Cyan' },
  { hex: '#ec4899', name: 'Neon Pink', shortLabel: 'Pink' },
  { hex: '#6366f1', name: 'Indigo', shortLabel: 'Indigo' },
] as const;

export function normalizeBaseTheme(raw?: string | null): BaseThemeMode {
  if (raw === 'oled' || raw === 'light' || raw === 'dark') return raw;
  return 'dark';
}

export function normalizeAccentStyle(raw?: string | null): AccentStyleMode {
  if (raw === 'minimal' || raw === 'bold' || raw === 'glow') return raw;
  return 'bold';
}

export function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = (hex || '').trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  }
  return [241, 196, 15]; // Fallback Brand Gold
}

export function getContrastTextForHex(hex: string): '#111111' | '#ffffff' {
  const [r, g, b] = hexToRgbTuple(hex);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.64 ? '#111111' : '#ffffff';
}

/**
 * Applies base surface theme (Dark Slate, OLED True Black, Daylight Light),
 * primary/secondary/tertiary accent CSS variables (--accent, --accent-soft, --accent-border, --accent-glow),
 * and Accent Intensity / Style classes (minimal, bold, glow) onto documentElement and body.
 */
export function applyVisualTheme(params: {
  baseTheme: BaseThemeMode;
  accent: string;
  accentSecondary?: string;
  accentTertiary?: string;
  accentStyle: AccentStyleMode;
}): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const body = document.body;

  const baseTheme = normalizeBaseTheme(params.baseTheme);
  const accentStyle = normalizeAccentStyle(params.accentStyle);
  const accent = (params.accent || '#f1c40f').trim();
  const [r, g, b] = hexToRgbTuple(accent);
  const rgbStr = `${r}, ${g}, ${b}`;
  const isLight = baseTheme === 'light';

  root.style.setProperty('--accent', accent);
  root.style.setProperty('--accent-rgb', rgbStr);
  root.style.setProperty('--accent-soft', `rgba(${rgbStr}, ${isLight ? '0.13' : '0.16'})`);
  root.style.setProperty('--accent-border', `rgba(${rgbStr}, ${isLight ? '0.50' : '0.52'})`);
  root.style.setProperty('--accent-glow', `rgba(${rgbStr}, ${isLight ? '0.28' : '0.38'})`);
  root.style.setProperty('--accent-contrast', getContrastTextForHex(accent));

  if (params.accentSecondary) {
    root.style.setProperty('--accent-secondary', params.accentSecondary);
  }
  if (params.accentTertiary) {
    root.style.setProperty('--accent-tertiary', params.accentTertiary);
  }

  root.dataset.baseTheme = baseTheme;
  root.dataset.accentStyle = accentStyle;

  body.classList.remove(
    'theme-dark',
    'theme-oled',
    'theme-light',
    'light-mode',
    'accent-minimal',
    'accent-bold',
    'accent-glow'
  );
  body.classList.add(`theme-${baseTheme}`);
  if (isLight) {
    body.classList.add('light-mode');
  }
  body.classList.add(`accent-${accentStyle}`);
}
