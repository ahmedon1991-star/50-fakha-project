import {
  offerSummary, offerAvailable, offerStatus, productOfferBadge, productOfferPercent,
  comboLines, comboPrices, discounted, unitPrice, offerImage
} from './offers';

const products = {
  m: { id: 'm', name: 'مانجو', sizes: [{ name: 'وسط', price: 7000 }, { name: 'كبير', price: 8000 }], image: 'm.jpg' },
  a: { id: 'a', name: 'أناناس', sizes: [{ name: 'وسط', price: 10000 }, { name: 'كبير', price: 11000 }] },
  c: { id: 'c', name: 'بسبوسة', price: 6000, discount_price: 5000, sizes: [] },
  x: { id: 'x', name: 'فراولة', price: 9000, sizes: [], available: false }
};

const productOffer = { kind: 'product', percent: 20, product_ids: ['m', 'c'], active: true };
const combo = { kind: 'combo', percent: 10, items: [{ product_id: 'm' }, { product_id: 'a', size: 'كبير' }], active: true };
const bogo = { kind: 'bogo', buy_product_id: 'a', buy_qty: 2, get_product_id: 'm', get_size: 'وسط', get_qty: 1, active: true };

test('describes each kind of offer', () => {
  expect(offerSummary(productOffer, products)).toBe('خصم 20% على: مانجو، بسبوسة');
  expect(offerSummary(combo, products)).toBe('مانجو + أناناس (كبير) — خصم 10%');
  expect(offerSummary(bogo, products)).toBe('اشتري 2 أناناس واحصل على 1 مانجو (وسط) مجاناً 🎁');
});

test('hides offers whose products cannot be ordered', () => {
  expect(offerAvailable(productOffer, products)).toBe(true);
  expect(offerAvailable({ ...productOffer, product_ids: ['x'] }, products)).toBe(false);
  expect(offerAvailable({ ...combo, items: [{ product_id: 'm' }, { product_id: 'x' }] }, products)).toBe(false);
  expect(offerAvailable({ ...bogo, get_product_id: 'x' }, products)).toBe(false);
  expect(offerAvailable(bogo, products)).toBe(true);
});

test('gives the dashboard status', () => {
  const now = Date.parse('2026-12-10T10:00:00Z');
  expect(offerStatus({ active: false }, null, now).key).toBe('off');
  expect(offerStatus({ active: true, start_at: '2026-12-11T00:00:00Z' }, null, now).key).toBe('scheduled');
  expect(offerStatus({ active: true, end_at: '2026-12-09T00:00:00Z' }, null, now).key).toBe('ended');
  expect(offerStatus({ active: true, max_orders: 5 }, { orders: 5 }, now).key).toBe('full');
  expect(offerStatus({ active: true, max_orders: 5 }, { orders: 4 }, now).key).toBe('live');
});

test('badges products in an offer', () => {
  expect(productOfferPercent('m', [productOffer, { ...productOffer, percent: 30, product_ids: ['m'] }])).toBe(30);
  expect(productOfferBadge('c', [productOffer])).toBe('خصم 20%');
  expect(productOfferBadge('a', [bogo])).toBe('🎁 اشتري 2 واحصل 1');
  expect(productOfferBadge('x', [productOffer, bogo])).toBe('');
});

test('prices a combo from its items', () => {
  expect(comboLines(combo, products).map((l) => [l.product.id, l.size, l.price]))
    .toEqual([['m', 'وسط', 7000], ['a', 'كبير', 11000]]);
  expect(comboPrices(combo, products)).toEqual({ before: 18000, after: 16200 });
  expect(discounted(8000, 20)).toBe(6400);
  expect(unitPrice(products.c)).toBe(5000);
  expect(offerImage(combo, products)).toBe('m.jpg');
  expect(offerImage({ ...combo, image: 'own.jpg' }, products)).toBe('own.jpg');
});
