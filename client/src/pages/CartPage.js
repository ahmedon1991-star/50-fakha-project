import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../supabaseClient';
import { uploadReceipt, getReceiptLink, RECEIPT_LINK_WHATSAPP_SECONDS } from '../utils/receipts';
import { normalizePhone, PHONE_EXAMPLE } from '../utils/phone';
import { orderErrorMessage } from '../utils/orderErrors';
import { formatMoney } from '../utils/money';
import { useBranch } from '../context/BranchContext';
import { DONGOLA_ID, branchAddressLine, branchHoursLine, branchTitle, currentPosition } from '../utils/branches';
import BranchBar from '../components/BranchBar';

// While the success screen waits for the store to accept the order, Realtime
// brings the status at once; this slower check is only a fallback.
const STATUS_POLL_MS = 15000;

export default function CartPage() {
  const { cartItems, removeFromCart, updateQuantity, totalAmount, clearCart, refreshPrices, syncToBranch } = useCart();
  const { branch, branchId } = useBranch();
  // Optional delivery location from the phone's GPS, sent with the order
  const [deliveryLocation, setDeliveryLocation] = useState(null);
  const [locating, setLocating] = useState(false);
  const [locationNote, setLocationNote] = useState('');
  const [cartNote, setCartNote] = useState('');
  const { user } = useAuth();
  const navigate = useNavigate();

  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');

  // Start from the phone number saved in the customer's profile
  useEffect(() => {
    if (user?.phone) setPhone(prev => prev || user.phone);
  }, [user?.phone]); // eslint-disable-line
  const [loading, setLoading] = useState(false);
  const [orderSuccess, setOrderSuccess] = useState(false);
  const [error, setError] = useState('');

  const [baseDeliveryFee, setBaseDeliveryFee] = useState(15);
  const [userOrderCount, setUserOrderCount] = useState(null);
  const [acceptingOrders, setAcceptingOrders] = useState(true);

  // Compute delivery fee with new user tier discount rules:
  // - 1st order: Free delivery (0 fee)
  // - 2nd order: 50% off
  // - 3rd order onwards: Full fee
  const deliveryFee = (() => {
    if (!user) return baseDeliveryFee; // Guests get standard base fee
    if (!branch?.delivery_offer_enabled) return baseDeliveryFee; // the branch has no delivery offer
    if (userOrderCount === null) return baseDeliveryFee;
    if (userOrderCount === 0) return 0;
    if (userOrderCount === 1) return baseDeliveryFee * 0.5;
    return baseDeliveryFee;
  })();

  const [whatsappPhone, setWhatsappPhone] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankAccount, setBankAccount] = useState('');
  const [bankHolderName, setBankHolderName] = useState('');

  // Payment Options
  const [paymentMethod, setPaymentMethod] = useState('cash'); // 'cash' or 'bank'
  const [receiptFile, setReceiptFile] = useState(null);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const [lastOrderDetails, setLastOrderDetails] = useState(null);
  const [insertedOrderId, setInsertedOrderId] = useState(null);
  const [orderStatus, setOrderStatus] = useState('قيد الانتظار');
  const [whatsappSent, setWhatsappSent] = useState(false);

  // Real-time subscription to track order approval status (Postgres changes + Polling Fallback)
  useEffect(() => {
    if (!insertedOrderId) return;

    let currentStatus = 'قيد الانتظار';
    let stopped = false;
    const isFinal = (status) => status === 'ملغي' || status === 'تم التوصيل';

    const applyStatus = (status) => {
      if (status && status !== currentStatus) {
        currentStatus = status;
        setOrderStatus(status);
      }
      if (isFinal(status)) stopped = true;
    };

    // Reads the current status from the database
    const checkStatus = async () => {
      if (stopped) return;
      try {
        const { data, error } = await supabase
          .from('orders')
          .select('status')
          .eq('id', insertedOrderId)
          .maybeSingle();
        if (!error && data) applyStatus(data.status);
      } catch (err) {
        console.error('Error checking order status:', err);
      }
    };
    checkStatus();

    // 1. Subscribe to Postgres Changes. Only this customer's own order reaches
    // them (RLS). The old public "order-status-broadcast" channel let anyone
    // send fake status updates, so it is no longer used.
    const postgresChannel = supabase
      .channel(`order-status-${insertedOrderId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'orders',
          filter: `id=eq.${insertedOrderId}`
        },
        (payload) => {
          const updatedOrder = payload.new;
          if (updatedOrder) applyStatus(updatedOrder.status);
        }
      )
      .subscribe();

    // 2. Fallback in case Realtime misses an update: check every 15 seconds
    // while the page is visible (it was every 2 seconds, all the time, for
    // every customer waiting), and right away when the customer comes back.
    const pollInterval = setInterval(() => {
      if (stopped) {
        clearInterval(pollInterval);
        return;
      }
      if (document.visibilityState === 'visible') checkStatus();
    }, STATUS_POLL_MS);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') checkStatus();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      stopped = true;
      supabase.removeChannel(postgresChannel);
      clearInterval(pollInterval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [insertedOrderId]);

  const [campaign, setCampaign] = useState(null);

  // Delivery fee, campaign, bank and WhatsApp come from the customer's branch
  useEffect(() => {
    if (!branch) return;
    setCampaign(branch);
    setBaseDeliveryFee(Number(branch.delivery_fee) || 0);
    setAcceptingOrders(!!branch.accepting_orders);
    setWhatsappPhone(branch.whatsapp_phone || '');
    setBankName(branch.bank_name || '');
    setBankAccount(branch.bank_account || '');
    setBankHolderName(branch.bank_holder_name || '');
    // A branch without a bank account only takes cash
    if (!branch.bank_account) setPaymentMethod('cash');
  }, [branch]);

  // Prices saved in the cart can be old: load today's prices when the cart opens
  // and moves items from another branch's menu to this branch's
  useEffect(() => {
    if (!branchId) return;
    const fetchCurrentPrices = async () => {
      try {
        const { data, error } = await supabase
          .from('products')
          .select('id, name, price, discount_price, sizes, available, branch_id')
          .eq('branch_id', branchId);
        if (error || !data) return;
        // Items saved before branches existed are Dongola's
        const fromOtherBranch = cartItems.some(item => (item.branch_id || DONGOLA_ID) !== branchId);
        if (fromOtherBranch) {
          const removed = syncToBranch(data);
          setCartNote(removed.length > 0
            ? `الأصناف دي ما موجودة في ${branchTitle(branch?.name)} واتشالت من السلة: ${removed.join('، ')}`
            : `السلة اتحدثت بأسعار ${branchTitle(branch?.name)}`);
        } else {
          refreshPrices(data);
        }
      } catch (err) {
        console.error('Could not refresh cart prices:', err);
      }
    };
    fetchCurrentPrices();
  }, [branchId]); // eslint-disable-line

  const handleSendLocation = async () => {
    setLocationNote('');
    setLocating(true);
    try {
      const pos = await currentPosition({ maximumAge: 0 });
      setDeliveryLocation({ lat: Number(pos.lat.toFixed(6)), lng: Number(pos.lng.toFixed(6)), accuracy: pos.accuracy });
    } catch {
      setLocationNote('ما قدرنا نحدد موقعك. شغّل الـ GPS واسمح للتطبيق بالموقع، أو اكتب العنوان بس');
    } finally {
      setLocating(false);
    }
  };

  // Fetch the logged-in user's previous orders count to determine delivery tier
  useEffect(() => {
    const fetchUserOrderCount = async () => {
      if (!user) {
        setUserOrderCount(null);
        return;
      }
      try {
        // Same count the server uses to price the order: this account's
        // orders and any order with the same phone number, cancelled ones
        // excluded, so a deleted-and-recreated account does not get the
        // first-order offer again.
        const { data, error } = await supabase.rpc('my_previous_orders_count');
        if (!error && typeof data === 'number') {
          setUserOrderCount(data);
          return;
        }
        // Until the database update is applied: this account's orders only
        const { count, error: countError } = await supabase
          .from('orders')
          .select('*', { count: 'exact', head: true })
          .eq('user_id', user.id)
          .or('status.is.null,status.neq.ملغي');

        if (!countError) {
          setUserOrderCount(count || 0);
        }
      } catch (err) {
        console.error('Error fetching order count:', err);
      }
    };
    fetchUserOrderCount();
  }, [user]);

  const compressImage = (file, maxWidth = 1000, maxHeight = 1000, quality = 0.7) => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = (event) => {
        const img = new Image();
        img.src = event.target.result;
        img.onload = () => {
          const canvas = document.createElement('canvas');
          let width = img.width;
          let height = img.height;

          if (width > height) {
            if (width > maxWidth) {
              height = Math.round((height * maxWidth) / width);
              width = maxWidth;
            }
          } else {
            if (height > maxHeight) {
              width = Math.round((width * maxHeight) / height);
              height = maxHeight;
            }
          }

          canvas.width = width;
          canvas.height = height;

          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);

          canvas.toBlob(
            (blob) => {
              if (blob) {
                const compressedFile = new File([blob], file.name.replace(/\.[^/.]+$/, "") + ".jpg", {
                  type: 'image/jpeg',
                  lastModified: Date.now()
                });
                resolve(compressedFile);
              } else {
                reject(new Error('Canvas compression error'));
              }
            },
            'image/jpeg',
            quality
          );
        };
        img.onerror = (err) => reject(err);
      };
      reader.onerror = (err) => reject(err);
    });
  };

  const isCampaignActive = campaign && campaign.campaign_active &&
    campaign.campaign_start_date && campaign.campaign_end_date &&
    Date.now() >= new Date(campaign.campaign_start_date).getTime() &&
    Date.now() <= new Date(campaign.campaign_end_date).getTime();

  const discountPercentage = isCampaignActive ? (campaign.campaign_discount_percentage || 0) : 0;
  const campaignDiscount = Math.round(totalAmount * (discountPercentage / 100));
  const finalSubtotal = totalAmount - campaignDiscount;

  const actualDeliveryFee = (isCampaignActive && campaign.campaign_free_delivery) ? 0 : deliveryFee;
  const grandTotal = finalSubtotal + actualDeliveryFee;

  // The server's price for this cart, offers and gifts included: the same
  // calculation the order gets. The local numbers above are only a fallback.
  const [quote, setQuote] = useState(null);
  const quoteItems = JSON.stringify(cartItems.map(i => [i.productId || i.id, i.name, i.quantity, i.selectedSize || null]));
  useEffect(() => {
    if (!branchId || cartItems.length === 0) { setQuote(null); return undefined; }
    let cancelled = false;
    const t = setTimeout(async () => {
      const { data, error: quoteError } = await supabase.rpc('quote_order', {
        p_items: cartItems.map(i => ({
          product_id: String(i.productId || i.id || ''),
          name: i.name,
          quantity: i.quantity,
          selectedSize: i.selectedSize || null
        })),
        p_branch: branchId
      });
      if (!cancelled) setQuote(quoteError ? null : data);
    }, 350);
    return () => { cancelled = true; clearTimeout(t); };
  }, [quoteItems, branchId, user?.id]); // eslint-disable-line

  const shownSubtotal = quote ? Number(quote.subtotal) : totalAmount;
  const shownDiscount = quote ? Number(quote.discount) : campaignDiscount;
  const shownFee = quote ? Number(quote.delivery_fee) : actualDeliveryFee;
  const shownTotal = quote ? Number(quote.total) : grandTotal;
  const appliedOffers = quote && Array.isArray(quote.offers) ? quote.offers : [];
  const giftLines = quote && Array.isArray(quote.items) ? quote.items.filter(i => i.gift) : [];
  const totalSaving = appliedOffers.reduce((sum, o) => sum + (Number(o.saving) || 0), 0);

  const handleCheckout = async (e) => {
    e.preventDefault();
    if (!user) {
      setError('يرجى تسجيل الدخول أولاً لتتمكن من إتمام الطلب');
      return;
    }
    if (cartItems.length === 0) {
      setError('عربة التسوق فارغة');
      return;
    }
    if (!branchId) {
      setError('اختار الفرع البتطلب منو أولاً');
      return;
    }

    if (!acceptingOrders) {
      setError('نعتذر منك، استقبال الطلبات مغلق حالياً من قِبل الإدارة. يرجى المحاولة لاحقاً 🚫');
      return;
    }

    if (paymentMethod === 'bank' && !receiptFile) {
      setError('يرجى إرفاق إشعار التحويل البنكي لإتمام الطلب');
      return;
    }

    // Same phone rules as registration: 0912345678 or +249912345678, saved as +249912345678
    const cleanPhone = normalizePhone(phone);
    if (!cleanPhone) {
      setError(`يرجى إدخال رقم هاتف صحيح (مثال: ${PHONE_EXAMPLE})`);
      return;
    }

    // Save cleaned phone back to state
    setPhone(cleanPhone);

    setError('');
    setLoading(true);
    setUploadingReceipt(false);

    try {
      // 1. Generate 8-digit order number
      const orderNumber = Math.floor(10000000 + Math.random() * 90000000).toString();
      let receiptPath = '';
      let receiptUrl = '';

      // 2. Upload Bank receipt if bank payment. It goes to the private
      // "receipts" bucket: only this customer and the admin can open it.
      if (paymentMethod === 'bank' && receiptFile) {
        setUploadingReceipt(true);
        let finalReceiptFile = receiptFile;
        try {
          finalReceiptFile = await compressImage(receiptFile, 1000, 1000, 0.7);
        } catch (err) {
          console.warn('Receipt compression failed, uploading original:', err);
        }

        receiptPath = await uploadReceipt(user.id, orderNumber, finalReceiptFile);
        // A link that expires after a week, for the WhatsApp message to the store
        receiptUrl = await getReceiptLink(receiptPath, RECEIPT_LINK_WHATSAPP_SECONDS);
        setUploadingReceipt(false);
      }

      // 3. Insert order
      const orderPayload = {
        user_id: user.id,
        order_number: orderNumber,
        payment_method: paymentMethod,
        transfer_receipt: receiptPath,
        items: cartItems.map(item => ({
          product_id: item.productId || null,
          name: item.name,
          price: item.price,
          quantity: item.quantity,
          selectedSize: item.selectedSize || null
        })),
        total_amount: shownTotal,
        shipping_address: address,
        phone: cleanPhone,
        status: 'قيد الانتظار',
        branch_id: branchId,
        delivery_lat: deliveryLocation?.lat ?? null,
        delivery_lng: deliveryLocation?.lng ?? null
      };

      // The database recalculates prices and totals (trigger price_new_order)
      // and gives the order another number if this one is taken (trigger
      // ensure_unique_order_number), so read the saved order back and show
      // its numbers, not ours.
      const insertOrder = () => supabase
        .from('orders')
        .insert(orderPayload)
        .select('*')
        .single();

      let { data: insertedData, error: insertError } = await insertOrder();
      // Two customers got the same number at the same moment: the database
      // picks a new one on the second try.
      if (insertError?.code === '23505') {
        ({ data: insertedData, error: insertError } = await insertOrder());
      }

      if (insertError) throw insertError;

      const insertedId = insertedData?.id;
      const savedOrderNumber = insertedData?.order_number || orderNumber;
      const savedItems = Array.isArray(insertedData?.items) ? insertedData.items : orderPayload.items;
      const savedTotal = insertedData?.total_amount ?? shownTotal;
      const savedSubtotal = insertedData?.subtotal ?? shownSubtotal;
      const savedDiscount = insertedData?.discount_amount ?? shownDiscount;
      const savedDeliveryFee = insertedData?.delivery_fee ?? shownFee;
      setInsertedOrderId(insertedId);
      setOrderStatus('قيد الانتظار');
      setWhatsappSent(false);

      // The admin learns about the new order from the database itself
      // (Realtime postgres_changes, polling and the notify-admin push).
      // It used to be broadcast on a public channel with the customer's phone
      // and address, readable by anyone who knew the channel name.

      // Save details for success screen invoice preview & WhatsApp link
      const savedDetails = {
        orderNumber: savedOrderNumber,
        items: savedItems,
        totalAmount: savedSubtotal,
        discount: savedDiscount,
        deliveryFee: savedDeliveryFee,
        grandTotal: savedTotal,
        address,
        phone: cleanPhone,
        paymentMethod,
        receiptUrl,
        bankName,
        bankAccount,
        bankHolderName,
        offers: Array.isArray(insertedData?.offers_applied) ? insertedData.offers_applied : [],
        branchName: branch?.name || '',
        branchAddress: branchAddressLine(branch),
        location: deliveryLocation
      };
      setLastOrderDetails(savedDetails);

      setOrderSuccess(true);
      clearCart();
    } catch (err) {
      setError(orderErrorMessage(err));
    } finally {
      setLoading(false);
      setUploadingReceipt(false);
    }
  };

  const sendToWhatsApp = (details) => {
    if (!whatsappPhone) return;

    const divider = '━━━━━━━━━━━━━━━━━━━━';
    const formattedItems = details.items.map(item => item.gift
      ? `🎁 *${item.name}* ${item.selectedSize ? `(_${item.selectedSize}_)` : ''} × ${item.quantity} — *هدية*`
      : `• *${item.name}* ${item.selectedSize ? `(_${item.selectedSize}_)` : ''}\n` +
      `  الكمية: *${item.quantity}* ✖️ ${formatMoney(item.price)} ج.س = *${formatMoney(item.price * item.quantity)} ج.س*`
    ).join('\n\n');

    const paymentText = details.paymentMethod === 'bank' 
      ? '🏦 تحويل بنكي (مرفق إشعار التحويل)' 
      : '💵 الدفع عند الاستلام (كاش)';

    const bankDetailsSection = details.paymentMethod === 'bank'
      ? `\n*تفاصيل التحويل البنكي للتأكيد:*\n🏦 البنك: ${details.bankName}\n💳 رقم الحساب: ${details.bankAccount}\n👤 صاحب الحساب: ${details.bankHolderName}\n🔗 *رابط إشعار التحويل:* ${details.receiptUrl}\n`
      : '';

    const message = `✨ *فاتورة طلب جديدة - 50 فاكهة* ✨\n` +
      `${divider}\n` +
      `🆔 *رقم الطلب:* \`#${details.orderNumber}\`\n` +
      `👤 *اسم العميل:* ${user?.name || 'عميل المتجر'}\n` +
      `📞 *رقم الهاتف:* ${details.phone}\n` +
      (details.branchName ? `🏪 *الفرع:* ${branchTitle(details.branchName)}\n` : '') +
      `📍 *العنوان:* ${details.address}\n` +
      (details.location ? `📌 *موقع التوصيل:* https://maps.google.com/?q=${details.location.lat},${details.location.lng}\n` : '') +
      `💳 *طريقة الدفع:* ${paymentText}\n` +
      `${divider}\n\n` +
      `🛒 *الأصناف المطلوبة:*\n\n${formattedItems}\n\n` +
      `${divider}\n` +
      `📊 *تفاصيل الحساب:*\n` +
      `▫️ المجموع الفرعي: ${formatMoney(details.totalAmount)} ج.س\n` +
      (details.discount > 0 ? `▫️ خصم العرض: -${formatMoney(details.discount)} ج.س\n` : '') +
      (details.offers?.length ? `🎁 العروض: ${details.offers.map(o => o.title).join('، ')}\n` : '') +
      `▫️ تكلفة التوصيل: ${formatMoney(details.deliveryFee)} ج.س\n` +
      `💰 *الإجمالي الكلي:* *${formatMoney(details.grandTotal)} ج.س*\n` +
      `${divider}\n` +
      bankDetailsSection +
      `\n💚 شكراً لطلبك من 50 فاكهة!`;

    const cleanPhone = whatsappPhone.replace('+', '').trim();
    window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`, '_blank');
  };

  const generateInvoiceCanvas = async (details) => {
    const canvas = document.createElement('canvas');
    const width = 600;
    
    // Dynamic height based on items and address wrapping
    const itemHeight = 45;
    const baseHeight = 350;
    const totalsHeight = 140;
    
    // Temporary context to measure address wrapping
    const tempCtx = canvas.getContext('2d');
    tempCtx.font = 'bold 15px Cairo, Arial, sans-serif';
    
    const addressText = details.address || '';
    const maxAddressWidth = 350;
    const words = addressText.split(' ');
    let line = '';
    const lines = [];
    for (let n = 0; n < words.length; n++) {
      let testLine = line + words[n] + ' ';
      let metrics = tempCtx.measureText(testLine);
      let testWidth = metrics.width;
      if (testWidth > maxAddressWidth && n > 0) {
        lines.push(line);
        line = words[n] + ' ';
      } else {
        line = testLine;
      }
    }
    lines.push(line);
    
    const addressPadding = (lines.length - 1) * 22;
    const height = baseHeight + (details.items.length * itemHeight) + totalsHeight + addressPadding;
    
    canvas.width = width;
    canvas.height = height;
    
    const ctx = canvas.getContext('2d');
    
    // 1. Background
    ctx.fillStyle = '#FFFBF7';
    ctx.fillRect(0, 0, width, height);
    
    // 2. Load Logo
    const img = new Image();
    img.src = '/logo.png';
    await new Promise((resolve) => {
      img.onload = resolve;
      img.onerror = resolve;
    });
    
    let startY = 35;
    if (img.complete && img.naturalWidth > 0) {
      const logow = 140;
      const logoh = (img.naturalHeight / img.naturalWidth) * logow;
      ctx.drawImage(img, (width - logow) / 2, startY, logow, logoh);
      startY += logoh + 25;
    } else {
      ctx.fillStyle = '#C95A06';
      ctx.font = 'bold 28px Cairo, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('50 فاكهة 🍹', width / 2, startY + 20);
      startY += 55;
    }
    
    // Title
    ctx.fillStyle = '#1B130D';
    ctx.font = 'bold 22px Cairo, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🧾 فاتورة شراء', width / 2, startY);
    startY += 30;
    if (details.branchName) {
      ctx.fillStyle = '#6B5C4F';
      ctx.font = 'bold 15px Cairo, Arial, sans-serif';
      ctx.fillText(`${branchTitle(details.branchName)}${details.branchAddress ? ` — ${details.branchAddress}` : ''}`, width / 2, startY, width - 60);
      startY += 26;
    }
    
    // 3. Customer Info Box
    const infoBoxY = startY;
    ctx.fillStyle = '#FFF7EC';
    ctx.strokeStyle = '#F0E1CC';
    ctx.lineWidth = 1.5;
    
    let boxCurrentY = infoBoxY + 28;
    
    // Set standard styles
    ctx.textAlign = 'right';
    
    // Draw Order Number
    ctx.fillStyle = '#6B5C4F';
    ctx.font = '16px Cairo, Arial, sans-serif';
    ctx.fillText('رقم الطلب:', width - 50, boxCurrentY);
    ctx.fillStyle = '#1B130D';
    ctx.font = 'bold 15px Courier New, monospace';
    ctx.fillText(`#${details.orderNumber}`, width - 160, boxCurrentY);
    boxCurrentY += 28;
    
    // Customer Name
    ctx.font = '16px Cairo, Arial, sans-serif';
    ctx.fillStyle = '#6B5C4F';
    ctx.fillText('اسم العميل:', width - 50, boxCurrentY);
    ctx.fillStyle = '#1B130D';
    ctx.font = 'bold 16px Cairo, Arial, sans-serif';
    ctx.fillText(user?.name || 'عميل المتجر', width - 160, boxCurrentY);
    boxCurrentY += 28;

    // Customer Phone
    ctx.font = '16px Cairo, Arial, sans-serif';
    ctx.fillStyle = '#6B5C4F';
    ctx.fillText('رقم الهاتف:', width - 50, boxCurrentY);
    ctx.fillStyle = '#1B130D';
    ctx.font = 'bold 15px Courier New, monospace';
    ctx.fillText(details.phone, width - 160, boxCurrentY);
    boxCurrentY += 28;
    
    // Address (wrapped)
    ctx.font = '16px Cairo, Arial, sans-serif';
    ctx.fillStyle = '#6B5C4F';
    ctx.fillText('العنوان:', width - 50, boxCurrentY);
    ctx.fillStyle = '#1B130D';
    ctx.font = 'bold 15px Cairo, Arial, sans-serif';
    
    lines.forEach((l, idx) => {
      ctx.fillText(l.trim(), width - 160, boxCurrentY + (idx * 22));
    });
    boxCurrentY += (lines.length * 22) + 6;
    
    // Payment Method
    ctx.font = '16px Cairo, Arial, sans-serif';
    ctx.fillStyle = '#6B5C4F';
    ctx.fillText('طريقة الدفع:', width - 50, boxCurrentY);
    ctx.fillStyle = '#1B130D';
    ctx.font = 'bold 15px Cairo, Arial, sans-serif';
    ctx.fillText(details.paymentMethod === 'bank' ? 'تحويل بنكي 🏦' : 'الدفع عند الاستلام 💵', width - 160, boxCurrentY);
    
    const infoBoxHeight = boxCurrentY - infoBoxY + 18;
    
    // Draw the rounded box path now
    const radius = 15;
    ctx.strokeStyle = '#F0E1CC';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(30 + radius, infoBoxY);
    ctx.lineTo(width - 30 - radius, infoBoxY);
    ctx.quadraticCurveTo(width - 30, infoBoxY, width - 30, infoBoxY + radius);
    ctx.lineTo(width - 30, infoBoxY + infoBoxHeight - radius);
    ctx.quadraticCurveTo(width - 30, infoBoxY + infoBoxHeight, width - 30 - radius, infoBoxY + infoBoxHeight);
    ctx.lineTo(30 + radius, infoBoxY + infoBoxHeight);
    ctx.quadraticCurveTo(30, infoBoxY + infoBoxHeight, 30, infoBoxY + infoBoxHeight - radius);
    ctx.lineTo(30, infoBoxY + radius);
    ctx.quadraticCurveTo(30, infoBoxY, 30 + radius, infoBoxY);
    ctx.closePath();
    ctx.stroke();
    
    startY = infoBoxY + infoBoxHeight + 35;
    
    // 4. Items Table Header
    ctx.fillStyle = '#1B130D';
    ctx.font = 'bold 16px Cairo, Arial, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('الأصناف المطلوبة:', width - 30, startY);
    startY += 20;
    
    ctx.strokeStyle = '#F0E1CC';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(30, startY);
    ctx.lineTo(width - 30, startY);
    ctx.stroke();
    startY += 10;
    
    // Loop through items
    details.items.forEach((item) => {
      ctx.fillStyle = '#1B130D';
      ctx.font = 'bold 15px Cairo, Arial, sans-serif';
      ctx.textAlign = 'right';
      
      const sizeText = item.selectedSize ? ` (${item.selectedSize})` : '';
      ctx.fillText(`• ${item.name}${sizeText}`, width - 35, startY + 15);
      
      ctx.fillStyle = '#6B5C4F';
      ctx.font = '14px Cairo, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(item.gift ? `(${item.quantity}x)  🎁 هدية` : `(${item.quantity}x)  ${formatMoney(item.price)} ج.س`, 170, startY + 15);
      
      ctx.fillStyle = '#1B130D';
      ctx.font = 'bold 15px Courier New, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(item.gift ? '0 ج.س' : `${formatMoney(item.price * item.quantity)} ج.س`, 35, startY + 15);
      
      startY += itemHeight;
    });
    
    startY += 10;
    
    ctx.strokeStyle = '#F0E1CC';
    ctx.beginPath();
    ctx.moveTo(30, startY);
    ctx.lineTo(width - 30, startY);
    ctx.stroke();
    startY += 20;
    
    // 5. Totals Box
    const hasDiscount = details.discount && Number(details.discount) > 0;
    const totalsBoxY = startY;
    const totalsBoxHeight = hasDiscount ? 135 : 110;
    ctx.fillStyle = '#FFF7EC';
    ctx.strokeStyle = '#FFE3C2';
    ctx.lineWidth = 1;
    
    ctx.beginPath();
    ctx.moveTo(30 + radius, totalsBoxY);
    ctx.lineTo(width - 30 - radius, totalsBoxY);
    ctx.quadraticCurveTo(width - 30, totalsBoxY, width - 30, totalsBoxY + radius);
    ctx.lineTo(width - 30, totalsBoxY + totalsBoxHeight - radius);
    ctx.quadraticCurveTo(width - 30, totalsBoxY + totalsBoxHeight, width - 30 - radius, totalsBoxY + totalsBoxHeight);
    ctx.lineTo(30 + radius, totalsBoxY + totalsBoxHeight);
    ctx.quadraticCurveTo(30, totalsBoxY + totalsBoxHeight, 30, totalsBoxY + totalsBoxHeight - radius);
    ctx.lineTo(30, totalsBoxY + radius);
    ctx.quadraticCurveTo(30, totalsBoxY, 30 + radius, totalsBoxY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    
    ctx.fillStyle = '#6B5C4F';
    ctx.font = '15px Cairo, Arial, sans-serif';
    ctx.textAlign = 'right';
    
    if (hasDiscount) {
      ctx.fillText('المجموع الفرعي:', width - 50, totalsBoxY + 28);
      ctx.fillText('خصم العرض:', width - 50, totalsBoxY + 54);
      ctx.fillText('تكلفة التوصيل:', width - 50, totalsBoxY + 80);
      
      ctx.fillStyle = '#E14133';
      ctx.font = 'bold 18px Cairo, Arial, sans-serif';
      ctx.fillText('الإجمالي الكلي:', width - 50, totalsBoxY + 112);
      
      ctx.fillStyle = '#1B130D';
      ctx.font = 'bold 15px Courier New, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`${formatMoney(details.totalAmount)} ج.س`, 50, totalsBoxY + 28);
      ctx.fillText(`-${formatMoney(details.discount)} ج.س`, 50, totalsBoxY + 54);
      ctx.fillText(`${formatMoney(details.deliveryFee)} ج.س`, 50, totalsBoxY + 80);
      
      ctx.fillStyle = '#E14133';
      ctx.font = 'bold 20px Courier New, monospace';
      ctx.fillText(`${formatMoney(details.grandTotal)} ج.س`, 50, totalsBoxY + 112);
    } else {
      ctx.fillText('المجموع الفرعي:', width - 50, totalsBoxY + 30);
      ctx.fillText('تكلفة التوصيل:', width - 50, totalsBoxY + 60);
      
      ctx.fillStyle = '#E14133';
      ctx.font = 'bold 18px Cairo, Arial, sans-serif';
      ctx.fillText('الإجمالي الكلي:', width - 50, totalsBoxY + 92);
      
      ctx.fillStyle = '#1B130D';
      ctx.font = 'bold 15px Courier New, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`${formatMoney(details.totalAmount)} ج.س`, 50, totalsBoxY + 30);
      ctx.fillText(`${formatMoney(details.deliveryFee)} ج.س`, 50, totalsBoxY + 60);
      
      ctx.fillStyle = '#E14133';
      ctx.font = 'bold 20px Courier New, monospace';
      ctx.fillText(`${formatMoney(details.grandTotal)} ج.س`, 50, totalsBoxY + 92);
    }
    
    // Footer
    ctx.fillStyle = '#6B5C4F';
    ctx.font = 'bold 15px Cairo, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('💚 شكراً لطلبك من 50 فاكهة! 💚', width / 2, totalsBoxY + totalsBoxHeight + 35);
    
    return canvas;
  };

  const copyInvoiceAsImageQuiet = async () => {
    const canvas = await generateInvoiceCanvas(lastOrderDetails);
    return new Promise((resolve, reject) => {
      canvas.toBlob(async (blob) => {
        try {
          if (!blob) throw new Error('Blob generation failed');
          const item = new ClipboardItem({ 'image/png': blob });
          await navigator.clipboard.write([item]);
          resolve();
        } catch (e) {
          reject(e);
        }
      }, 'image/png');
    });
  };

  const downloadInvoiceAsImage = async () => {
    try {
      const canvas = await generateInvoiceCanvas(lastOrderDetails);
      const url = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `invoice_${lastOrderDetails.orderNumber}.png`;
      link.href = url;
      link.click();
    } catch (err) {
      console.error(err);
      alert('حدث خطأ أثناء تحميل الفاتورة.');
    }
  };

  const shareViaWhatsApp = async () => {
    // Always send full invoice text via WhatsApp
    sendToWhatsApp(lastOrderDetails);
    // Attempt to also copy invoice image to clipboard silently (bonus feature)
    try {
      await copyInvoiceAsImageQuiet();
    } catch (err) {
      // Clipboard copy is optional, don't block WhatsApp sharing
      console.warn('Clipboard image copy failed (non-critical):', err);
    }
  };

  if (orderSuccess && lastOrderDetails) {
    const isPending = orderStatus === 'قيد الانتظار';
    const isRejected = orderStatus === 'ملغي';
    const isAccepted = orderStatus !== 'قيد الانتظار' && orderStatus !== 'ملغي';

    return (
      <div className="fixed inset-0 z-[9999] flex flex-col items-center justify-start p-4 pb-12 pt-10 bg-gradient-to-br from-slate-50 to-slate-100 w-screen h-screen overflow-y-auto" style={{ fontFamily: "'Cairo', sans-serif" }}>
        <div className="max-w-xl w-full bg-white p-6 sm:p-8 rounded-3xl shadow-2xl border border-slate-100 text-center space-y-6 animate-slideInUp">
          
          {/* 1. Icon & Status Banner */}
          {isPending && (
            <div className="space-y-4">
              <div className="w-20 h-20 bg-amber-50 text-amber-500 rounded-full flex items-center justify-center text-4xl mx-auto border-4 border-amber-100 animate-pulse">
                ⏳
              </div>
              <div className="space-y-2">
                <h2 className="text-xl sm:text-2xl font-black text-amber-950">في انتظار مراجعة الطلب...</h2>
                <p className="text-slate-500 text-xs sm:text-sm font-bold leading-relaxed px-4">
                  جاري مراجعة طلبك وتأكيده من قبل الكاشير حالياً. يرجى إبقاء هذه الصفحة مفتوحة.
                </p>
              </div>
            </div>
          )}

          {isRejected && (
            <div className="space-y-4">
              <div className="w-20 h-20 bg-rose-50 text-rose-600 rounded-full flex items-center justify-center text-4xl mx-auto border-4 border-rose-100 animate-bounce">
                ❌
              </div>
              <div className="space-y-2">
                <h2 className="text-xl sm:text-2xl font-black text-rose-950">عذراً، تم إلغاء الطلب!</h2>
                <p className="text-slate-500 text-xs sm:text-sm font-bold leading-relaxed px-4">
                  لقد تم رفض وإلغاء طلبك من قبل إدارة المتجر.
                </p>
              </div>
            </div>
          )}

          {isAccepted && (
            <div className="space-y-4">
              <div className="w-20 h-20 bg-emerald-50 text-emerald-600 rounded-full flex items-center justify-center text-4xl mx-auto border-4 border-emerald-100">
                ✅
              </div>
              <div className="space-y-2">
                <h2 className="text-xl sm:text-2xl font-black text-emerald-950">تم قبول وتأكيد طلبك!</h2>
                {!whatsappSent && whatsappPhone ? (
                  <p className="text-rose-700 text-xs sm:text-sm font-extrabold leading-relaxed px-4 bg-rose-50 border border-rose-100 py-3 rounded-2xl">
                    ⚠️ إجراء إجباري: يرجى الضغط على زر الإرسال للواتساب لمشاركة الفاتورة مع المتجر لتأكيد عنوان الشحن وبدء التوصيل.
                  </p>
                ) : (
                  <p className="text-emerald-800 text-xs sm:text-sm font-extrabold leading-relaxed px-4 bg-emerald-50 border border-emerald-100 py-3 rounded-2xl">
                    {whatsappPhone ? '🎉 تم إرسال الإشعار بنجاح! يمكنك الآن إنهاء الطلب والعودة للمتجر.' : '🎉 وصل طلبك للفرع، وتقدر تتابع حالته من «طلباتي».'}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* 2. Invoice Card Preview */}
          <div className="bg-slate-50 rounded-2xl p-5 text-right border border-slate-200/80 space-y-4">
            <div className="flex justify-between items-center border-b pb-2">
              <span className="font-bold text-slate-800 text-sm sm:text-base">🧾 تفاصيل الفاتورة</span>
              <span className="font-mono text-[10px] bg-slate-200/60 text-slate-700 px-2.5 py-1 rounded-full font-bold">
                رقم الطلب: #{lastOrderDetails.orderNumber}
              </span>
            </div>
            
            <div className="space-y-1.5 text-xs sm:text-sm text-slate-600">
              <p>👤 <strong>العميل:</strong> {user?.name}</p>
              <p>📞 <strong>الهاتف:</strong> <span dir="ltr">{lastOrderDetails.phone}</span></p>
              <p>📍 <strong>العنوان:</strong> {lastOrderDetails.address}</p>
              <p>💳 <strong>طريقة الدفع:</strong> {lastOrderDetails.paymentMethod === 'bank' ? 'تحويل بنكي 🏦' : 'الدفع عند الاستلام 💵'}</p>
            </div>

            <div className="border-t pt-3 space-y-2">
              {lastOrderDetails.items.map((it, idx) => (
                <div key={idx} className="flex justify-between text-xs sm:text-sm text-slate-700">
                  <span>{it.gift ? '🎁 ' : ''}{it.quantity}x {it.name} {it.selectedSize ? `(${it.selectedSize})` : ''}</span>
                  <span className="font-semibold">{it.gift ? 'هدية' : `${formatMoney(it.price * it.quantity)} ج.س`}</span>
                </div>
              ))}
            </div>

            <div className="border-t border-dashed pt-3 space-y-1 text-xs sm:text-sm">
              <div className="flex justify-between text-slate-500">
                <span>المجموع الفرعي:</span>
                <span>{formatMoney(lastOrderDetails.totalAmount)} ج.س</span>
              </div>
              {Number(lastOrderDetails.discount) > 0 && (
                <div className="flex justify-between text-rose-600">
                  <span>خصم العرض:</span>
                  <span>-{formatMoney(lastOrderDetails.discount)} ج.س</span>
                </div>
              )}
              <div className="flex justify-between text-slate-500">
                <span>تكلفة التوصيل:</span>
                <span>{formatMoney(lastOrderDetails.deliveryFee)} ج.س</span>
              </div>
              <div className="flex justify-between text-slate-900 font-black text-xs sm:text-sm border-t pt-2.5 mt-1.5">
                <span>الإجمالي الكلي:</span>
                <span className="text-emerald-700 text-sm sm:text-base">{formatMoney(lastOrderDetails.grandTotal)} ج.س</span>
              </div>
            </div>
          </div>

          {/* 3. Action Buttons */}
          <div className="space-y-3">
            {/* If pending, no buttons allowed to close */}
            {isPending && (
              <div className="flex items-center justify-center gap-2.5 p-4 bg-amber-50/50 border border-amber-100 rounded-2xl text-amber-700 text-xs sm:text-sm font-bold">
                <div className="w-4 h-4 border-2 border-amber-700 border-t-transparent rounded-full animate-spin"></div>
                <span>يرجى الانتظار، في انتظار رد الإدارة...</span>
              </div>
            )}

            {/* If rejected, allow closing to cart/home */}
            {isRejected && (
              <button
                onClick={() => {
                  setOrderSuccess(false);
                  setInsertedOrderId(null);
                  setOrderStatus('قيد الانتظار');
                }}
                className="w-full bg-slate-800 hover:bg-slate-900 text-white font-bold py-3.5 px-4 rounded-2xl transition duration-200 text-sm cursor-pointer shadow-sm"
              >
                العودة للمتجر وإعادة المحاولة 🏪
              </button>
            )}

            {/* If accepted, enforce WhatsApp click */}
            {isAccepted && (
              <>
                {!whatsappSent && whatsappPhone ? (
                  <button
                    onClick={() => {
                      shareViaWhatsApp();
                      setWhatsappSent(true);
                    }}
                    className="w-full bg-[#25D366] hover:bg-[#20ba56] text-white font-black py-3.5 px-4 rounded-2xl shadow-md transition duration-200 flex items-center justify-center gap-2 text-sm cursor-pointer"
                  >
                    <span>💬</span> إرسال الفاتورة للواتساب وتأكيد الشحن
                  </button>
                ) : (
                  <button
                    onClick={() => {
                      setOrderSuccess(false);
                      setInsertedOrderId(null);
                      setOrderStatus('قيد الانتظار');
                      setWhatsappSent(false);
                      navigate('/orders'); // redirect to orders history
                    }}
                    className="w-full bg-slate-800 hover:bg-slate-900 text-white font-bold py-3.5 px-4 rounded-2xl transition duration-200 text-sm cursor-pointer shadow-sm animate-pulse"
                  >
                    إتمام وإنهاء الطلب والعودة للمتجر 🍉
                  </button>
                )}
              </>
            )}
          </div>

        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-6 pb-8 lg:pb-6 grid grid-cols-1 lg:grid-cols-3 gap-8">
      {/* Title */}
      <div className="lg:col-span-3">
        <h1 className="text-3xl font-extrabold text-[#1B130D] border-b border-[#F0E1CC] pb-4 flex items-center gap-2">
          <span>🛒</span> عربة التسوق
        </h1>
      </div>

      {cartItems.length === 0 ? (
        <div className="lg:col-span-3 text-center py-16 bg-[#FFF7EC] rounded-2xl shadow border border-[#F0E1CC] space-y-6">
          <span className="text-6xl block">🛍️</span>
          <h2 className="text-2xl font-bold text-[#1B130D]">عربة التسوق فارغة حالياً</h2>
          <p className="text-[#6B5C4F]">تصفح القائمة وأضف بعض الفواكه الطازجة والعصائر اللذيذة!</p>
          <Link
            to="/"
            className="inline-block bg-[#F3760C] hover:bg-[#C95A06] text-white font-bold px-8 py-3 rounded-xl shadow-md transition duration-200"
          >
            تصفح القائمة 🍉
          </Link>
        </div>
      ) : (
        <>
          {/* Cart Items List */}
          <div className="lg:col-span-2 space-y-4">
            {cartNote && (
              <div className="bg-amber-50 border border-amber-200 text-amber-900 text-sm font-bold rounded-2xl p-3 flex items-start justify-between gap-2">
                <span>{cartNote}</span>
                <button type="button" onClick={() => setCartNote('')} className="text-amber-700">✕</button>
              </div>
            )}
            {cartItems.map((item) => (
              <div
                key={item.cartKey}
                className="bg-[#FFF7EC] p-4 rounded-2xl shadow-sm border border-[#F0E1CC] flex flex-col sm:flex-row items-center justify-between gap-4 hover:shadow-md transition-all duration-200"
              >
                <div className="flex items-center gap-4 w-full sm:w-auto">
                  <img
                    src={item.image || 'https://images.unsplash.com/photo-1619566636858-adf3ef46400b?w=200'}
                    alt={item.name}
                    className="w-20 h-20 object-cover rounded-xl border border-[#F0E1CC] flex-shrink-0"
                  />
                  <div>
                    <h3 className="font-bold text-[#1B130D] text-lg flex items-center gap-2">
                      <span>{item.name}</span>
                      {item.selectedSize && (
                        <span className="text-xs bg-[#FDE9D3] text-[#C95A06] px-2 py-0.5 rounded-full font-bold border border-[#FBBB82]">
                          {item.selectedSize}
                        </span>
                      )}
                    </h3>
                    <p className="text-[#6B5C4F] text-sm mt-1">{formatMoney(item.price)} ج.س</p>
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-6 w-full sm:w-auto">
                  {/* Quantity Controls */}
                  <div className="flex items-center border border-[#F0E1CC] rounded-lg overflow-hidden bg-[#FBF1E4]">
                    <button
                      onClick={() => updateQuantity(item.cartKey, Math.max(1, item.quantity - 1))}
                      className="px-4 py-2 font-bold text-[#6B5C4F] hover:bg-[#F0E1CC] transition-colors"
                    >
                      -
                    </button>
                    <span className="px-4 font-bold text-[#1B130D]">{item.quantity}</span>
                    <button
                      onClick={() => updateQuantity(item.cartKey, item.quantity + 1)}
                      className="px-4 py-2 font-bold text-[#6B5C4F] hover:bg-[#F0E1CC] transition-colors"
                    >
                      +
                    </button>
                  </div>

                  {/* Item Total */}
                  <span className="font-extrabold text-[#C95A06] min-w-[70px] text-left">
                    {formatMoney(item.price * item.quantity)} ج.س
                  </span>

                  {/* Remove Button */}
                  <button
                    onClick={() => removeFromCart(item.cartKey)}
                    className="text-rose-500 hover:text-rose-700 hover:bg-rose-50 p-2 rounded-full transition-colors"
                    title="حذف"
                  >
                    🗑️
                  </button>
                </div>
              </div>
            ))}
            {giftLines.map((g, idx) => (
              <div key={`gift-${idx}`} className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-center justify-between gap-3">
                <span className="font-bold text-emerald-900 text-sm">🎁 {g.name}{g.selectedSize ? ` (${g.selectedSize})` : ''} × {g.quantity}</span>
                <span className="text-xs font-black text-white bg-emerald-600 rounded-full px-3 py-1">هدية</span>
              </div>
            ))}
          </div>

          {/* Checkout & Summary Sidebar */}
          <div className="space-y-6">
            {/* Order Summary */}
            <div className="bg-[#FFF7EC] p-6 rounded-2xl shadow-sm border border-[#F0E1CC] space-y-4">
              <h2 className="text-xl font-bold text-[#1B130D] border-b border-[#F0E1CC] pb-3">تفاصيل الحساب</h2>
              <div className="flex justify-between text-[#6B5C4F]">
                <span>المجموع الفرعي:</span>
                <span className="font-semibold">{formatMoney(shownSubtotal)} ج.س</span>
              </div>
              {shownDiscount > 0 && (
                <div className="flex justify-between text-rose-700 font-bold gap-2">
                  <span className="min-w-0">خصم العروض{appliedOffers.length ? ` (${appliedOffers.map(o => o.title).join('، ')})` : ''}:</span>
                  <span className="font-semibold shrink-0">-{formatMoney(shownDiscount)} ج.س</span>
                </div>
              )}
              {shownDiscount === 0 && appliedOffers.length > 0 && (
                <div className="text-emerald-700 font-bold text-sm">🎁 {appliedOffers.map(o => o.title).join('، ')}</div>
              )}
              <div className="flex justify-between items-center text-[#6B5C4F]">
                <span className="flex items-center gap-1.5">
                  تكلفة التوصيل:
                  {(quote ? appliedOffers.some(o => o.id === 'campaign') && campaign?.campaign_free_delivery : (isCampaignActive && campaign.campaign_free_delivery)) ? (
                    <span className="bg-emerald-500 text-white text-[9px] px-2 py-0.5 rounded-full font-black">
                      🆓 عرض التوصيل المجاني!
                    </span>
                  ) : (
                    <>
                      {userOrderCount === 0 && (
                        <span className="bg-emerald-500 text-white text-[9px] px-2 py-0.5 rounded-full font-black">
                          🆓 أول طلب مجاني!
                        </span>
                      )}
                      {userOrderCount === 1 && (
                        <span className="bg-orange-500 text-white text-[9px] px-2 py-0.5 rounded-full font-black">
                          🔥 ثاني طلب 50%-
                        </span>
                      )}
                    </>
                  )}
                </span>
                <span className="font-semibold flex items-center gap-1">
                  {shownFee < baseDeliveryFee && (
                    <span className="text-[#9C7A5A] line-through text-xs font-normal">
                      {formatMoney(baseDeliveryFee)} ج.س
                    </span>
                  )}
                  <span className={shownFee === 0 ? "text-emerald-600 font-bold" : ""}>
                    {formatMoney(shownFee)} ج.س
                  </span>
                </span>
              </div>
              <div className="flex justify-between text-[#1B130D] font-extrabold text-lg border-t border-[#F0E1CC] pt-3">
                <span>الإجمالي الكلي:</span>
                <span className="text-[#C95A06]">{formatMoney(shownTotal)} ج.س</span>
              </div>
              {totalSaving > 0 && (
                <div className="bg-emerald-600 text-white text-center font-black rounded-xl py-2 text-sm">
                  🎉 وفّرت {formatMoney(totalSaving)} ج.س
                </div>
              )}
            </div>

            {/* Checkout Form */}
            <div className="bg-[#FFF7EC] p-6 rounded-2xl shadow-sm border border-[#F0E1CC] space-y-4">
              <h2 className="text-xl font-bold text-[#1B130D] border-b border-[#F0E1CC] pb-3">بيانات الشحن والتوصيل</h2>
              
              {error && (
                <div className="bg-rose-50 border-r-4 border-rose-500 text-rose-700 p-3 rounded-lg text-sm" id="cart-error-alert">
                  {error}
                </div>
              )}

              {!acceptingOrders ? (
                <div className="bg-rose-50 border border-rose-200 text-rose-800 p-4 rounded-xl text-center space-y-2 font-semibold">
                  <span className="text-2xl block">🚫</span>
                  <p className="text-sm">نعتذر منك، استقبال الطلبات مغلق حالياً.</p>
                  <p className="text-xs text-rose-600">{branchHoursLine(branch) || 'يرجى الانتظار لحين إعادة التفعيل من قِبل الإدارة.'}</p>
                </div>
              ) : user ? (
                <form onSubmit={handleCheckout} className="space-y-5">
                  {/* Which branch gets this order (and the transfer) */}
                  <BranchBar style={{ padding: 0, maxWidth: 'none' }} />
                  <div>
                    <label className="block text-[#6B5C4F] text-sm font-semibold mb-1">رقم الهاتف</label>
                    <input
                      id="checkout-phone"
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="0912345678"
                      dir="ltr"
                      className="w-full px-4 py-2 bg-white border border-[#F0E1CC] rounded-xl focus:ring-2 focus:ring-[#F3760C] focus:outline-none transition"
                    />
                  </div>
                  <div>
                    <label className="block text-[#6B5C4F] text-sm font-semibold mb-1">العنوان بالتفصيل</label>
                    <textarea
                      id="checkout-address"
                      required
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="اسم الشارع، رقم العمارة، الشقة..."
                      rows="2"
                      className="w-full px-4 py-2 bg-white border border-[#F0E1CC] rounded-xl focus:ring-2 focus:ring-[#F3760C] focus:outline-none transition"
                    />
                    {/* Optional: the phone's location, so the driver finds the place */}
                    {deliveryLocation ? (
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
                        <span className="text-xs font-bold text-emerald-800">✅ تم إرفاق موقعك الحالي مع الطلب</span>
                        <button type="button" onClick={() => setDeliveryLocation(null)} className="text-xs font-bold text-rose-600">إزالة</button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={handleSendLocation}
                        disabled={locating}
                        className="mt-2 w-full bg-[#FBF1E4] hover:bg-[#F0E1CC] border border-[#F0E1CC] text-[#C95A06] font-bold text-sm py-2 rounded-xl transition"
                      >
                        {locating ? 'جاري تحديد موقعك...' : '📍 أرسل موقعي الحالي (اختياري)'}
                      </button>
                    )}
                    {locationNote && <p className="mt-1 text-xs font-bold text-rose-600">{locationNote}</p>}
                    <p className="mt-1 text-[11px] text-[#9C7A5A]">موقعك بيوصل لفرعك بس عشان السايق يلقى المكان.</p>
                  </div>

                  {/* Payment Method Selector */}
                  <div className="space-y-2">
                    <label className="block text-[#6B5C4F] text-sm font-semibold">💳 طريقة الدفع</label>
                    <div className={`grid ${bankAccount ? 'grid-cols-2' : 'grid-cols-1'} gap-3`}>
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('cash')}
                        className={`py-3 px-4 rounded-xl font-bold text-sm border-2 transition-all flex flex-col items-center gap-1 ${
                          paymentMethod === 'cash'
                            ? 'bg-[#FDE9D3] border-[#F3760C] text-[#C95A06]'
                            : 'bg-white border-[#F0E1CC] text-[#6B5C4F] hover:border-[#FBBB82]'
                        }`}
                      >
                        <span className="text-lg">💵</span>
                        <span>الدفع عند الاستلام</span>
                      </button>
                      {bankAccount && (<button
                        type="button"
                        onClick={() => setPaymentMethod('bank')}
                        className={`py-3 px-4 rounded-xl font-bold text-sm border-2 transition-all flex flex-col items-center gap-1 ${
                          paymentMethod === 'bank'
                            ? 'bg-[#FDE9D3] border-[#F3760C] text-[#C95A06]'
                            : 'bg-white border-[#F0E1CC] text-[#6B5C4F] hover:border-[#FBBB82]'
                        }`}
                      >
                        <span className="text-lg">🏦</span>
                        <span>تحويل بنكي</span>
                      </button>)}
                    </div>
                  </div>

                  {/* Bank Details & Receipt File Upload */}
                  {paymentMethod === 'bank' && (
                    <div className="p-4 bg-[#FBF1E4] rounded-2xl border border-[#F0E1CC] space-y-3">
                      <div className="text-xs text-[#6B5C4F] space-y-1 text-right">
                        <p className="font-bold text-[#6B5C4F]">حوّل لحساب {branchTitle(branch?.name)}:</p>
                        <p>🏦 البنك: <span className="font-bold">{bankName || 'غير محدد'}</span></p>
                        <p>💳 رقم الحساب: <span className="font-mono font-bold">{bankAccount || 'غير محدد'}</span></p>
                        <p>👤 اسم صاحب الحساب: <span className="font-bold">{bankHolderName || 'غير محدد'}</span></p>
                      </div>
                      
                      <div className="space-y-1">
                        <label className="block text-xs font-bold text-rose-700">📸 إرفاق صورة إشعار التحويل (إجباري):</label>
                        <input
                          type="file"
                          accept="image/*"
                          required
                          onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
                          className="w-full text-xs text-[#6B5C4F] file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-[#FDE9D3] file:text-[#C95A06] hover:file:bg-[#FBDDBE]"
                        />
                      </div>
                    </div>
                  )}

                  <button
                    id="checkout-submit"
                    type="submit"
                    disabled={loading}
                    className={`w-full py-3 px-4 rounded-xl text-white font-bold text-lg shadow hover:shadow-md transition duration-200 ${
                      loading ? 'bg-[#FBBB82] cursor-not-allowed' : 'bg-[#F3760C] hover:bg-[#C95A06]'
                    }`}
                  >
                    {loading 
                      ? (uploadingReceipt ? 'جاري رفع إشعار التحويل...' : 'جاري إرسال الطلب...') 
                      : `تأكيد الطلب من ${branchTitle(branch?.name)} 🚚`}
                  </button>
                </form>
              ) : (
                <div className="text-center py-4 space-y-3">
                  <p className="text-[#6B5C4F] text-sm">يجب تسجيل الدخول لإتمام عملية الشراء</p>
                  <Link
                    to="/login"
                    className="block w-full bg-[#1B130D] hover:bg-[#3A2A1E] text-white font-bold py-3 rounded-xl text-center shadow transition duration-200"
                  >
                    تسجيل الدخول الآن
                  </Link>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
