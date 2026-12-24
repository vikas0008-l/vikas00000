import { useState, useEffect } from 'react';
import { X } from 'lucide-react';
import type { PortRoute, ResponseMode } from '../shared/types';

interface PortModalProps {
  open: boolean;
  editing: PortRoute | null;
  onClose: () => void;
  onSave: (input: {
    port: number;
    slug: string;
    label: string;
    responseMode: ResponseMode;
    customPayload: string;
    corsEnabled: boolean;
  }) => Promise<void>;
}

const DEFAULT_JSON = JSON.stringify(
  {
    service: 'my-port-service',
    status: 'live',
    message: 'PortSetu परमानेंट पब्लिक URL सफलतापूर्वक सक्रिय है।',
  },
  null,
  2,
);

export function PortModal({ open, editing, onClose, onSave }: PortModalProps) {
  const [port, setPort] = useState('3001');
  const [slug, setSlug] = useState('');
  const [label, setLabel] = useState('');
  const [responseMode, setResponseMode] = useState<ResponseMode>('json');
  const [customPayload, setCustomPayload] = useState(DEFAULT_JSON);
  const [corsEnabled, setCorsEnabled] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    if (editing) {
      setPort(String(editing.port));
      setSlug(editing.slug);
      setLabel(editing.label);
      setResponseMode(editing.responseMode);
      setCustomPayload(editing.customPayload);
      setCorsEnabled(editing.corsEnabled);
    } else {
      setPort('4000');
      setSlug('');
      setLabel('');
      setResponseMode('json');
      setCustomPayload(DEFAULT_JSON);
      setCorsEnabled(true);
    }
  }, [open, editing]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const numPort = Number(port);
    if (!Number.isInteger(numPort) || numPort < 1 || numPort > 65535) {
      setError('कृपया 1 से 65535 के बीच सही पोर्ट नंबर डालें।');
      return;
    }
    try {
      JSON.parse(customPayload || '{}');
    } catch {
      setError('कस्टम JSON पेलोड का सिंटैक्स सही नहीं है।');
      return;
    }

    setSaving(true);
    try {
      await onSave({
        port: numPort,
        slug: slug.trim() || `app-${numPort}`,
        label: label.trim() || `पोर्ट ${numPort} पब्लिक सेवा`,
        responseMode,
        customPayload,
        corsEnabled,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'सेव करने में समस्या आई।');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="port-modal-title"
    >
      <div className="w-full max-w-xl rounded-lg border border-[#E2E8F0] bg-white shadow-lg">
        <div className="flex items-center justify-between border-b border-[#E2E8F0] px-6 py-4">
          <h2 id="port-modal-title" className="text-base font-semibold text-[#0F172A]">
            {editing ? `पोर्ट ${editing.port} सेटिंग्स बदलें` : 'नया पोर्ट पब्लिक URL जोड़ें'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1.5 text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A]"
            aria-label="बंद करें"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-6 py-5">
          {error && (
            <div className="rounded border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-sm text-[#B91C1C]">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="modal-port" className="mb-1.5 block text-xs font-medium text-[#334155]">
                पोर्ट नंबर (1–65535)
              </label>
              <input
                id="modal-port"
                type="number"
                min={1}
                max={65535}
                value={port}
                disabled={Boolean(editing)}
                onChange={(e) => setPort(e.target.value)}
                required
                className="w-full rounded-md border border-[#CBD5E1] bg-white px-3 py-2 font-mono text-sm tabular-nums text-[#0F172A] disabled:bg-[#F1F5F9] disabled:text-[#64748B]"
                placeholder="उदा. 8080"
              />
            </div>

            <div>
              <label htmlFor="modal-slug" className="mb-1.5 block text-xs font-medium text-[#334155]">
                कस्टम URL स्लग
              </label>
              <input
                id="modal-slug"
                type="text"
                value={slug}
                disabled={Boolean(editing)}
                onChange={(e) => setSlug(e.target.value)}
                className="w-full rounded-md border border-[#CBD5E1] bg-white px-3 py-2 font-mono text-sm text-[#0F172A] disabled:bg-[#F1F5F9] disabled:text-[#64748B]"
                placeholder="उदा. orders-api"
              />
            </div>
          </div>

          <div>
            <label htmlFor="modal-label" className="mb-1.5 block text-xs font-medium text-[#334155]">
              सेवा का नाम
            </label>
            <input
              id="modal-label"
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className="w-full rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A]"
              placeholder="उदा. यूज़र और ऑर्डर बैकएंड"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="modal-mode" className="mb-1.5 block text-xs font-medium text-[#334155]">
                रिस्पॉन्स मोड
              </label>
              <select
                id="modal-mode"
                value={responseMode}
                onChange={(e) => setResponseMode(e.target.value as ResponseMode)}
                className="w-full rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A]"
              >
                <option value="json">कस्टम JSON रिस्पॉन्स</option>
                <option value="echo">इको (आने वाले रिक्वेस्ट दिखाएं)</option>
                <option value="health">हेल्थ चेक रिस्पॉन्स</option>
              </select>
            </div>

            <div className="flex items-end pb-2">
              <label className="flex cursor-pointer items-center gap-2.5 text-sm text-[#334155]">
                <input
                  type="checkbox"
                  checked={corsEnabled}
                  onChange={(e) => setCorsEnabled(e.target.checked)}
                  className="h-4 w-4 rounded border-[#CBD5E1] text-[#1D4ED8]"
                />
                <span>पब्लिक CORS अनुमति दें</span>
              </label>
            </div>
          </div>

          <div>
            <label htmlFor="modal-payload" className="mb-1.5 block text-xs font-medium text-[#334155]">
              डिफ़ॉल्ट JSON डेटा
            </label>
            <textarea
              id="modal-payload"
              rows={5}
              value={customPayload}
              onChange={(e) => setCustomPayload(e.target.value)}
              className="w-full rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2 font-mono text-xs leading-relaxed text-[#0F172A]"
            />
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-[#E2E8F0] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="whitespace-nowrap shrink-0 rounded-md border border-[#CBD5E1] bg-white px-4 py-2 text-sm font-medium text-[#334155] transition-colors hover:bg-[#F8FAFC]"
            >
              रद्द करें
            </button>
            <button
              type="submit"
              disabled={saving}
              className="whitespace-nowrap shrink-0 rounded-md bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#1E40AF] disabled:opacity-60"
            >
              {saving ? 'सेव हो रहा है...' : editing ? 'बदलाव सेव करें' : 'पब्लिक URL बनाएं'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
