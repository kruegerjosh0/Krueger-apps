import React, { useState } from 'react';
import { PrintSettings, SystemConstants } from '../../types';
import { CloudSyncAccountCard, CloudSyncAccountProps } from '../CloudSyncAccountCard';
import {
  ACCENT_SWATCHES,
  AccentStyleMode,
  BaseThemeMode,
} from '../../utils/themeHelpers';
import {
  INTERIOR_DEFAULT_GAL_RATE,
  EXTERIOR_DEFAULT_GAL_RATE,
  getDefaultPaintPricePerGal,
} from '../../utils/projectHelpers';

interface SettingsModalProps {
  settings: PrintSettings;
  constants: SystemConstants;
  baseTheme: BaseThemeMode;
  accentColor: string;
  accentStyle: AccentStyleMode;
  customLogo?: string | null;
  onUpdateSettings: (settings: PrintSettings) => void;
  onUpdateConstants: (constants: SystemConstants) => void;
  onUpdateTheme: (theme: BaseThemeMode) => void;
  onPickAccent: (hex: string) => void;
  onUpdateAccentStyle: (style: AccentStyleMode) => void;
  onUploadLogo: (file: File) => void;
  onRemoveLogo?: () => void;
  onClose: () => void;
  onToast: (msg: string) => void;
  onOpenDataBackup?: () => void;
  cloudSync?: CloudSyncAccountProps;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  constants,
  baseTheme,
  accentColor,
  accentStyle,
  customLogo,
  onUpdateSettings,
  onUpdateConstants,
  onUpdateTheme,
  onPickAccent,
  onUpdateAccentStyle,
  onUploadLogo,
  onRemoveLogo,
  onClose,
  onToast,
  onOpenDataBackup,
  cloudSync,
}) => {
  const [motto, setMotto] = useState(settings.motto || '');
  const [hdr, setHdr] = useState(settings.hdr || '');
  const [t1, setT1] = useState(settings.t1 || '');
  const [t2, setT2] = useState(settings.t2 || '');
  const [t3, setT3] = useState(settings.t3 || '');
  const [t4, setT4] = useState(settings.t4 || '');

  const [spreadRate, setSpreadRate] = useState(constants.spreadRate);
  const [repairRate, setRepairRate] = useState(constants.repairRate);
  const [irsRate, setIrsRate] = useState(constants.irsRate);
  const [interiorPaintRate, setInteriorPaintRate] = useState<string>(() =>
    String(getDefaultPaintPricePerGal('INTERIOR', constants))
  );
  const [exteriorPaintRate, setExteriorPaintRate] = useState<string>(() =>
    String(getDefaultPaintPricePerGal('EXTERIOR', constants))
  );

  const handleSaveAll = () => {
    const parsedInterior = parseFloat(interiorPaintRate);
    const parsedExterior = parseFloat(exteriorPaintRate);
    const nextInteriorRate =
      Number.isFinite(parsedInterior) && parsedInterior > 0
        ? Math.round(parsedInterior * 100) / 100
        : INTERIOR_DEFAULT_GAL_RATE;
    const nextExteriorRate =
      Number.isFinite(parsedExterior) && parsedExterior > 0
        ? Math.round(parsedExterior * 100) / 100
        : EXTERIOR_DEFAULT_GAL_RATE;

    onUpdateSettings({
      ...settings,
      motto: motto.trim(),
      hdr: hdr.trim(),
      t1: t1.trim(),
      t2: t2.trim(),
      t3: t3.trim(),
      t4: t4.trim(),
    });
    onUpdateConstants({
      spreadRate: Number(spreadRate) || 350,
      repairRate: Number(repairRate) || 75,
      irsRate: Number(irsRate) || 0.725,
      paintCostPerGal: nextInteriorRate,
      interiorPaintRate: nextInteriorRate,
      exteriorPaintRate: nextExteriorRate,
    });
    onToast('✔ Settings Saved');
    onClose();
  };

  const activeSwatch =
    ACCENT_SWATCHES.find((s) => s.hex.toLowerCase() === (accentColor || '').toLowerCase()) || null;

  const baseThemeOptions: Array<{
    id: BaseThemeMode;
    label: string;
    sub: string;
    previewBg: string;
    previewText: string;
  }> = [
    {
      id: 'dark',
      label: 'Dark Slate',
      sub: 'Crisp slate dark',
      previewBg: '#0b0f17',
      previewText: '#f8fafc',
    },
    {
      id: 'oled',
      label: 'OLED True Black',
      sub: 'Pure #000000 black',
      previewBg: '#000000',
      previewText: '#ffffff',
    },
    {
      id: 'light',
      label: 'Daylight Light',
      sub: 'High-contrast white',
      previewBg: '#ffffff',
      previewText: '#0f172a',
    },
  ];

  const accentStyleOptions: Array<{
    id: AccentStyleMode;
    label: string;
    desc: string;
  }> = [
    {
      id: 'minimal',
      label: 'Minimal',
      desc: 'Accent on buttons, toggles & active nav only',
    },
    {
      id: 'bold',
      label: 'Bold Trim',
      desc: 'Adds accent trim to header, pinned cards, Tools & section headers',
    },
    {
      id: 'glow',
      label: 'Glow Trim',
      desc: 'Bold Trim + subtle accent glow on active buttons, nav pills & header',
    },
  ];

  return (
    <div className="fixed inset-0 z-[70] bg-black/85 backdrop-blur-sm flex flex-col p-3 sm:p-5 overflow-y-auto animate-in fade-in">
      <div
        data-settings-modal="true"
        className="max-w-2xl w-full mx-auto bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 sm:p-5 shadow-2xl space-y-4 my-auto"
      >
        <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
          <div>
            <span className="text-[10px] font-extrabold uppercase tracking-wide text-[var(--accent)]">
              Configuration &amp; Branding
            </span>
            <h2 className="text-base font-black text-[var(--text)]">Business Settings &amp; Visual Themes</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="bg-[var(--surface-subtle)] text-[var(--text)] font-bold text-xs px-3 py-1.5 rounded-lg border border-[var(--border)] cursor-pointer"
          >
            ✕ Back
          </button>
        </div>

        {/* Cloud Sync Account */}
        {cloudSync && <CloudSyncAccountCard {...cloudSync} />}

        {/* Base Surface Theme (Dark Slate | OLED True Black | Daylight Light) */}
        <div className="bg-[var(--surface-subtle)] p-3.5 rounded-xl border border-[var(--border)] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold text-[var(--accent)] uppercase">
              🌓 Base Surface Theme
            </span>
            <span className="text-[9.5px] font-semibold text-[var(--text-muted)]">
              PDFs stay strictly Black &amp; Yellow
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {baseThemeOptions.map((opt) => {
              const active = baseTheme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-base-theme-btn={opt.id}
                  onClick={() => onUpdateTheme(opt.id)}
                  style={{
                    backgroundColor: opt.previewBg,
                    color: opt.previewText,
                  }}
                  className={`py-2.5 px-2 rounded-xl text-center border-2 transition-all cursor-pointer active:scale-95 ${
                    active
                      ? 'border-[var(--accent)] shadow-md ring-2 ring-[var(--accent-soft)]'
                      : 'border-[var(--border)] opacity-75 hover:opacity-100'
                  }`}
                >
                  <span className="text-[11px] font-black block leading-tight">{opt.label}</span>
                  <span className="text-[9px] opacity-75 block mt-0.5">{opt.sub}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Expanded Accent Color Swatches */}
        <div className="bg-[var(--surface-subtle)] p-3.5 rounded-xl border border-[var(--border)] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold text-[var(--accent)] uppercase">
              🎨 Accent Color
            </span>
            <span
              data-active-accent-name="true"
              className="text-[10px] font-black px-2 py-0.5 rounded-full krueger-chip-active border"
            >
              {activeSwatch ? activeSwatch.name : accentColor}
            </span>
          </div>
          <div className="grid grid-cols-5 gap-2">
            {ACCENT_SWATCHES.map((c) => {
              const isSelected = c.hex.toLowerCase() === (accentColor || '').toLowerCase();
              return (
                <button
                  key={c.hex}
                  type="button"
                  data-accent-swatch={c.hex}
                  onClick={() => onPickAccent(c.hex)}
                  className={`group flex flex-col items-center gap-1 p-1.5 rounded-xl border transition-all cursor-pointer active:scale-95 ${
                    isSelected
                      ? 'bg-[var(--bg)] border-[var(--accent)] shadow-sm'
                      : 'bg-[var(--bg)]/60 border-[var(--border)] hover:border-[var(--accent)]'
                  }`}
                  title={c.name}
                >
                  <span
                    style={{ backgroundColor: c.hex }}
                    className={`w-full h-6 rounded-lg flex items-center justify-center text-[11px] font-black shadow-inner ${
                      isSelected ? 'ring-2 ring-white/80' : ''
                    }`}
                  >
                    {isSelected ? (
                      <span style={{ color: c.hex === '#f1c40f' || c.hex === '#38bdf8' ? '#111111' : '#ffffff' }}>
                        ✓
                      </span>
                    ) : null}
                  </span>
                  <span className="text-[9px] font-bold text-[var(--text)] truncate max-w-full">
                    {c.shortLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Accent Intensity / Style (Minimal | Bold Trim | Glow Trim) */}
        <div className="bg-[var(--surface-subtle)] p-3.5 rounded-xl border border-[var(--border)] space-y-2.5">
          <span className="text-[10px] font-bold text-[var(--accent)] uppercase block">
            ✨ Accent Intensity / Style
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {accentStyleOptions.map((opt) => {
              const active = accentStyle === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-accent-style-btn={opt.id}
                  onClick={() => onUpdateAccentStyle(opt.id)}
                  className={`p-2.5 rounded-xl text-left border transition-all cursor-pointer active:scale-95 ${
                    active
                      ? 'krueger-chip-active shadow-sm'
                      : 'bg-[var(--bg)] border-[var(--border)] text-[var(--text)] hover:border-[var(--accent)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-black">{opt.label}</span>
                    {active && <span className="text-[10px] font-black">✓</span>}
                  </div>
                  <p className="text-[9.5px] text-[var(--text-muted)] leading-snug mt-0.5">
                    {opt.desc}
                  </p>
                </button>
              );
            })}
          </div>
          <p className="text-[10px] text-[var(--text-muted)] leading-snug">
            All generated PDFs (Estimates, Final Bills, Blank Letterhead, and Tax Reports) remain
            hardcoded to official Krueger Painting <strong className="text-[var(--text)]">Black &amp; Yellow</strong>.
          </p>
        </div>

        {/* Default Paint Pricing (Interior vs. Exterior $/gal) */}
        <div
          data-default-paint-pricing="true"
          className="bg-[var(--surface-subtle)] p-3.5 rounded-xl border border-[var(--border)] border-l-4 border-l-[#34D399] space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[10.5px] font-black text-[#34D399] uppercase tracking-wider">
              🎨 Default Paint Pricing
            </span>
            <span className="text-[10px] font-semibold text-[var(--text-muted)]">
              Applies to new estimates &amp; AUTO mode toggles
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label
                htmlFor="settings-interior-paint-rate"
                className="text-[9px] uppercase font-extrabold text-[var(--text-muted)] tracking-wider block mb-1"
              >
                Default Interior Paint Rate ($/gal)
              </label>
              <div className="relative">
                <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-black text-[var(--accent)] pointer-events-none">
                  $
                </span>
                <input
                  id="settings-interior-paint-rate"
                  data-settings-interior-paint-rate="true"
                  type="number"
                  min="1"
                  step="1"
                  inputMode="decimal"
                  autoComplete="off"
                  value={interiorPaintRate}
                  onChange={(e) => setInteriorPaintRate(e.target.value)}
                  placeholder={String(INTERIOR_DEFAULT_GAL_RATE)}
                  className="w-full min-h-[40px] bg-[var(--bg)] border border-[var(--border)] focus:border-[#34D399] text-[var(--text)] rounded-lg pl-6 pr-10 py-2 text-sm font-black outline-none tabular-nums"
                />
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-[var(--text-muted)] pointer-events-none">
                  /gal
                </span>
              </div>
            </div>

            <div>
              <label
                htmlFor="settings-exterior-paint-rate"
                className="text-[9px] uppercase font-extrabold text-[var(--text-muted)] tracking-wider block mb-1"
              >
                Default Exterior Paint Rate ($/gal)
              </label>
              <div className="relative">
                <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-black text-[#38BDF8] pointer-events-none">
                  $
                </span>
                <input
                  id="settings-exterior-paint-rate"
                  data-settings-exterior-paint-rate="true"
                  type="number"
                  min="1"
                  step="1"
                  inputMode="decimal"
                  autoComplete="off"
                  value={exteriorPaintRate}
                  onChange={(e) => setExteriorPaintRate(e.target.value)}
                  placeholder={String(EXTERIOR_DEFAULT_GAL_RATE)}
                  className="w-full min-h-[40px] bg-[var(--bg)] border border-[var(--border)] focus:border-[#38BDF8] text-[var(--text)] rounded-lg pl-6 pr-10 py-2 text-sm font-black outline-none tabular-nums"
                />
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-[var(--text-muted)] pointer-events-none">
                  /gal
                </span>
              </div>
            </div>
          </div>
          <p className="text-[10px] text-[var(--text-muted)] leading-snug">
            Custom per-estimate overrides stay protected until you tap Reset to <strong className="text-[var(--text)]">AUTO</strong>.
          </p>
        </div>

        {/* Fundamental Constants */}
        <div className="bg-[var(--surface-subtle)] p-3.5 rounded-xl border border-[var(--border)] space-y-2.5">
          <span className="text-[10px] font-bold text-[var(--accent-tertiary)] uppercase block">
            🔢 Fundamental System Numbers &amp; Rates
          </span>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <label className="text-[8px] uppercase font-bold text-[var(--text-muted)] block mb-0.5">
                Paint Spread Rate (SqFt/Gal)
              </label>
              <input
                type="number"
                value={spreadRate}
                onChange={(e) => setSpreadRate(parseFloat(e.target.value) || 0)}
                className="w-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg p-2 text-xs outline-none"
              />
            </div>
            <div>
              <label className="text-[8px] uppercase font-bold text-[var(--text-muted)] block mb-0.5">
                Repair Labor Rate ($/hr)
              </label>
              <input
                type="number"
                value={repairRate}
                onChange={(e) => setRepairRate(parseFloat(e.target.value) || 0)}
                className="w-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg p-2 text-xs outline-none"
              />
            </div>
            <div>
              <label className="text-[8px] uppercase font-bold text-[var(--text-muted)] block mb-0.5">
                IRS Mileage Deduction Rate ($/mi)
              </label>
              <input
                type="number"
                step="0.005"
                value={irsRate}
                onChange={(e) => setIrsRate(parseFloat(e.target.value) || 0)}
                className="w-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg p-2 text-xs outline-none"
              />
            </div>
          </div>
        </div>

        {/* Branding & Logo */}
        <div className="bg-[var(--surface-subtle)] p-3.5 rounded-xl border border-[var(--border)] space-y-2.5">
          <span className="text-[10px] font-bold text-[var(--accent)] uppercase block">
            🏢 Business Branding & PDF Policy Terms
          </span>

          {/* Current Logo Preview */}
          <div className="bg-[var(--bg)] border border-[var(--border)] rounded-xl p-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {customLogo ? (
                <div className="w-16 h-16 bg-[#111111] rounded-full border-2 border-[#f1c40f] flex items-center justify-center overflow-hidden shadow-sm">
                  <img
                    src={customLogo}
                    alt="Custom Company Logo"
                    style={{ borderRadius: '50%', background: 'transparent' }}
                    className="w-full h-full object-cover rounded-full"
                  />
                </div>
              ) : (
                <div className="w-16 h-16 bg-[#111111] rounded-full border-2 border-[#f1c40f] flex items-center justify-center text-xl shadow-sm">
                  🎨
                </div>
              )}
              <div>
                <span className="text-xs font-black text-[var(--text)] block">
                  {customLogo ? 'Custom Company Logo Active' : 'Official Krueger Seal Active'}
                </span>
                <span className="text-[10px] text-[var(--text-muted)] block">
                  {customLogo
                    ? 'Circular transparent PNG applied on #111111 black PDF headers'
                    : 'Default circular Krueger Painting gold & brown seal'}
                </span>
              </div>
            </div>

            {customLogo && onRemoveLogo && (
              <button
                type="button"
                onClick={onRemoveLogo}
                className="text-xs text-red-400 hover:text-red-300 font-bold px-2 py-1 rounded border border-red-500/30 hover:bg-red-500/10 cursor-pointer"
              >
                Reset to Default
              </button>
            )}
          </div>

          {/* Live Black & Yellow PDF Header Preview */}
          <div className="bg-[#111111] rounded-xl p-3 border-y-4 border-[#f1c40f] text-white shadow-inner">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                {customLogo ? (
                  <img
                    src={customLogo}
                    alt="Letterhead Logo"
                    style={{ borderRadius: '50%', background: 'transparent' }}
                    className="w-12 h-12 rounded-full object-cover shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-full border-2 border-[#f1c40f] bg-[#231709] flex items-center justify-center text-[#f1c40f] text-xs font-black shrink-0">
                    KP
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-xs font-black text-[#f1c40f] tracking-wide truncate">
                    KRUEGER PAINTING
                  </div>
                  {motto && (
                    <div className="text-[9.5px] italic text-gray-300 truncate">
                      &ldquo;{motto}&rdquo;
                    </div>
                  )}
                  <div className="text-[8.5px] text-gray-400 truncate">
                    {(hdr || 'N630 Moraine Dr., Campbellsport, WI 53010').split('|')[0].trim()}
                  </div>
                </div>
              </div>
              <div className="text-right shrink-0 leading-tight">
                <div className="text-[9.5px] font-black text-[#f1c40f]">(262) 443-1199</div>
                <div className="text-[8.5px] text-white">krueptg@gmail.com</div>
                <div className="text-[8.5px] font-bold text-[#f1c40f]">kruegerpaintingwi.com</div>
              </div>
            </div>
          </div>

          <div>
            <label className="text-[8px] uppercase font-bold text-[var(--text-muted)] block mb-0.5">
              Company Tagline / Motto
            </label>
            <input
              type="text"
              value={motto}
              onChange={(e) => setMotto(e.target.value)}
              placeholder="Precision & Quality"
              className="w-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg p-2 text-xs outline-none"
            />
          </div>

          <label className="w-full py-2.5 bg-[#f1c40f] hover:bg-[#e0b40e] text-[#231709] font-black text-xs rounded-xl text-center cursor-pointer shadow-md block transition-transform active:scale-95">
            {customLogo ? '📁 Change / Upload New Logo Image' : '📁 Upload Custom Company Logo (PNG/JPEG)'}
            <input
              type="file"
              accept="image/*"
              onChange={(e) => {
                if (e.target.files && e.target.files[0]) {
                  onUploadLogo(e.target.files[0]);
                  e.target.value = '';
                }
              }}
              className="hidden"
            />
          </label>

          <div>
            <label className="text-[8px] uppercase font-bold text-[var(--text-muted)] block mb-0.5">
              Header Subtext &amp; Address
            </label>
            <input
              type="text"
              value={hdr}
              onChange={(e) => setHdr(e.target.value)}
              className="w-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg p-2 text-xs outline-none"
            />
          </div>

          <div>
            <label className="text-[8px] uppercase font-bold text-[var(--text-muted)] block mb-0.5">
              1. Quality &amp; Material Standards
            </label>
            <textarea
              rows={2}
              value={t1}
              onChange={(e) => setT1(e.target.value)}
              className="w-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg p-2 text-xs outline-none"
            />
          </div>

          <div>
            <label className="text-[8px] uppercase font-bold text-[var(--text-muted)] block mb-0.5">
              2. Payment Policy
            </label>
            <textarea
              rows={2}
              value={t2}
              onChange={(e) => setT2(e.target.value)}
              className="w-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg p-2 text-xs outline-none"
            />
          </div>

          <div>
            <label className="text-[8px] uppercase font-bold text-[var(--text-muted)] block mb-0.5">
              3. Color Selection Policy
            </label>
            <textarea
              rows={2}
              value={t3}
              onChange={(e) => setT3(e.target.value)}
              className="w-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg p-2 text-xs outline-none"
            />
          </div>

          <div>
            <label className="text-[8px] uppercase font-bold text-[var(--text-muted)] block mb-0.5">
              4. Exclusions &amp; Warranty
            </label>
            <textarea
              rows={2}
              value={t4}
              onChange={(e) => setT4(e.target.value)}
              className="w-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg p-2 text-xs outline-none"
            />
          </div>
        </div>

        {/* Simplified JSON Data Backup */}
        {onOpenDataBackup && (
          <div className="bg-[var(--surface-subtle)] p-3.5 rounded-xl border border-[var(--border)] space-y-2">
            <span className="text-[10px] font-bold text-[var(--accent)] uppercase block">
              💾 Backup &amp; Restore Data (.JSON)
            </span>
            <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
              Download or restore your complete customer and project database as a .JSON file.
            </p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenDataBackup();
              }}
              className="w-full py-2.5 px-3.5 bg-[#f1c40f] hover:opacity-95 text-[#111111] font-black text-xs rounded-xl shadow-xs flex items-center justify-center gap-2 cursor-pointer transition-transform active:scale-98"
            >
              <span>💾</span>
              <span>Open Backup &amp; Restore (.JSON)</span>
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={handleSaveAll}
          className="w-full py-3 bg-[var(--accent-tertiary)] hover:opacity-95 text-white font-extrabold text-xs rounded-xl shadow cursor-pointer transition-transform active:scale-95"
        >
          Save All Settings
        </button>
      </div>
    </div>
  );
};
