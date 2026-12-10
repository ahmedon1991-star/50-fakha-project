import { createContext, useState, useContext, useEffect } from 'react';

const CartContext = createContext();

// Find a product by its id, falling back to its name (older orders and carts
// may not carry an id). The database trigger price_new_order uses the same rule.
export const findProduct = (products, productId, name) => {
  const byId = productId != null && productId !== ''
    ? products.find(p => String(p.id ?? p._id) === String(productId))
    : null;
  return byId || products.find(p => p.name === name) || null;
};

// Unit price of a product: the chosen size's price, else the discount price
// when there is one, else the base price. Mirrors the database calculation.
export const unitPriceFor = (product, sizeName) => {
  if (sizeName) {
    const size = (product.sizes || []).find(s => s.name === sizeName);
    return size ? Number(size.price) : null;
  }
  if (product.discount_price != null && Number(product.discount_price) > 0) {
    return Number(product.discount_price);
  }
  return Number(product.price) || 0;
};

export const CartProvider = ({ children }) => {
  const [cartItems, setCartItems] = useState(() => {
    try {
      const stored = JSON.parse(localStorage.getItem('cartItems') || '[]');
      // Migrate old items that don't have cartKey
      return stored.map(item => ({
        ...item,
        cartKey: item.cartKey || (item.id || item._id)?.toString() || Math.random().toString(36)
      }));
    } catch {
      return [];
    }
  });

  useEffect(() => {
    localStorage.setItem('cartItems', JSON.stringify(cartItems));
  }, [cartItems]);

  // addToCart supports optional selectedSize (string) and selectedPrice (number)
  const addToCart = (product, selectedSize = null, selectedPrice = null) => {
    const pid = (product.id || product._id)?.toString();
    const cartKey = selectedSize ? `${pid}_${selectedSize}` : pid;
    
    let itemPrice = selectedPrice !== null ? Number(selectedPrice) : Number(product.price);
    if (selectedPrice === null && product.discount_price !== undefined && product.discount_price !== null && Number(product.discount_price) > 0) {
      itemPrice = Number(product.discount_price);
    }

    setCartItems(prev => {
      const exist = prev.find(p => p.cartKey === cartKey);
      if (exist) {
        return prev.map(p => p.cartKey === cartKey ? { ...p, quantity: p.quantity + 1 } : p);
      }
      return [...prev, {
        ...product,
        cartKey,
        productId: pid,
        price: itemPrice,
        selectedSize,
        quantity: 1
      }];
    });
  };

  const removeFromCart = (cartKey) => setCartItems(prev => prev.filter(p => p.cartKey !== cartKey));

  const updateQuantity = (cartKey, qty) => {
    if (qty < 1) {
      removeFromCart(cartKey);
      return;
    }
    setCartItems(prev => prev.map(p => p.cartKey === cartKey ? { ...p, quantity: qty } : p));
  };

  const clearCart = () => setCartItems([]);

  // Replace saved prices with the current ones, so the cart shows what the
  // order will really cost (the database recalculates every order anyway).
  const refreshPrices = (products) => {
    setCartItems(prev => prev.map(item => {
      const product = findProduct(products, item.productId, item.name);
      if (!product) return item;
      const price = unitPriceFor(product, item.selectedSize);
      if (price === null || price === item.price) return item;
      return { ...item, price };
    }));
  };

  // Moves the cart to a branch's menu: items found there (same product by
  // id, else by name) take that branch's product and price; the others are
  // removed. Returns the names of the removed items.
  const syncToBranch = (products) => {
    const removed = [];
    const next = cartItems.reduce((kept, item) => {
      const product = findProduct(products, item.productId, item.name);
      const price = product ? unitPriceFor(product, item.selectedSize) : null;
      if (!product || price === null || product.available === false) {
        removed.push(item.name);
        return kept;
      }
      const pid = String(product.id);
      const cartKey = item.selectedSize ? `${pid}_${item.selectedSize}` : pid;
      const same = kept.find(k => k.cartKey === cartKey);
      if (same) {
        same.quantity += item.quantity;
        return kept;
      }
      kept.push({ ...item, id: product.id, productId: pid, cartKey, price, branch_id: product.branch_id });
      return kept;
    }, []);
    setCartItems(next);
    return removed;
  };

  const totalAmount = cartItems.reduce((sum, item) => sum + (item.price * item.quantity), 0);
  const totalItems = cartItems.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <CartContext.Provider value={{ cartItems, addToCart, removeFromCart, updateQuantity, totalAmount, totalItems, clearCart, refreshPrices, syncToBranch }}>
      {children}
    </CartContext.Provider>
  );
};

export const useCart = () => useContext(CartContext);
