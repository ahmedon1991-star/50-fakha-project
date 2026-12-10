import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { APK_DOWNLOAD_URL, IS_STORE_BUILD, LATEST_RELEASE_API, isNewerVersion } from '../utils/appRelease';

const CURRENT_VERSION = process.env.REACT_APP_APK_VERSION || '';
const DISMISS_KEY = 'updateBannerDismissed';

// Android app only: when a newer version is published, offer to download it.
// The APK is not on the Play Store, so without this customers keep an old
// version forever. "Later" hides the notice until the next version.
export default function UpdateBanner() {
  const [latestTag, setLatestTag] = useState(null);

  useEffect(() => {
    if (IS_STORE_BUILD || !Capacitor.isNativePlatform() || !CURRENT_VERSION) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(LATEST_RELEASE_API, { headers: { Accept: 'application/vnd.github+json' } });
        if (!res.ok) return;
        const { tag_name: tag } = await res.json();
        if (cancelled || !isNewerVersion(tag, CURRENT_VERSION)) return;
        if (localStorage.getItem(DISMISS_KEY) === tag) return;
        setLatestTag(tag);
      } catch (err) {
        // Offline or GitHub unreachable: try again next time the app opens
      }
    })();
    return () => { cancelled = true; };
  }, []);

  if (!latestTag) return null;

  return (
    <div
      dir="rtl"
      style={{
        background: '#1B130D', color: 'white',
        padding: '10px 14px', display: 'flex', alignItems: 'center', gap: '10px',
        fontFamily: "'Tajawal', sans-serif", fontSize: '13px',
      }}
    >
      <span style={{ fontSize: '18px' }}>📲</span>
      <span style={{ flex: 1, fontWeight: 700 }}>نسخة جديدة من التطبيق متاحة</span>
      <button
        onClick={() => { localStorage.setItem(DISMISS_KEY, latestTag); setLatestTag(null); }}
        style={{ background: 'transparent', color: '#C8A87A', border: 'none', fontWeight: 700, padding: '8px 4px', cursor: 'pointer' }}
      >
        لاحقاً
      </button>
      <a
        href={APK_DOWNLOAD_URL}
        target="_blank"
        rel="noopener noreferrer"
        style={{ background: '#F3760C', color: 'white', fontWeight: 800, padding: '8px 14px', borderRadius: '12px', textDecoration: 'none', whiteSpace: 'nowrap' }}
      >
        تحديث
      </a>
    </div>
  );
}
