import { useState } from 'react';
import { supabase } from '../supabaseClient';
import { useBranch } from '../context/BranchContext';
import { useCart } from '../context/CartContext';
import BranchPicker from './BranchPicker';

// "📍 بتطلب من: … · تغيير" on the menu pages, for guests and signed-in
// customers alike (only when there is more than one branch).
export default function BranchBar({ style }) {
  const { branches, branch } = useBranch();
  const { syncToBranch } = useCart();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');

  if (branches.length < 2 || !branch) return null;

  // Keep only the cart items the new branch sells
  const chosen = async (newBranch) => {
    let removed = [];
    try {
      const { data } = await supabase.from('products').select('*').eq('branch_id', newBranch.id);
      removed = syncToBranch(data || []);
    } catch (err) {
      console.error('Error syncing cart to branch:', err);
    }
    setNote(removed.length
      ? `بقيت تطلب من ${newBranch.name}. اتشال من السلة لأنو ما متوفر فيهو: ${removed.join('، ')}`
      : `بقيت تطلب من ${newBranch.name}`);
    setTimeout(() => setNote(''), 7000);
  };

  return (
    <div style={{ maxWidth: '1100px', margin: '0 auto', padding: '10px 16px 0', ...style }} dir="rtl">
      <button
        id="branch-bar"
        type="button"
        onClick={() => setOpen(true)}
        style={{
          display: 'flex', alignItems: 'center', gap: '8px', width: '100%',
          background: '#FFF7EC', border: '1px solid #F0E1CC', borderRadius: '14px',
          padding: '8px 12px', cursor: 'pointer', fontFamily: "'Cairo', sans-serif", textAlign: 'right',
        }}
      >
        <span style={{ fontSize: '15px' }}>📍</span>
        <span style={{ flex: 1, minWidth: 0, fontSize: '13px', color: '#6B5C4F', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          بتطلب من: <strong style={{ color: '#1B130D', fontWeight: 800 }}>{branch.name}</strong>
        </span>
        <span style={{ flexShrink: 0, fontSize: '13px', fontWeight: 800, color: '#C95A06' }}>تغيير</span>
      </button>
      {note && (
        <p role="status" style={{ margin: '6px 0 0', fontSize: '12px', fontWeight: 700, color: '#065F46', background: '#ECFDF5', borderRadius: '10px', padding: '6px 10px' }}>
          {note}
        </p>
      )}
      {open && <BranchPicker mode="change" onClose={() => setOpen(false)} onChosen={chosen} />}
    </div>
  );
}
