import { supabase } from '../supabaseClient';

// Bank-transfer receipts live in the private "receipts" bucket, inside a folder
// named after the customer's user id. orders.transfer_receipt stores the file's
// path there (for example "<user id>/12345678_1733580000000.jpg"). Older orders
// stored a public link instead, which still works and is returned as it is.
export const RECEIPTS_BUCKET = 'receipts';

// How long a link stays valid: one hour for the admin screen, a week for the
// link sent to the store's WhatsApp.
export const RECEIPT_LINK_SCREEN_SECONDS = 60 * 60;
export const RECEIPT_LINK_WHATSAPP_SECONDS = 7 * 24 * 60 * 60;

export const isPrivateReceipt = (value) => !!value && !/^https?:\/\//i.test(value);

export async function uploadReceipt(userId, orderNumber, file) {
  const match = /\.([a-z0-9]+)$/i.exec(file.name || '');
  const ext = match ? match[1].toLowerCase() : 'jpg';
  const path = `${userId}/${orderNumber}_${Date.now()}.${ext}`;
  const { error } = await supabase.storage
    .from(RECEIPTS_BUCKET)
    .upload(path, file, { contentType: file.type || 'image/jpeg' });
  if (error) throw error;
  return path;
}

// Returns a link that opens the receipt, or '' if it cannot be made.
export async function getReceiptLink(value, expiresInSeconds = RECEIPT_LINK_SCREEN_SECONDS) {
  if (!value) return '';
  if (!isPrivateReceipt(value)) return value;
  const { data, error } = await supabase.storage
    .from(RECEIPTS_BUCKET)
    .createSignedUrl(value, expiresInSeconds);
  if (error) {
    console.warn('Could not create receipt link:', error.message);
    return '';
  }
  return data?.signedUrl || '';
}
