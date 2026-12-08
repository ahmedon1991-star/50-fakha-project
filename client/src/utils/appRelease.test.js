import { parseAppVersion, isNewerVersion } from './appRelease';

test('reads versions from release tags', () => {
  expect(parseAppVersion('apk-v1.1.17')).toEqual([1, 1, 17]);
  expect(parseAppVersion('1.1.5')).toEqual([1, 1, 5]);
  expect(parseAppVersion('')).toBeNull();
  expect(parseAppVersion(undefined)).toBeNull();
});

test('compares versions as numbers', () => {
  expect(isNewerVersion('apk-v1.1.18', '1.1.17')).toBe(true);
  expect(isNewerVersion('apk-v1.1.100', '1.1.99')).toBe(true);
  expect(isNewerVersion('apk-v1.1.17', '1.1.17')).toBe(false);
  expect(isNewerVersion('apk-v1.1.16', '1.1.17')).toBe(false);
  expect(isNewerVersion('apk-v2.0.0', '1.9.9')).toBe(true);
  expect(isNewerVersion('apk-v1.1.18', '')).toBe(false);
  expect(isNewerVersion('nonsense', '1.1.1')).toBe(false);
});
