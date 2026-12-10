import { formatMoney } from '../utils/money';
import { discounted } from '../utils/offers';

// Red label on a product picture: "خصم 20%" or "🎁 اشتري 2 واحصل 1"
export function OfferBadge({ label }) {
  if (!label) return null;
  return (
    <span style={{
      position: 'absolute', bottom: '8px', right: '8px', background: '#E11D48', color: 'white',
      fontSize: '9.5px', fontWeight: 900, padding: '3px 8px', borderRadius: '999px',
      fontFamily: "'Cairo', sans-serif", zIndex: 2
    }}>{label}</span>
  );
}

// Price before and after a product offer
export function OfferedPrice({ base, percent, fontSize = '14px' }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', fontFamily: "'Cairo', sans-serif" }}>
      <span style={{ fontSize: '11px', color: '#9C7A5A', textDecoration: 'line-through' }}>
        {formatMoney(base)} ج.س
      </span>
      <span style={{ fontWeight: 800, fontSize, color: '#E11D48' }}>
        {formatMoney(discounted(base, percent))}{' '}
        <span style={{ fontSize: '11px', fontWeight: 600 }}>ج.س</span>
      </span>
    </div>
  );
}
