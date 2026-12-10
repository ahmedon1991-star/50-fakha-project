import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import MemberDashboard from './MemberDashboard';
import { supabase } from '../supabaseClient';

const mockUser = { id: 'u1', name: 'أحمد', email: 'a@b.com', phone: '+249912345678', birthdate: '', gender: '' };
jest.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: mockUser, logout: jest.fn() }) }));
jest.mock('../context/CartContext', () => ({ useCart: () => ({ syncToBranch: () => [] }) }));

const mockEq = jest.fn();
const mockUpdate = jest.fn();
jest.mock('../supabaseClient', () => ({
  supabase: { rpc: jest.fn(), from: jest.fn(), auth: { updateUser: jest.fn() } },
}));

let container;
beforeEach(async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  // CRA resets mock implementations before every test, so set them here
  mockEq.mockResolvedValue({ error: null });
  mockUpdate.mockImplementation(() => ({ eq: mockEq }));
  supabase.from.mockImplementation(() => ({ update: mockUpdate }));
  supabase.auth.updateUser.mockResolvedValue({ error: null });
  container = document.createElement('div');
  document.body.appendChild(container);
  await act(async () => {
    createRoot(container).render(<MemoryRouter><MemberDashboard /></MemoryRouter>);
  });
  const edit = [...container.querySelectorAll('button')].find(b => b.textContent.includes('تعديل ملفي الشخصي'));
  await act(async () => { edit.click(); });
});
afterEach(() => container.remove());

const phoneForm = () => [...container.querySelectorAll('form')].find(f => f.textContent.includes('رقم الهاتف الجديد'));
async function submitPhone(value) {
  const input = phoneForm().querySelector('input[type="tel"]');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => {
    phoneForm().dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
}

test('saves a new number without an SMS code and says so next to the form', async () => {
  supabase.rpc.mockResolvedValue({ data: false, error: null });
  await submitPhone('٠٩٩٨٧٦٥٤٣٢');
  expect(supabase.rpc).toHaveBeenCalledWith('phone_exists', { p_phone: '+249998765432' });
  expect(mockUpdate).toHaveBeenCalledWith({ phone: '+249998765432' });
  expect(mockEq).toHaveBeenCalledWith('id', 'u1');
  expect(supabase.auth.updateUser).toHaveBeenCalledWith({ data: { phone: '+249998765432' } });
  expect(phoneForm().parentElement.textContent).toContain('تم تحديث رقم الهاتف بنجاح');
});

test('refuses a number another account uses', async () => {
  supabase.rpc.mockResolvedValue({ data: true, error: null });
  await submitPhone('0998765432');
  expect(mockUpdate).not.toHaveBeenCalled();
  expect(phoneForm().parentElement.textContent).toContain('مسجل بالفعل لحساب آخر');
});

test('says when the number is the current one', async () => {
  await submitPhone('0912345678');
  expect(supabase.rpc).not.toHaveBeenCalled();
  expect(phoneForm().parentElement.textContent).toContain('هذا هو رقمك الحالي');
});
