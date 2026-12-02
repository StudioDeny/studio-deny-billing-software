import React, { useEffect, useState } from 'react';
import { Pencil, Plus, Save, Trash2, QrCode } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { store, useStore } from '../../services/store';
import { textQrSvg } from '../../utils/billQr';
import { UPI_ID_RE, UpiAccount, deleteUpiAccount, refreshUpiAccounts, saveUpiAccount, upiPayLink, useUpiAccounts } from '../../api/upi';

// Settings -> UPI: the shop's UPI IDs, as many as needed. On the billing
// counter the cashier picks one and the app draws a QR with the bill amount
// filled in. The small QR here has no amount: scan it once to check the UPI
// app shows the right account name. Saved straight away (no SAVE SETTINGS).
export const UpiSettings: React.FC = () => {
  const { settings } = useStore();
  const accounts = useUpiAccounts();
  const [editing, setEditing] = useState<UpiAccount | 'new' | null>(null);
  const [armedDelete, setArmedDelete] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  useEffect(() => {
    void refreshUpiAccounts();
  }, []);

  const remove = async (a: UpiAccount) => {
    if (armedDelete !== a.id) {
      setArmedDelete(a.id);
      return;
    }
    setDeleting(a.id);
    try {
      await deleteUpiAccount(a);
      store.addToast('UPI ID Removed', a.upiId, 'success');
    } catch (err) {
      store.addToast('UPI ID Not Removed', err instanceof Error ? err.message : undefined, 'error');
    } finally {
      setDeleting(null);
      setArmedDelete(null);
    }
  };

  return (
    <div className="bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] p-6 space-y-5 shadow-subtle font-mono text-xs">
      <div className="border-b border-[rgba(0,0,0,0.1)] pb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <QrCode size={16} className="text-[#111111]" />
          <h3 className="font-bold text-xs uppercase tracking-wider text-[#111111]">SHOP UPI IDS</h3>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => setEditing('new')}>
          <Plus size={13} className="mr-1" /> ADD UPI ID
        </Button>
      </div>

      <p className="text-[11px] text-[#4A4844] max-w-2xl">
        Add every UPI ID the shop takes payments on. At the counter, pick one and the customer scans a QR with the
        bill amount already filled in. Each bill remembers which UPI ID it was paid to (shown in the app, never printed).
      </p>

      {accounts === null ? (
        <div className="p-4 border border-[rgba(0,0,0,0.18)] text-[#4A4844]">Loading UPI IDs...</div>
      ) : accounts.length === 0 ? (
        <button
          type="button"
          onClick={() => setEditing('new')}
          className="w-full p-8 border border-dashed border-[rgba(0,0,0,0.18)] hover:border-[#111111] flex flex-col items-center gap-1.5 text-center"
        >
          <Plus size={22} className="text-[#111111]" />
          <span className="font-bold text-[#111111]">ADD YOUR FIRST UPI ID</span>
          <span className="text-[11px] text-[#4A4844]">Like studiodeny@okaxis, with a name such as "SBI current".</span>
        </button>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {accounts.map((a) => (
            <div key={a.id} className="flex border border-[rgba(0,0,0,0.18)] bg-[#E2E2E4]">
              <div
                className="w-24 sm:w-28 shrink-0 bg-white p-2 border-r border-[rgba(0,0,0,0.18)] [&>svg]:w-full [&>svg]:h-auto"
                dangerouslySetInnerHTML={{ __html: textQrSvg(upiPayLink(a.upiId, settings.bill.companyName || settings.storeName), 160) }}
              />
              <div className="flex-1 min-w-0 flex flex-col">
                <div className="p-3 flex-1 min-w-0 space-y-0.5">
                  <div className="font-bold text-sm text-[#111111] truncate">{a.name || a.upiId}</div>
                  {a.name && <div className="text-[#111111] truncate">{a.upiId}</div>}
                  {a.description && <div className="text-[11px] text-[#4A4844]">{a.description}</div>}
                </div>
                <div className="grid grid-cols-2 border-t border-[rgba(0,0,0,0.18)]">
                  <button
                    type="button"
                    onClick={() => setEditing(a)}
                    className="py-2 flex items-center justify-center gap-1.5 font-bold text-[#111111] hover:bg-[#D5D5D8]"
                  >
                    <Pencil size={12} /> EDIT
                  </button>
                  <button
                    type="button"
                    onClick={() => void remove(a)}
                    onBlur={() => armedDelete === a.id && setArmedDelete(null)}
                    disabled={deleting === a.id}
                    className={`py-2 flex items-center justify-center gap-1.5 font-bold border-l border-[rgba(0,0,0,0.18)] disabled:opacity-40 ${
                      armedDelete === a.id ? 'bg-red-700 text-[#E2E2E4]' : 'text-[#111111] hover:bg-[#D5D5D8]'
                    }`}
                  >
                    <Trash2 size={12} /> {armedDelete === a.id ? 'TAP AGAIN TO REMOVE' : 'REMOVE'}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {editing && <UpiForm account={editing === 'new' ? null : editing} nextOrder={accounts?.length ?? 0} onClose={() => setEditing(null)} />}
    </div>
  );
};

const UpiForm: React.FC<{ account: UpiAccount | null; nextOrder: number; onClose: () => void }> = ({ account, nextOrder, onClose }) => {
  const [upiId, setUpiId] = useState(account?.upiId || '');
  const [name, setName] = useState(account?.name || '');
  const [description, setDescription] = useState(account?.description || '');
  const [saving, setSaving] = useState(false);

  const idOk = UPI_ID_RE.test(upiId.trim());

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!idOk) {
      store.addToast('Check the UPI ID', 'A UPI ID looks like name@bank.', 'error');
      return;
    }
    setSaving(true);
    try {
      await saveUpiAccount({ id: account?.id, upiId, name, description, sortOrder: account ? undefined : nextOrder });
      store.addToast('UPI ID Saved', upiId.trim(), 'success');
      onClose();
    } catch (err) {
      store.addToast('UPI ID Not Saved', err instanceof Error ? err.message : undefined, 'error');
      setSaving(false);
    }
  };

  return (
    <Modal isOpen onClose={saving ? () => undefined : onClose} title={account ? 'EDIT UPI ID' : 'ADD UPI ID'} maxWidth="lg">
      <form onSubmit={submit} className="space-y-4 font-mono text-xs">
        <Input
          label="UPI ID *"
          value={upiId}
          onChange={(e) => setUpiId(e.target.value.replace(/\s/g, ''))}
          maxLength={120}
          placeholder="studiodeny@okaxis"
          error={upiId && !idOk ? 'A UPI ID looks like name@bank.' : undefined}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoFocus
        />
        <Input
          label="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
          placeholder="SBI current"
          helperText="What the cashier sees when picking. Optional."
        />
        <Input
          label="Description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={200}
          placeholder="Shop account, for bills over ₹5,000"
        />
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={saving}>
            CANCEL
          </Button>
          <Button type="submit" variant="primary" size="sm" disabled={saving || !idOk}>
            <Save size={13} className="mr-1.5" /> {saving ? 'SAVING...' : 'SAVE'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
