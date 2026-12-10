import { useEffect, useState } from 'react';
import { supabase } from '../supabaseClient';

const cacheKey = (branchId) => `cached_offers_${branchId || 'none'}`;

// The branch's offers that are running now (the server checks the dates,
// the switch and the order limit). Cached so the menu shows them offline.
export default function useBranchOffers(branchId) {
  const [offers, setOffers] = useState(() => {
    try { return JSON.parse(localStorage.getItem(cacheKey(branchId)) || '[]'); } catch { return []; }
  });

  useEffect(() => {
    if (!branchId) { setOffers([]); return undefined; }
    let cancelled = false;
    try { setOffers(JSON.parse(localStorage.getItem(cacheKey(branchId)) || '[]')); } catch { setOffers([]); }
    supabase.rpc('branch_offers', { p_branch: branchId }).then(({ data, error }) => {
      if (cancelled || error || !Array.isArray(data)) return;
      setOffers(data);
      try { localStorage.setItem(cacheKey(branchId), JSON.stringify(data)); } catch { /* full */ }
    });
    return () => { cancelled = true; };
  }, [branchId]);

  return offers;
}
