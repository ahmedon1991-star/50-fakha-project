// Phone keyboards in Arabic type ٠١٢٣٤٥٦٧٨٩ (or the Persian ۰۱۲…), which look
// like 0123456789 but are different characters. Passwords and phone numbers
// are saved with English digits, so typed text is converted first.
export function toEnglishDigits(text) {
  return String(text ?? '').replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 0xf));
}

export function toArabicDigits(text) {
  return String(text ?? '').replace(/[0-9]/g, (d) => String.fromCharCode(0x0660 + Number(d)));
}
