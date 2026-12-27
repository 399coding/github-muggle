import type { DownloadMirrorId } from '../types';

export interface DownloadMirrorOption {
  id: DownloadMirrorId;
  name: string;
  prefix: string;
}

export const DOWNLOAD_MIRRORS: DownloadMirrorOption[] = [
  { id: 'ghfast', name: 'GHFast', prefix: 'https://ghfast.top/' },
  { id: 'ghproxy_com', name: 'GH-Proxy', prefix: 'https://gh-proxy.com/' },
  { id: 'ghproxy_net', name: 'GHProxy.net', prefix: 'https://ghproxy.net/' },
  { id: 'direct', name: 'GitHub Direct', prefix: '' },
  { id: 'custom', name: 'Custom', prefix: '' },
];

export function normalizePrefix(raw: string): string {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash || /[?#]/.test(raw)) return '';
    return u.href.replace(/\/+$/, '') + '/';
  } catch { return ''; }
}

export function applyDownloadMirror(
  originalUrl: string,
  mirrorId: DownloadMirrorId,
  customMirrorUrl?: string
): string {
  const cleanUrl = (originalUrl || '').trim();
  if (!cleanUrl || mirrorId === 'direct') return cleanUrl;

  try {
    const parsed = new URL(cleanUrl);
    if (parsed.origin !== 'https://github.com' || parsed.username || parsed.password || parsed.search || parsed.hash || !/^\/[^/]+\/[^/]+\/releases\/download\/[^/]+\/.+/.test(parsed.pathname)) {
      return cleanUrl;
    }
  } catch {
    return cleanUrl;
  }

  let prefix = '';
  if (mirrorId === 'custom') {
    prefix = normalizePrefix(customMirrorUrl || '');
  } else {
    const found = DOWNLOAD_MIRRORS.find((m) => m.id === mirrorId);
    prefix = normalizePrefix(found?.prefix || '');
  }

  if (!prefix) return cleanUrl;
  return `${prefix}${cleanUrl}`;
}
