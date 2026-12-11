import { createContext, useState, useContext, useEffect, useRef } from 'react';
import { Capacitor } from '@capacitor/core';
import { supabase } from '../supabaseClient';
import { toEnglishDigits, toArabicDigits } from '../utils/digits';

const AuthContext = createContext();

const readCachedUser = () => {
  try {
    const cached = localStorage.getItem('cached_user');
    return cached ? JSON.parse(cached) : null;
  } catch (e) {
    return null;
  }
};

// A user built from the sign-in session alone, for when the profile can't be read
const fallbackUser = (sessionUser) => ({
  id: sessionUser.id,
  phone: sessionUser.phone || sessionUser.user_metadata?.phone || '',
  email: sessionUser.email,
  name: sessionUser.user_metadata?.name || 'عميلنا',
  isAdmin: false,
  birthdate: sessionUser.user_metadata?.birthdate || '',
  gender: sessionUser.user_metadata?.gender || '',
  mustChangePassword: !!sessionUser.user_metadata?.must_change_password
});

// Reads the user's profile. Returns null if it can't be read (no network, for example).
const fetchProfile = async (sessionUser) => {
  const { data, error } = await supabase
    .from('profiles')
    .select('name, is_admin, phone, branch_id')
    .eq('id', sessionUser.id)
    .single();

  if (error) {
    console.error('Error fetching profile:', error.message);
    return null;
  }

  return {
    id: sessionUser.id,
    phone: data?.phone || sessionUser.phone || sessionUser.user_metadata?.phone || '',
    email: sessionUser.email,
    name: data?.name || 'عميلنا',
    isAdmin: data?.is_admin || false,
    branchId: data?.branch_id || null,
    birthdate: sessionUser.user_metadata?.birthdate || '',
    gender: sessionUser.user_metadata?.gender || '',
    // Signed in with a temporary password from "forgot password"
    mustChangePassword: !!sessionUser.user_metadata?.must_change_password
  };
};

const sameUser = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export const AuthProvider = ({ children }) => {
  const [user, setUserState] = useState(readCachedUser);
  // true only while the first session loads and right after signing in.
  // Token refreshes and returning to the tab no longer show the loading
  // screen, which used to unmount every page and wipe open forms.
  const [loading, setLoading] = useState(true);
  const userRef = useRef(user);
  // The signed-in user id as Supabase Auth last reported it (null when signed out)
  const authUserIdRef = useRef(undefined);

  // Keeps the same user object when nothing changed, so pages that depend on
  // `user` don't reload their data or reset their forms.
  const applyUser = (next) => {
    const prev = userRef.current;
    const value = prev && next && sameUser(prev, next) ? prev : next;
    userRef.current = value;
    setUserState(value);
    if (value) localStorage.setItem('cached_user', JSON.stringify(value));
    else localStorage.removeItem('cached_user');
  };

  useEffect(() => {
    let active = true;

    const loadUser = async (sessionUser) => {
      const profile = await fetchProfile(sessionUser);
      // Signed out or switched account while the profile was loading
      if (!active || authUserIdRef.current !== sessionUser.id) return;
      if (profile) {
        applyUser(profile);
      } else if (userRef.current?.id !== sessionUser.id) {
        applyUser(fallbackUser(sessionUser));
      }
      // Otherwise keep the user we have: a network error must not take away
      // an admin's access.
    };

    // 1. Initial session
    const init = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      const sessionUser = session?.user;
      authUserIdRef.current = sessionUser?.id ?? null;
      if (sessionUser) {
        await loadUser(sessionUser);
      } else {
        applyUser(null);
      }
      if (active) setLoading(false);
    };
    init();

    // 2. Later changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') return; // handled by init()

      const sessionUser = session?.user;
      if (!sessionUser) {
        authUserIdRef.current = null;
        applyUser(null);
        setLoading(false);
        return;
      }

      // A refreshed token is the same user: nothing to reload
      if (event === 'TOKEN_REFRESHED') return;

      const isNewUser = authUserIdRef.current !== sessionUser.id;
      authUserIdRef.current = sessionUser.id;
      if (isNewUser) setLoading(true);

      // Supabase warns that calling it from inside this callback can hang the
      // app, so the profile is read right after the callback returns.
      setTimeout(async () => {
        await loadUser(sessionUser);
        if (active && isNewUser && authUserIdRef.current === sessionUser.id) {
          setLoading(false);
        }
      }, 0);
    });

    return () => {
      active = false;
      subscription?.unsubscribe();
    };
  }, []); // eslint-disable-line

  const login = async (email, password) => {
    // Passwords are saved with English digits. Accounts made before that may
    // hold Arabic digits, so on a wrong-password answer the other spellings
    // of the same password are tried too.
    const english = toEnglishDigits(password);
    const candidates = [...new Set([english, String(password ?? ''), toArabicDigits(english)])];
    let lastError = null;
    for (const candidate of candidates) {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: String(email ?? '').trim(),
        password: candidate,
      });
      if (!error) return data;
      lastError = error;
      if (error.code !== 'invalid_credentials' && error.message !== 'Invalid login credentials') break;
    }
    throw lastError;
  };

  const register = async (name, email, phone, password, branchId) => {
    const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
      email,
      password: toEnglishDigits(password),
      options: {
        // The branch chosen on this device becomes the account's branch
        data: { name, phone, branch_id: branchId || localStorage.getItem('fakha_branch_id') || undefined }
      }
    });
    if (signUpError) throw signUpError;

    return signUpData;
  };

  const verifyOtp = async (phone, token, name) => {
    const { data, error } = await supabase.auth.verifyOtp({
      phone,
      token,
      type: 'phone_change'
    });
    if (error) throw error;

    return data;
  };

  const logout = async () => {
    // Forget this phone's push token, so a signed-out phone stops receiving
    // notifications for the account (an admin's carry customers' phone numbers
    // and addresses). Signing in again saves the token again.
    const signedInId = authUserIdRef.current;
    if (signedInId && Capacitor.isNativePlatform()) {
      const { error: tokenErr } = await supabase
        .from('profiles')
        .update({ fcm_token: null })
        .eq('id', signedInId);
      if (tokenErr) console.warn('Could not clear the push token:', tokenErr.message);
    }

    const { error } = await supabase.auth.signOut();
    if (error) console.error('Error signing out:', error.message);
    authUserIdRef.current = null;
    applyUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, register, verifyOtp, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
