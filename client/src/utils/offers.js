// Offers of a branch (table "offers"). The server prices every order
// (quote_order / the order trigger); these helpers only describe offers and
// decide what to show.

export const OFFER_KINDS = {
  product: 'خصم على منتجات',
  combo: 'كومبو',
  bogo: 'اشتري واحصل مجاناً'
};

const sizesOf = (product) => (Array.isArray(product?.sizes) ? product.sizes : []);

export const discounted = (price, percent) =>
  Math.round((Number(price) || 0) * (100 - (Number(percent) || 0)) / 100);

const productLabel = (productsById, id, size) => {
  const name = productsById[id]?.name || 'منتج محذوف';
  return size ? `${name} (${size})` : name;
};

// One line describing the offer
export function offerSummary(offer, productsById = {}) {
  if (!offer) return '';
  if (offer.kind === 'product') {
    const names = (offer.product_ids || []).map((id) => productLabel(productsById, id)).join('، ');
    return `خصم ${Number(offer.percent)}% على: ${names}`;
  }
  if (offer.kind === 'combo') {
    const names = (offer.items || []).map((it) => productLabel(productsById, it.product_id, it.size)).join(' + ');
    return `${names} — خصم ${Number(offer.percent)}%`;
  }
  if (offer.kind === 'bogo') {
    const buy = productLabel(productsById, offer.buy_product_id, offer.buy_size);
    const get = productLabel(productsById, offer.get_product_id, offer.get_size);
    return `اشتري ${offer.buy_qty} ${buy} واحصل على ${offer.get_qty} ${get} مجاناً 🎁`;
  }
  return '';
}

const available = (productsById, id) => {
  const p = productsById[id];
  return !!p && p.available !== false;
};

// An offer is shown only while its products can be ordered
export function offerAvailable(offer, productsById = {}) {
  if (!offer) return false;
  if (offer.kind === 'product') return (offer.product_ids || []).some((id) => available(productsById, id));
  if (offer.kind === 'combo') {
    return (offer.items || []).length >= 2 && (offer.items || []).every((it) => available(productsById, it.product_id));
  }
  if (offer.kind === 'bogo') {
    return available(productsById, offer.buy_product_id) && available(productsById, offer.get_product_id);
  }
  return false;
}

// Status for the dashboard. report: { orders } for this offer, if known.
export function offerStatus(offer, report, now = Date.now()) {
  if (!offer.active) return { key: 'off', label: '⏸️ موقوف' };
  if (offer.start_at && Date.parse(offer.start_at) > now) return { key: 'scheduled', label: '🕒 مجدول' };
  if (offer.end_at && Date.parse(offer.end_at) < now) return { key: 'ended', label: '⌛ انتهى' };
  if (offer.max_orders && report && report.orders >= offer.max_orders) return { key: 'full', label: '🚫 وصل الحد' };
  return { key: 'live', label: '🟢 شغال' };
}

// Best percentage a product offer gives this product (0 if none)
export function productOfferPercent(productId, offers = []) {
  return offers
    .filter((o) => o.kind === 'product' && (o.product_ids || []).includes(productId))
    .reduce((best, o) => Math.max(best, Number(o.percent) || 0), 0);
}

// Small label for a product card: "-20%" or "🎁 اشتري 2 واحصل 1"
export function productOfferBadge(productId, offers = []) {
  const percent = productOfferPercent(productId, offers);
  if (percent > 0) return `خصم ${percent}%`;
  const bogo = offers.find((o) => o.kind === 'bogo' && o.buy_product_id === productId);
  if (bogo) return `🎁 اشتري ${bogo.buy_qty} واحصل ${bogo.get_qty}`;
  return '';
}

// Unit price before offers for a product in a size (same rule as the server)
export function unitPrice(product, size) {
  if (!product) return 0;
  if (size) {
    const s = sizesOf(product).find((x) => x.name === size);
    if (s) return Number(s.price) || 0;
  }
  const sizes = sizesOf(product);
  if (!size && sizes.length > 0) return Number(sizes[0].price) || 0;
  if (Number(product.discount_price) > 0) return Number(product.discount_price);
  return Number(product.price) || 0;
}

// What a combo puts in the cart: each item once, in its size (or the first size)
export function comboLines(offer, productsById = {}) {
  return (offer?.items || []).map((it) => {
    const product = productsById[it.product_id];
    const size = it.size || sizesOf(product)[0]?.name || null;
    return { product, size, price: unitPrice(product, size) };
  }).filter((line) => line.product);
}

// Combo price before and after the discount
export function comboPrices(offer, productsById = {}) {
  const before = comboLines(offer, productsById).reduce((sum, l) => sum + l.price, 0);
  return { before, after: discounted(before, offer?.percent) };
}

// Image for an offer card: its own, else its first product's
export function offerImage(offer, productsById = {}) {
  if (offer?.image) return offer.image;
  const firstId = offer?.kind === 'product' ? offer.product_ids?.[0]
    : offer?.kind === 'combo' ? offer.items?.[0]?.product_id
      : offer?.get_product_id;
  return productsById[firstId]?.image || '';
}

// "2026-12-10T08:00" for <input type="datetime-local"> from an ISO time
export function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
