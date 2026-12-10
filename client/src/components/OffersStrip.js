import { useMemo, useState } from 'react';
import { useCart } from '../context/CartContext';
import { formatMoney } from '../utils/money';
import {
  comboLines, comboPrices, offerAvailable, offerImage, offerSummary, unitPrice, discounted
} from '../utils/offers';

// "العروض" on the home page: the branch's running offers whose products can
// be ordered. A combo or "buy and get" goes to the cart in one tap; a product
// discount opens the product.
export default function OffersStrip({ offers = [], products = [], onOpenProduct }) {
  const { addToCart } = useCart();
  const [added, setAdded] = useState('');
  const productsById = useMemo(() => Object.fromEntries(products.map((p) => [p.id, p])), [products]);
  const shown = offers.filter((o) => offerAvailable(o, productsById));
  if (shown.length === 0) return null;

  const addLine = (product, size) => {
    if (size) addToCart(product, size, unitPrice(product, size));
    else addToCart(product);
  };

  const take = (offer) => {
    if (offer.kind === 'combo') {
      comboLines(offer, productsById).forEach((l) => addLine(l.product, l.size));
    } else if (offer.kind === 'bogo') {
      const product = productsById[offer.buy_product_id];
      const size = offer.buy_size || (Array.isArray(product?.sizes) && product.sizes[0]?.name) || null;
      for (let i = 0; i < offer.buy_qty; i++) addLine(product, size);
    } else {
      const first = (offer.product_ids || []).map((id) => productsById[id]).find((p) => p && p.available !== false);
      if (first) onOpenProduct?.(first);
      return;
    }
    setAdded(offer.id);
    setTimeout(() => setAdded(''), 2500);
  };

  return (
    <div style={{ marginBottom: '20px' }} dir="rtl">
      <h2 style={{ fontFamily: "'Cairo', sans-serif", fontSize: '17px', fontWeight: 900, color: '#1B130D', marginBottom: '10px', textAlign: 'right' }}>
        🎁 العروض
      </h2>
      <div className="chip-scroll" style={{ display: 'flex', gap: '10px', overflowX: 'auto', paddingBottom: '4px' }}>
        {shown.map((offer) => {
          const image = offerImage(offer, productsById);
          const prices = offer.kind === 'combo' ? comboPrices(offer, productsById) : null;
          const firstProduct = offer.kind === 'product' ? productsById[(offer.product_ids || [])[0]] : null;
          const from = firstProduct ? unitPrice(firstProduct, null) : 0;
          return (
            <div key={offer.id} style={{
              flexShrink: 0, width: '220px', background: '#FFFFFF', borderRadius: '18px',
              border: '1px solid #F0E1CC', overflow: 'hidden', fontFamily: "'Cairo', sans-serif", textAlign: 'right'
            }}>
              <div style={{ position: 'relative', height: '110px', background: '#FFF1E0' }}>
                {image
                  ? <img src={image} alt={offer.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} loading="lazy" />
                  : <div style={{ fontSize: '42px', textAlign: 'center', lineHeight: '110px' }}>🎁</div>}
                <span style={{
                  position: 'absolute', top: '8px', right: '8px', background: '#E11D48', color: 'white',
                  fontSize: '11px', fontWeight: 900, padding: '3px 9px', borderRadius: '999px'
                }}>
                  {offer.kind === 'bogo' ? '🎁 هدية' : `خصم ${Number(offer.percent)}%`}
                </span>
              </div>
              <div style={{ padding: '10px' }}>
                <div style={{ fontSize: '14px', fontWeight: 900, color: '#1B130D' }}>{offer.title}</div>
                <div style={{ fontSize: '11px', color: '#6B5C4F', lineHeight: 1.5, minHeight: '33px', marginTop: '2px' }}>
                  {offer.description || offerSummary(offer, productsById)}
                </div>
                {prices && (
                  <div style={{ marginTop: '4px', fontSize: '12px' }}>
                    <s style={{ color: '#9C7A5A' }}>{formatMoney(prices.before)}</s>{' '}
                    <b style={{ color: '#F3760C', fontSize: '15px' }}>{formatMoney(prices.after)} ج.س</b>
                  </div>
                )}
                {offer.kind === 'product' && from > 0 && (
                  <div style={{ marginTop: '4px', fontSize: '12px', color: '#6B5C4F' }}>
                    من <b style={{ color: '#F3760C', fontSize: '15px' }}>{formatMoney(discounted(from, offer.percent))} ج.س</b>
                  </div>
                )}
                <button type="button" onClick={() => take(offer)} style={{
                  marginTop: '8px', width: '100%', background: added === offer.id ? '#3B7A3E' : '#F3760C', color: 'white',
                  border: 'none', borderRadius: '12px', padding: '8px', fontWeight: 800, fontSize: '13px', cursor: 'pointer'
                }}>
                  {added === offer.id ? '✅ اتضاف للسلة' : offer.kind === 'product' ? 'اطلب الآن' : 'أضف للسلة'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
