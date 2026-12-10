// The Play Store build (workflow android-play.yml) is updated by the store:
// it never offers the APK from GitHub.
export const IS_STORE_BUILD = process.env.REACT_APP_STORE_BUILD === '1';

// The Android app is published as GitHub Releases tagged apk-v1.1.<n>.
// The workflow writes the tag of the build into REACT_APP_APK_VERSION.
export const APK_DOWNLOAD_URL =
  'https://github.com/ahmedon1991-star/50-fakha-project/releases/latest/download/50-fakha.apk';
export const LATEST_RELEASE_API =
  'https://api.github.com/repos/ahmedon1991-star/50-fakha-project/releases/latest';

// "apk-v1.1.17" or "1.1.17" → [1, 1, 17]; anything else → null
export function parseAppVersion(text) {
  const m = String(text || '').match(/(\d+)\.(\d+)\.(\d+)/);
  return m ? m.slice(1).map(Number) : null;
}

export function isNewerVersion(latest, current) {
  const a = parseAppVersion(latest);
  const b = parseAppVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}
