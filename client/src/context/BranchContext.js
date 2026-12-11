import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabaseClient';
import { useAuth } from './AuthContext';

// The branch the customer orders from. Kept on this device, and on the
// account once signed in (an account's branch wins on a device that has
// none). With one open branch it is chosen without asking, except when the
// customer's own branch was stopped: then they are told and choose
// themselves, so nobody orders from (or pays) another branch unawares.
export const BRANCH_STORAGE_KEY = 'fakha_branch_id';
const BRANCH_NAME_KEY = 'fakha_branch_name';
// '1' when the only branch was picked for the customer, not by them
const BRANCH_AUTO_KEY = 'fakha_branch_auto';
// The stopped branch's name, kept until the customer chooses
const BRANCH_STOPPED_KEY = 'fakha_branch_stopped';
// Shown when the stopped branch's name is unknown
export const STOPPED_UNKNOWN = 'فرعك';
const readKey = (key) => { try { return localStorage.getItem(key); } catch { return null; } };

const BranchContext = createContext(null);

function readStoredBranch() {
  try {
    return localStorage.getItem(BRANCH_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

export function BranchProvider({ children }) {
  const { user } = useAuth();
  const [branches, setBranches] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('cached_branches') || '[]');
    } catch {
      return [];
    }
  });
  const [loaded, setLoaded] = useState(false);
  const [branchId, setBranchIdState] = useState(readStoredBranch);
  // The name of the customer's branch after it was stopped, until they choose
  const [stoppedBranch, setStoppedBranchState] = useState(() => readKey(BRANCH_STOPPED_KEY));
  const setStoppedBranch = (name) => {
    try {
      if (name) localStorage.setItem(BRANCH_STOPPED_KEY, name);
      else localStorage.removeItem(BRANCH_STOPPED_KEY);
    } catch { /* private mode */ }
    setStoppedBranchState(name);
  };

  const remember = (id, name, auto = false) => {
    try {
      if (id) localStorage.setItem(BRANCH_STORAGE_KEY, id);
      else localStorage.removeItem(BRANCH_STORAGE_KEY);
      if (id && name) localStorage.setItem(BRANCH_NAME_KEY, name);
      else if (!id) localStorage.removeItem(BRANCH_NAME_KEY);
      if (id && auto) localStorage.setItem(BRANCH_AUTO_KEY, '1');
      else localStorage.removeItem(BRANCH_AUTO_KEY);
    } catch {
      // private mode: the choice lasts for this visit only
    }
    setBranchIdState(id);
  };

  // The customer's branch is no longer offered: forget it and ask
  const markStopped = (id) => {
    let name = '';
    try {
      const cached = JSON.parse(localStorage.getItem('cached_branches') || '[]');
      name = cached.find((b) => b.id === id)?.name
        || (localStorage.getItem(BRANCH_STORAGE_KEY) === id ? localStorage.getItem(BRANCH_NAME_KEY) : '')
        || '';
    } catch { /* nothing cached */ }
    remember(null);
    setStoppedBranch(name || STOPPED_UNKNOWN);
    if (!name) {
      // Not on this device: ask for the name (shown as "فرعك" if it can't be read)
      supabase.from('branches').select('name').eq('id', id).maybeSingle()
        .then(({ data }) => { if (data?.name) setStoppedBranch(data.name); });
    }
  };

  const loadBranches = useCallback(async () => {
    const { data, error } = await supabase
      .from('branches')
      .select('*')
      .eq('active', true)
      .order('sort_order', { ascending: true })
      .order('name', { ascending: true });
    if (!error && data) {
      // The device's branch is no longer offered: note its name before the
      // cached list is replaced
      try {
        const stored = localStorage.getItem(BRANCH_STORAGE_KEY);
        if (stored && !data.some((b) => b.id === stored) && !localStorage.getItem(BRANCH_NAME_KEY)) {
          const old = JSON.parse(localStorage.getItem('cached_branches') || '[]').find((b) => b.id === stored);
          if (old?.name) localStorage.setItem(BRANCH_NAME_KEY, old.name);
        }
      } catch { /* private mode */ }
      setBranches(data);
      try { localStorage.setItem('cached_branches', JSON.stringify(data)); } catch { /* full */ }
    }
    setLoaded(true);
    return data || [];
  }, []);

  useEffect(() => { loadBranches(); }, [loadBranches]);

  // Opening/closing orders and settings changes show up without a reload
  useEffect(() => {
    const channel = supabase
      .channel('customer-branches')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'branches' }, () => loadBranches())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [loadBranches]);

  // A stopped branch is no longer offered; with one branch left it is chosen
  useEffect(() => {
    if (!loaded) return;
    const ids = branches.map((b) => b.id);
    if (branchId && !ids.includes(branchId)) {
      markStopped(branchId);
    } else if (!branchId && branches.length === 1 && !stoppedBranch) {
      remember(branches[0].id, branches[0].name, true);
    }
  }, [loaded, branches]); // eslint-disable-line

  // Signing in: the device's choice goes to the account; a device with no
  // choice takes the account's branch.
  useEffect(() => {
    if (!user?.id || user.isAdmin || !loaded) return;
    const ids = branches.map((b) => b.id);
    const accountStopped = user.branchId && !ids.includes(user.branchId);
    if (branchId && branchId !== user.branchId && !(accountStopped && readKey(BRANCH_AUTO_KEY) === '1')) {
      supabase.from('profiles').update({ branch_id: branchId }).eq('id', user.id)
        .then(({ error }) => { if (error) console.warn('Could not save the branch:', error.message); });
    } else if (!branchId && user.branchId && ids.includes(user.branchId)) {
      remember(user.branchId, branches.find((b) => b.id === user.branchId)?.name);
    } else if (user.branchId && !ids.includes(user.branchId) && (!branchId || readKey(BRANCH_AUTO_KEY) === '1')) {
      // The account's branch was stopped, and the customer hasn't chosen
      // another one on this device themselves
      markStopped(user.branchId);
    }
  }, [user?.id, loaded]); // eslint-disable-line

  const chooseBranch = useCallback(async (id) => {
    remember(id, branches.find((b) => b.id === id)?.name);
    setStoppedBranch(null);
    // An admin's store branch and dashboard branch are one choice
    if (user?.isAdmin) {
      try { localStorage.setItem('admin_branch_view', id); } catch { /* private mode */ }
    }
    if (user?.id && !user.isAdmin) {
      const { error } = await supabase.from('profiles').update({ branch_id: id }).eq('id', user.id);
      if (error) console.warn('Could not save the branch:', error.message);
    }
  }, [user?.id, user?.isAdmin, branches]);

  const branch = useMemo(() => branches.find((b) => b.id === branchId) || null, [branches, branchId]);

  const value = {
    branches,
    branch,
    branchId: branch ? branchId : null,
    loaded,
    needsChoice: loaded && !branch && (branches.length > 1 || (!!stoppedBranch && branches.length > 0)),
    stoppedBranch,
    chooseBranch,
    reloadBranches: loadBranches
  };

  return <BranchContext.Provider value={value}>{children}</BranchContext.Provider>;
}

export const useBranch = () => useContext(BranchContext) || {
  branches: [], branch: null, branchId: null, loaded: false, needsChoice: false,
  chooseBranch: async () => {}, reloadBranches: async () => []
};
