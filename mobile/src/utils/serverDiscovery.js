import { NativeModules, Platform } from 'react-native';

const DEFAULT_SERVER_PORT = 3000;
const REQUEST_TIMEOUT_MS = 700;
const CONCURRENCY = 32;

function normalizeServerUrl(url) {
  return String(url || '').trim().replace(/\/$/, '');
}

function isPrivateIpv4(ip) {
  return /^(10|172\.(1[6-9]|2\d|3[0-1])|192\.168)\./.test(ip);
}

function buildSubnetCandidates(ip) {
  const parts = String(ip || '').split('.');
  if (parts.length !== 4 || parts.some(part => !/^\d{1,3}$/.test(part))) return [];

  const nums = parts.map(Number);
  if (nums.some(num => num < 0 || num > 255)) return [];

  const prefix = nums.slice(0, 3).join('.');
  const candidates = [];
  for (let host = 1; host <= 254; host += 1) {
    candidates.push(`http://${prefix}.${host}:${DEFAULT_SERVER_PORT}`);
  }
  return candidates;
}

async function getLocalIpv4Addresses() {
  if (Platform.OS !== 'android' || !NativeModules.LanDiscovery?.getLocalIpAddresses) {
    return [];
  }

  try {
    const addresses = await NativeModules.LanDiscovery.getLocalIpAddresses();
    return (addresses || []).filter(isPrivateIpv4);
  } catch (err) {
    return [];
  }
}

async function fetchJson(url, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = typeof AbortController !== 'undefined'
    ? new AbortController()
    : null;
  const timeout = setTimeout(() => controller?.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      signal: controller?.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch (err) {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function verifySessionAtServer(serverUrl, sessionId) {
  const baseUrl = normalizeServerUrl(serverUrl);
  if (!baseUrl || !sessionId) return null;

  const data = await fetchJson(`${baseUrl}/api/sessions/${sessionId}`);
  if (!data || typeof data.exists !== 'boolean') return null;

  return {
    serverUrl: baseUrl,
    sessionInfo: data,
    exists: data.exists,
  };
}

export async function discoverServerForSession(sessionId, { onProgress } = {}) {
  const addresses = await getLocalIpv4Addresses();
  const candidates = new Set([
    ...addresses.flatMap(buildSubnetCandidates),
  ]);

  const candidateList = Array.from(candidates);
  let nextIndex = 0;
  let scanned = 0;
  let found = null;
  let reachableServerUrl = null;

  async function worker() {
    while (!found && nextIndex < candidateList.length) {
      const current = candidateList[nextIndex];
      nextIndex += 1;

      const result = await verifySessionAtServer(current, sessionId);
      scanned += 1;
      onProgress?.({ scanned, total: candidateList.length });

      if (result?.exists) {
        found = result;
        return;
      }

      if (result && !reachableServerUrl) {
        reachableServerUrl = result.serverUrl;
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, candidateList.length) }, worker)
  );

  return found || {
    serverUrl: null,
    sessionInfo: null,
    exists: false,
    reachableServerUrl,
  };
}
