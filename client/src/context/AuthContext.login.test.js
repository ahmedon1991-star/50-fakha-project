import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { AuthProvider, useAuth } from './AuthContext';
import { supabase } from '../supabaseClient';

jest.mock('../supabaseClient', () => ({
  supabase: {
    auth: {
      getSession: jest.fn(async () => ({ data: { session: null } })),
      onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe() {} } } })),
      signInWithPassword: jest.fn(),
    },
  },
}));

const BAD = { code: 'invalid_credentials', message: 'Invalid login credentials' };
let auth;
function Grab() { auth = useAuth(); return null; }

beforeAll(async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(document.createElement('div'));
  await act(async () => { root.render(<AuthProvider><Grab /></AuthProvider>); });
});
beforeEach(() => supabase.auth.signInWithPassword.mockReset());

const tried = () => supabase.auth.signInWithPassword.mock.calls.map((c) => c[0].password);

test('Arabic digits typed at login match a password saved with English digits', async () => {
  supabase.auth.signInWithPassword.mockImplementation(async ({ password }) =>
    password === 'pass123' ? { data: { user: { id: 'u' } }, error: null } : { data: {}, error: BAD });
  await expect(auth.login(' a@b.com ', 'pass١٢٣')).resolves.toEqual({ user: { id: 'u' } });
  expect(tried()).toEqual(['pass123']);
  expect(supabase.auth.signInWithPassword.mock.calls[0][0].email).toBe('a@b.com');
});

test('an older password saved with Arabic digits still works with English digits typed', async () => {
  supabase.auth.signInWithPassword.mockImplementation(async ({ password }) =>
    password === 'pass١٢٣' ? { data: { user: { id: 'u' } }, error: null } : { data: {}, error: BAD });
  await expect(auth.login('a@b.com', 'pass123')).resolves.toEqual({ user: { id: 'u' } });
  expect(tried()).toEqual(['pass123', 'pass١٢٣']);
});

test('a wrong password without digits is tried once', async () => {
  supabase.auth.signInWithPassword.mockResolvedValue({ data: {}, error: BAD });
  await expect(auth.login('a@b.com', 'wrong')).rejects.toBe(BAD);
  expect(tried()).toEqual(['wrong']);
});

test('other errors stop at once', async () => {
  const other = { code: 'over_request_rate_limit', message: 'rate limit' };
  supabase.auth.signInWithPassword.mockResolvedValue({ data: {}, error: other });
  await expect(auth.login('a@b.com', 'x١')).rejects.toBe(other);
  expect(tried()).toEqual(['x1']);
});
