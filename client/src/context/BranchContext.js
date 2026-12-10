import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabaseClient';
import { useAuth } from './AuthContext';

// The branch the customer orders from. Kept on this device, and on the
// account once signed in (an account's branch wins on a device that has
// none). With one open branch it is chosen without asking.
export const BRANCH_STORAGE_KEY = 'fakha_branch_id';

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

  const remember = (id) => {
    try {
      if (id) localStorage.setItem(BRANCH_STORAGE_KEY, id);
      else localStorage.removeItem(BRANCH_STORAGE_KEY);
    } catch {
      // private mode: the choice lasts for this visit only
    }
    setBranchIdState(id);
  };

  const loadBranches = useCallback(async () => {
    const { data, error } = await supabase
      .from('branches')
      .select('*')
      .eq('active', true)
      .order('sort_order', { ascending: true })
      .order('name', { ascending: true });
    if (!error && data) {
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
      remember(branches.length === 1 ? branches[0].id : null);
    } else if (!branchId && branches.length === 1) {
      remember(branches[0].id);
    }
  }, [loaded, branches]); // eslint-disable-line

  // Signing in: the device's choice goes to the account; a device with no
  // choice takes the account's branch.
  useEffect(() => {
    if (!user?.id || user.isAdmin || !loaded) return;
    const ids = branches.map((b) => b.id);
    if (branchId && branchId !== user.branchId) {
      supabase.from('profiles').update({ branch_id: branchId }).eq('id', user.id)
        .then(({ error }) => { if (error) console.warn('Could not save the branch:', error.message); });
    } else if (!branchId && user.branchId && ids.includes(user.branchId)) {
      remember(user.branchId);
    }
  }, [user?.id, loaded]); // eslint-disable-line

  const chooseBranch = useCallback(async (id) => {
    remember(id);
    // An admin's store branch and dashboard branch are one choice
    if (user?.isAdmin) {
      try { localStorage.setItem('admin_branch_view', id); } catch { /* private mode */ }
    }
    if (user?.id && !user.isAdmin) {
      const { error } = await supabase.from('profiles').update({ branch_id: id }).eq('id', user.id);
      if (error) console.warn('Could not save the branch:', error.message);
    }
  }, [user?.id, user?.isAdmin]);

  const branch = useMemo(() => branches.find((b) => b.id === branchId) || null, [branches, branchId]);

  const value = {
    branches,
    branch,
    branchId: branch ? branchId : null,
    loaded,
    needsChoice: loaded && !branch && branches.length > 1,
    chooseBranch,
    reloadBranches: loadBranches
  };

  return <BranchContext.Provider value={value}>{children}</BranchContext.Provider>;
}

export const useBranch = () => useContext(BranchContext) || {
  branches: [], branch: null, branchId: null, loaded: false, needsChoice: false,
  chooseBranch: async () => {}, reloadBranches: async () => []
};
