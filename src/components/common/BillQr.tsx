import React, { useMemo } from 'react';
import { billPageUrl, textQrSvg } from '../../utils/billQr';
import { useStore } from '../../services/store';

// The bill's QR code, as on the printed bill: scanning it opens this bill as
// a web page that looks exactly like the printed slip. Sits alongside the
// bill-number barcode, which stays for counter scanners.
export const BillQr: React.FC<{ billId: string; size?: number }> = ({ billId, size = 170 }) => {
  const { settings } = useStore();
  const url = billPageUrl(billId, 'slip');
  const svg = useMemo(() => textQrSvg(url, size), [url, size]);
  if (!svg || !settings.bill.showQr) return null;
  return (
    <div className="flex flex-col items-center select-none">
      <div dangerouslySetInnerHTML={{ __html: svg }} />
      {settings.bill.qrLabel && (
        <span className="font-mono text-[9px] text-[#4A4844] mt-1 uppercase">{settings.bill.qrLabel}</span>
      )}
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="font-mono text-[9px] font-bold underline text-[#111111] mt-1 no-print"
      >
        OPEN BILL PAGE
      </a>
    </div>
  );
};
