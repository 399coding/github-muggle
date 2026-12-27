import type { CPUArch, OSPlatform, UserEnvironment } from '../types';

interface NavigatorUAData {
  platform?: string;
  getHighEntropyValues?: (hints: string[]) => Promise<{
    architecture?: string;
    bitness?: string;
    platform?: string;
  }>;
}

export async function detectUserEnvironment(): Promise<UserEnvironment> {
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  if (!nav) return { os: 'unknown', arch: 'unknown' };

  const ua = (nav.userAgent || '').toLowerCase();
  const uaData = (nav as Navigator & { userAgentData?: NavigatorUAData }).userAgentData;

  let os: OSPlatform = 'unknown';
  let arch: CPUArch = 'unknown';

  // Primary OS detection
  const platformHint = (uaData?.platform || nav.platform || '').toLowerCase();
  if (/android/.test(ua)) {
    os = 'android';
  } else if (/iphone|ipad|ipod/.test(ua)) {
    os = 'ios';
  } else if (/win/.test(platformHint) || /windows/.test(ua)) {
    os = 'windows';
  } else if (/mac/.test(platformHint) || /macintosh|mac os x/.test(ua)) {
    os = 'macos';
  } else if (/linux|x11/.test(platformHint) || /linux/.test(ua)) {
    os = 'linux';
  }

  // High-entropy CPU architecture detection (Chrome / Chromium)
  try {
    if (uaData?.getHighEntropyValues) {
      const entropy = await uaData.getHighEntropyValues(['architecture', 'bitness', 'platform']);
      const eArch = (entropy.architecture || '').toLowerCase();
      const bitness = entropy.bitness || '';
      if (eArch.includes('arm')) {
        arch = bitness === '32' ? 'unknown' : 'arm64';
      } else if (eArch.includes('x86')) {
        arch = bitness === '32' ? 'x86' : bitness === '64' ? 'x64' : 'unknown';
      }
    }
  } catch {
    // Fall back to UA string inspection
  }

  // Fallback arch inference
  if (arch === 'unknown') {
    if (/arm64|aarch64/.test(ua)) {
      arch = 'arm64';
    } else if (/wow64|win64|x86_64|x64|amd64/.test(ua)) {
      arch = 'x64';
    } else if (/win32|i686|i386/.test(ua)) {
      arch = 'x86';
    }
  }

  return { os, arch };
}

export function formatArchLabel(env: UserEnvironment): string {
  if (env.os === 'macos') {
    if (env.arch === 'arm64') return 'Apple Silicon';
    if (env.arch === 'x64') return 'Intel (x64)';
  }
  if (env.arch === 'x64') return 'x64';
  if (env.arch === 'arm64') return 'ARM64';
  if (env.arch === 'x86') return '32-bit';
  return '';
}
