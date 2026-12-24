import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrCodeBoxProps {
  value: string;
  size?: number;
  label?: string;
}

export function QrCodeBox({ value, size = 148, label }: QrCodeBoxProps) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    if (!value) {
      setDataUrl('');
      return;
    }
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0F172A',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!cancelled) setDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [value, size]);

  if (!dataUrl) {
    return (
      <div
        className="flex items-center justify-center rounded-md border border-[#E2E8F0] bg-[#F8FAFC] text-xs text-[#94A3B8]"
        style={{ width: size, height: size }}
      >
        QR
      </div>
    );
  }

  return (
    <div className="inline-flex flex-col items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-white p-2">
      <img
        src={dataUrl}
        alt={label ? `${label} QR कोड` : 'पब्लिक URL QR कोड'}
        width={size}
        height={size}
        className="block rounded-sm"
      />
      {label && <span className="text-[11px] font-medium text-[#64748B]">{label}</span>}
    </div>
  );
}
