import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { CartProvider, useCart } from './CartContext';

let cart;
function Probe() { cart = useCart(); return null; }

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
});

test('moving the cart to another branch keeps known items at the new prices and drops the rest', () => {
  const root = createRoot(document.createElement('div'));
  act(() => root.render(<CartProvider><Probe /></CartProvider>));
  act(() => {
    cart.addToCart({ id: 'dg-1', name: 'بيتزا خضار', price: 24000 });
    cart.addToCart({ id: 'dg-2', name: 'كوكتيل', price: 9000, sizes: [{ name: 'كبير', price: 12000 }] }, 'كبير', 12000);
    cart.addToCart({ id: 'dg-3', name: 'آيس كريم', price: 5000 });
  });
  let removed;
  act(() => {
    removed = cart.syncToBranch([
      { id: 'kh-1', name: 'بيتزا خضار', price: 30000, branch_id: 'kh' },
      { id: 'kh-2', name: 'كوكتيل', price: 10000, sizes: [{ name: 'كبير', price: 15000 }], branch_id: 'kh' }
    ]);
  });
  expect(removed).toEqual(['آيس كريم']);
  expect(cart.cartItems.map(i => [i.productId, i.price, i.selectedSize])).toEqual([
    ['kh-1', 30000, null],
    ['kh-2', 15000, 'كبير']
  ]);
});
