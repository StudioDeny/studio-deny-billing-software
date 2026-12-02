import React, { useMemo, useState } from 'react';
import { Check, RefreshCw, Printer, Save, X } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { formatINR } from '../../utils/formatters';
import { textQrSvg } from '../../utils/billQr';
import { UpiAccount, lastUpiId, rememberUpi, upiPayLink } from '../../api/upi';

// Billing counter -> UPI. The cashier picks which of the shop's UPI IDs the
// bill is paid to; the app draws a QR with the amount already filled in. The
// customer scans it, and the cashier taps PAID once the money is in (the bill
// is saved) or NOT PAID (back to the bill to choose another way to pay).
export const UpiPayModal: React.FC<{
  amount: number;
  payeeName: string;
  accounts: UpiAccount[] | null;
  print: boolean;
  busy: boolean;
  canManage: boolean;
  onPaid: (upiId: string | null) => void;
  onNotPaid: () => void;
  onManage: () => void;
}> = ({ amount, payeeName, accounts, print, busy, canManage, onPaid, onNotPaid, onManage }) => {
  const [pickedId, setPickedId] = useState<string>('');

  const list = accounts || [];
  const picked = list.find((a) => a.id === pickedId) || list.find((a) => a.id === lastUpiId()) || list[0] || null;

  const qr = useMemo(() => (picked ? textQrSvg(upiPayLink(picked.upiId, payeeName, amount), 300) : ''), [picked, payeeName, amount]);

  const paid = () => {
    if (picked) rememberUpi(picked.id);
    onPaid(picked ? picked.upiId : null);
  };

  return (
    <Modal
      isOpen
      onClose={busy ? () => undefined : onNotPaid}
      title="UPI PAYMENT"
      subtitle="Pick the UPI ID, let the customer scan, then tap PAID."
      maxWidth="3xl"
      footer={
        <div className="grid grid-cols-2 gap-2 w-full font-mono">
          <button
            type="button"
            onClick={onNotPaid}
            disabled={busy}
            className="py-3 bg-[#D5D5D8] text-[#111111] border border-[rgba(0,0,0,0.18)] hover:border-[#111111] text-xs font-bold uppercase tracking-widest flex items-center justify-center gap-2 disabled:opacity-30"
          >
            <X size={14} />
            NOT PAID
          </button>
          <button
            type="button"
            onClick={paid}
            disabled={busy}
            className="py-3 bg-[#111111] text-[#E2E2E4] border border-[#111111] hover:bg-neutral-800 text-xs font-bold uppercase tracking-widest flex items-center justify-center gap-2 disabled:opacity-30"
          >
            {busy ? <RefreshCw size={14} className="animate-spin" /> : print ? <Printer size={14} /> : <Save size={14} />}
            {busy ? 'SAVING...' : print ? 'PAID · SAVE & PRINT' : 'PAID · SAVE BILL'}
          </button>
        </div>
      }
    >
      <div className="grid gap-4 md:grid-cols-2 font-mono text-xs">
        {/* Which UPI ID */}
        <div className="space-y-2 min-w-0">
          <div className="text-[10px] uppercase tracking-widest text-[#4A4844] font-bold">PAY TO</div>
          {accounts === null ? (
            <div className="p-3 border border-[rgba(0,0,0,0.18)] text-[#4A4844]">Loading UPI IDs...</div>
          ) : list.length === 0 ? (
            <div className="p-3 border border-dashed border-[rgba(0,0,0,0.18)] space-y-2">
              <p className="text-[#111111]">No UPI IDs added yet.</p>
              {canManage && (
                <button type="button" onClick={onManage} className="font-bold underline text-[#111111]">
                  ADD THEM IN SETTINGS → UPI
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-1.5 max-h-[48vh] overflow-y-auto">
              {list.map((a) => {
                const on = picked?.id === a.id;
                return (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => setPickedId(a.id)}
                    aria-pressed={on}
                    className={`w-full p-2.5 flex items-center gap-2.5 text-left border transition-colors ${
                      on ? 'bg-[#E2E2E4] border-[#111111]' : 'bg-[#D5D5D8] border-[rgba(0,0,0,0.18)] hover:border-[#111111]'
                    }`}
                  >
                    <span
                      className={`w-4 h-4 shrink-0 flex items-center justify-center border ${
                        on ? 'bg-[#111111] border-[#111111] text-[#E2E2E4]' : 'border-[rgba(0,0,0,0.18)]'
                      }`}
                    >
                      {on && <Check size={11} strokeWidth={3} />}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block font-bold text-[#111111] truncate">{a.name || a.upiId}</span>
                      {a.name && <span className="block text-[10px] text-[#4A4844] truncate">{a.upiId}</span>}
                      {a.description && <span className="block text-[10px] text-[#4A4844] truncate">{a.description}</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* What the customer scans */}
        <div className="bg-[#E2E2E4] border border-[rgba(0,0,0,0.18)] p-4 flex flex-col items-center text-center gap-2">
          <div className="text-[10px] uppercase tracking-widest text-[#4A4844]">AMOUNT TO PAY</div>
          <div className="font-display font-black text-3xl text-[#111111] tracking-tight">{formatINR(amount)}</div>
          {picked && qr ? (
            <>
              <div className="bg-white p-2 border border-[rgba(0,0,0,0.18)]">
                <div className="w-[220px] max-w-full [&>svg]:w-full [&>svg]:h-auto" dangerouslySetInnerHTML={{ __html: qr }} />
              </div>
              <div className="font-bold text-[#111111] break-all">{picked.upiId}</div>
              <div className="text-[10px] text-[#4A4844] max-w-xs">Scan with any UPI app. The amount is already filled in.</div>
            </>
          ) : (
            <div className="py-8 text-[#4A4844]">Check the payment in your UPI app, then tap PAID.</div>
          )}
        </div>
      </div>
    </Modal>
  );
};
