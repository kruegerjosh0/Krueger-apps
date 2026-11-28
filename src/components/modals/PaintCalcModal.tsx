import React, { useMemo, useState } from 'react';
import { Customer, SystemConstants } from '../../types';

export interface CalcToEstimatePayload {
  customerId: number | 'NEW';
  newCustomerName?: string;
  roomName: string;
  length: number;
  height: number;
  netSqft: number;
  gallons: string;
}

interface PaintCalcModalProps {
  constants: SystemConstants;
  customers: Customer[];
  onSendToEstimate: (payload: CalcToEstimatePayload) => void;
  onClose: () => void;
}

export const PaintCalcModal: React.FC<PaintCalcModalProps> = ({
  constants,
  customers,
  onSendToEstimate,
  onClose,
}) => {
  const [length, setLength] = useState(15);
  const [height, setHeight] = useState(9);
  const [doors, setDoors] = useState(0);
  const [windows, setWindows] = useState(0);
  const [gableBase, setGableBase] = useState(0);
  const [gableHeight, setGableHeight] = useState(0);
  const [spreadRate, setSpreadRate] = useState(constants.spreadRate || 350);

  const [roomLabel, setRoomLabel] = useState('');
  const [targetCustomerVal, setTargetCustomerVal] = useState<string>('');
  const [newCustomerName, setNewCustomerName] = useState('');

  const sortedCustomers = useMemo(
    () => [...customers].sort((a, b) => (a.name || '').localeCompare(b.name || '')),
    [customers]
  );

  const baseSqft = length * height;
  const deductions = doors * 20 + windows * 15;
  const gableSqft = 0.5 * gableBase * gableHeight;
  const netSqft = Math.max(0, baseSqft - deductions + gableSqft);
  const galsNeeded = ((netSqft * 2) / spreadRate).toFixed(1);

  const handleSendToEstimate = () => {
    if (netSqft <= 0) {
      alert('Enter dimensions greater than 0 before sending to an estimate.');
      return;
    }
    if (!targetCustomerVal) {
      alert('Pick an existing customer or choose "Start New Customer" first.');
      return;
    }
    if (targetCustomerVal === 'NEW' && !newCustomerName.trim()) {
      alert('Enter a name for the new customer.');
      return;
    }

    const cleanRoomName =
      roomLabel.trim() || `Calculated Area (${Math.round(netSqft)} sqft)`;

    onSendToEstimate({
      customerId: targetCustomerVal === 'NEW' ? 'NEW' : Number(targetCustomerVal),
      newCustomerName: targetCustomerVal === 'NEW' ? newCustomerName.trim() : undefined,
      roomName: cleanRoomName,
      length,
      height,
      netSqft: Math.round(netSqft),
      gallons: galsNeeded,
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in overflow-y-auto">
      <div
        data-paint-calc-modal="true"
        className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl w-full max-w-md p-5 shadow-2xl space-y-4 my-auto max-h-[92vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
          <div>
            <span className="text-[10px] font-extrabold uppercase tracking-wide text-[var(--accent)]">
              Pro Paint Calculator
            </span>
            <h2 className="text-base font-black text-[var(--text)]">Surface & Gallon Estimator</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="bg-[var(--surface-subtle)] text-[var(--text)] font-bold text-xs px-3 py-1.5 rounded-lg border border-[var(--border)] cursor-pointer"
          >
            ✕ Back
          </button>
        </div>

        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[9px] uppercase font-bold text-[var(--text-muted)] block mb-1">
                Length / Width (ft)
              </label>
              <input
                type="number"
                data-calc-length="true"
                value={length || ''}
                onChange={(e) => setLength(parseFloat(e.target.value) || 0)}
                className="w-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg p-2 text-xs outline-none"
              />
            </div>
            <div>
              <label className="text-[9px] uppercase font-bold text-[var(--text-muted)] block mb-1">
                Height (ft)
              </label>
              <input
                type="number"
                data-calc-height="true"
                value={height || ''}
                onChange={(e) => setHeight(parseFloat(e.target.value) || 0)}
                className="w-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg p-2 text-xs outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[9px] uppercase font-bold text-[var(--text-muted)] block mb-1">
                Doors (-20 sqft ea)
              </label>
              <input
                type="number"
                value={doors || ''}
                onChange={(e) => setDoors(parseFloat(e.target.value) || 0)}
                className="w-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg p-2 text-xs outline-none"
              />
            </div>
            <div>
              <label className="text-[9px] uppercase font-bold text-[var(--text-muted)] block mb-1">
                Windows (-15 sqft ea)
              </label>
              <input
                type="number"
                value={windows || ''}
                onChange={(e) => setWindows(parseFloat(e.target.value) || 0)}
                className="w-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg p-2 text-xs outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[9px] uppercase font-bold text-[var(--text-muted)] block mb-1">
                Gable Base (ft)
              </label>
              <input
                type="number"
                value={gableBase || ''}
                onChange={(e) => setGableBase(parseFloat(e.target.value) || 0)}
                className="w-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg p-2 text-xs outline-none"
              />
            </div>
            <div>
              <label className="text-[9px] uppercase font-bold text-[var(--text-muted)] block mb-1">
                Gable Peak (ft)
              </label>
              <input
                type="number"
                value={gableHeight || ''}
                onChange={(e) => setGableHeight(parseFloat(e.target.value) || 0)}
                className="w-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg p-2 text-xs outline-none"
              />
            </div>
          </div>

          <div>
            <label className="text-[9px] uppercase font-bold text-[var(--text-muted)] block mb-1">
              Spread Rate (2 Full Coats)
            </label>
            <select
              value={spreadRate}
              onChange={(e) => setSpreadRate(parseFloat(e.target.value) || 350)}
              className="w-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg p-2 text-xs outline-none"
            >
              <option value="350">Standard Repaint (350 sqft/gal per coat)</option>
              <option value="200">Rough / Porous Stucco or Brick (200 sqft/gal)</option>
              <option value="400">Ultra-Smooth Finish / Spray (400 sqft/gal)</option>
            </select>
          </div>
        </div>

        {/* Calculation Result */}
        <div className="bg-[var(--bg)] border border-[var(--accent)] rounded-xl p-4 text-center shadow-lg space-y-1">
          <span className="text-[10px] uppercase font-bold text-[var(--text-muted)] tracking-wider">
            Net Surface Area
          </span>
          <div className="text-2xl font-black text-[var(--accent)]">{netSqft.toFixed(0)} SQ FT</div>
          <span className="text-[10px] uppercase font-bold text-[var(--text-muted)] tracking-wider block mt-2">
            Paint Required (2 Full Coats)
          </span>
          <div className="text-xl font-black text-[var(--accent-tertiary)]">{galsNeeded} GALLONS</div>
        </div>

        {/* Send to Customer Estimate Panel */}
        <div className="bg-[var(--surface-subtle)] border border-emerald-500/35 rounded-xl p-3 space-y-2">
          <span className="text-[10px] font-black uppercase tracking-wider text-emerald-300 block">
            📋 Push Directly Into Estimate Room Line Item
          </span>

          <input
            type="text"
            data-calc-room-name="true"
            value={roomLabel}
            onChange={(e) => setRoomLabel(e.target.value)}
            placeholder="Room / Surface Name (e.g. Exterior Front Wall)"
            className="w-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg px-2.5 py-2 text-xs outline-none"
          />

          <select
            data-calc-customer-select="true"
            value={targetCustomerVal}
            onChange={(e) => setTargetCustomerVal(e.target.value)}
            className="w-full bg-[var(--bg)] border border-[var(--border)] focus:border-emerald-400 text-[var(--text)] rounded-lg px-2.5 py-2 text-xs font-bold outline-none cursor-pointer"
          >
            <option value="">Choose Customer Folder…</option>
            <option value="NEW">➕ Start New Customer Folder</option>
            {sortedCustomers.map((c) => (
              <option key={c.id} value={String(c.id)}>
                📁 {c.name}
              </option>
            ))}
          </select>

          {targetCustomerVal === 'NEW' && (
            <input
              type="text"
              data-calc-new-customer-name="true"
              value={newCustomerName}
              onChange={(e) => setNewCustomerName(e.target.value)}
              placeholder="New Customer Name (e.g. John Smith)"
              className="w-full bg-[var(--bg)] border border-emerald-400/50 text-[var(--text)] rounded-lg px-2.5 py-2 text-xs outline-none"
            />
          )}

          <button
            type="button"
            data-calc-send-btn="true"
            onClick={handleSendToEstimate}
            className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs rounded-xl shadow cursor-pointer transition-transform active:scale-95 flex items-center justify-center gap-1.5"
          >
            <span>📋</span>
            <span>Send to Customer Estimate</span>
          </button>
        </div>
      </div>
    </div>
  );
};
