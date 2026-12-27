import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { Readable } from 'node:stream';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
  'instance-data',
  'grabify.link',
  'iplogger.org',
  '2no.co',
  'yip.su',
]);

const DANGEROUS_URL_EXTENSIONS = [
  '.exe',
  '.msi',
  '.bat',
  '.cmd',
  '.ps1',
  '.sh',
  '.vbs',
  '.scr',
  '.dll',
  '.apk',
  '.dmg',
  '.iso',
  '.jar',
  '.hta',
];

interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}

interface DnsCacheEntry {
  records: ResolvedAddress[];
  expiresAt: number;
}

const DNS_CACHE_TTL_MS = 45_000;
const DNS_CACHE_MAX_ENTRIES = 500;
const dnsCache = new Map<string, DnsCacheEntry>();

export function clearDnsCache(): void {
  dnsCache.clear();
}

export function getDnsCacheSize(): number {
  return dnsCache.size;
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && parts[2] === 100) return true;
  if (a === 203 && b === 0 && parts[2] === 113) return true;
  if (a >= 224) return true;
  return false;
}

function parseIpv6ToGroups(rawIp: string): number[] | null {
  const clean = rawIp.toLowerCase().split('%')[0].trim();
  if (!clean || !net.isIPv6(clean)) return null;

  // Handle IPv4-embedded suffix like ::ffff:127.0.0.1
  let working = clean;
  const lastColon = working.lastIndexOf(':');
  if (lastColon !== -1 && working.slice(lastColon + 1).includes('.')) {
    const v4Part = working.slice(lastColon + 1);
    if (!net.isIPv4(v4Part)) return null;
    const octets = v4Part.split('.').map(Number);
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    working = `${working.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const doubleColonParts = working.split('::');
  if (doubleColonParts.length > 2) return null;

  const parseSegment = (seg: string): number[] | null => {
    if (!seg) return [];
    const pieces = seg.split(':');
    const out: number[] = [];
    for (const piece of pieces) {
      if (!/^[0-9a-f]{1,4}$/.test(piece)) return null;
      out.push(parseInt(piece, 16));
    }
    return out;
  };

  if (doubleColonParts.length === 1) {
    const groups = parseSegment(doubleColonParts[0]);
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parseSegment(doubleColonParts[0]);
  const right = parseSegment(doubleColonParts[1]);
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

function groupsToIpv4(hi: number, lo: number): string {
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
}

function isPrivateOrReservedIpv6(ip: string): boolean {
  const groups = parseIpv6ToGroups(ip);
  if (!groups) return true;

  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups;

  // ::/128 (unspecified) and ::1/128 (loopback)
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0 && g6 === 0 && (g7 === 0 || g7 === 1)) {
    return true;
  }

  // ::ffff:0:0/96 (IPv4-mapped IPv6 — handles ::ffff:7f00:1, ::ffff:a9fe:a9fe, ::ffff:127.0.0.1, etc.)
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
    return isPrivateOrReservedIpv4(groupsToIpv4(g6, g7));
  }

  // ::ffff:0:0:0/96 (IPv4-translated)
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0xffff && g5 === 0) {
    return true;
  }

  // IPv4-compatible deprecated ::/96 (other than :: and ::1 already caught)
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
    return true;
  }

  // 64:ff9b::/96 (NAT64 well-known prefix) and 64:ff9b:1::/48 (NAT64 local-use)
  if (g0 === 0x0064 && g1 === 0xff9b && ((g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) || g2 === 1)) {
    return true;
  }

  // 100::/64 (discard-only)
  if (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) {
    return true;
  }

  // 2001:db8::/32 (documentation)
  if (g0 === 0x2001 && g1 === 0x0db8) {
    return true;
  }

  // 2001:0000::/32 (Teredo), 2001:10::/28 & 2001:20::/28 (ORCHID)
  if (g0 === 0x2001 && (g1 === 0x0000 || (g1 & 0xfff0) === 0x0010 || (g1 & 0xfff0) === 0x0020)) {
    return true;
  }

  // 2002::/16 (6to4 embeds IPv4 in g1:g2)
  if (g0 === 0x2002) {
    return isPrivateOrReservedIpv4(groupsToIpv4(g1, g2));
  }

  // fc00::/7 (Unique Local Addresses: fc00:: - fdff::)
  if ((g0 & 0xfe00) === 0xfc00) {
    return true;
  }

  // fe80::/10 (Link-Local: fe80:: - febf::) and fec0::/10 (deprecated Site-Local)
  if ((g0 & 0xffc0) === 0xfe80 || (g0 & 0xffc0) === 0xfec0) {
    return true;
  }

  // ff00::/8 (Multicast)
  if ((g0 & 0xff00) === 0xff00) {
    return true;
  }

  return false;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.trim();
  if (net.isIPv4(clean)) return isPrivateOrReservedIpv4(clean);
  if (net.isIPv6(clean)) return isPrivateOrReservedIpv6(clean);
  return true;
}

export interface AssertExternalUrlOptions {
  allowHttp?: boolean;
  skipDnsLookup?: boolean;
  hostValidator?: (hostname: string) => boolean;
}

async function resolvePublicDnsCached(hostname: string): Promise<ResolvedAddress[]> {
  const now = Date.now();
  const cached = dnsCache.get(hostname);
  if (cached && now < cached.expiresAt) {
    return cached.records;
  }

  let rawRecords: Array<{ address: string; family: number }>;
  try {
    rawRecords = await dns.lookup(hostname, { all: true });
  } catch {
    throw new Error(`Could not resolve public DNS for "${hostname}".`);
  }

  if (!rawRecords || rawRecords.length === 0) {
    throw new Error(`No DNS records found for "${hostname}".`);
  }

  const normalized: ResolvedAddress[] = [];
  for (const record of rawRecords) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error(`Hostname "${hostname}" resolved to restricted IP "${record.address}".`);
    }
    normalized.push({
      address: record.address,
      family: record.family === 6 ? 6 : 4,
    });
  }

  if (dnsCache.size >= DNS_CACHE_MAX_ENTRIES) {
    for (const [key, entry] of dnsCache) {
      if (now >= entry.expiresAt) dnsCache.delete(key);
    }
    while (dnsCache.size >= DNS_CACHE_MAX_ENTRIES) {
      const oldest = dnsCache.keys().next().value;
      if (oldest === undefined) break;
      dnsCache.delete(oldest);
    }
  }

  dnsCache.set(hostname, {
    records: normalized,
    expiresAt: now + DNS_CACHE_TTL_MS,
  });

  return normalized;
}

async function validateAndResolveExternalUrl(
  rawUrl: string,
  options: AssertExternalUrlOptions = {}
): Promise<{ parsed: URL; pinnedAddress?: ResolvedAddress }> {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    throw new Error('URL is empty or exceeds maximum length.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid URL format.');
  }

  const allowedProtocols = options.allowHttp === false ? ['https:'] : ['http:', 'https:'];
  if (!allowedProtocols.includes(parsed.protocol)) {
    throw new Error(`Disallowed URL scheme "${parsed.protocol}". Only public HTTP(S) URLs are allowed.`);
  }

  if (parsed.username || parsed.password) {
    throw new Error('URLs with embedded credentials are rejected.');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (!hostname) {
    throw new Error('URL must include a valid public hostname.');
  }

  if (options.hostValidator && !options.hostValidator(hostname)) {
    throw new Error(`Hostname "${hostname}" is not permitted by allowlist.`);
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.arpa') ||
    hostname.endsWith('.onion')
  ) {
    throw new Error(`Blocked internal, darknet, or tracking hostname "${hostname}".`);
  }

  if (hostname.includes('xn--')) {
    throw new Error(`Suspicious punycode/IDN hostname "${hostname}" was blocked for safety.`);
  }

  const lowerPath = parsed.pathname.toLowerCase();
  if (DANGEROUS_URL_EXTENSIONS.some((ext) => lowerPath.endsWith(ext))) {
    throw new Error('Direct links to executable or installer binaries are blocked.');
  }

  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    throw new Error(`Non-standard TCP port "${parsed.port}" is blocked for external URL requests.`);
  }

  const bareHost = hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname;
  if (net.isIP(bareHost)) {
    if (isPrivateOrReservedIp(bareHost)) {
      throw new Error(`Blocked private or reserved IP address "${bareHost}".`);
    }
    return {
      parsed,
      pinnedAddress: { address: bareHost, family: net.isIPv6(bareHost) ? 6 : 4 },
    };
  }

  if (!hostname.includes('.')) {
    throw new Error(`Single-label hostname "${hostname}" is not permitted for external fetches.`);
  }

  if (!options.skipDnsLookup) {
    const records = await resolvePublicDnsCached(hostname);
    return { parsed, pinnedAddress: records[0] };
  }

  return { parsed };
}

export async function assertSafeExternalUrl(
  rawUrl: string,
  options: AssertExternalUrlOptions = {}
): Promise<URL> {
  const { parsed } = await validateAndResolveExternalUrl(rawUrl, options);
  return parsed;
}

function headersInitToRecord(initHeaders?: HeadersInit): Record<string, string> {
  const out: Record<string, string> = {};
  if (!initHeaders) return out;
  const h = new Headers(initHeaders);
  h.forEach((value, key) => {
    out[key] = value;
  });
  return out;
}

async function bodyInitToBuffer(body?: BodyInit | null): Promise<Buffer | undefined> {
  if (body === undefined || body === null) return undefined;
  if (typeof body === 'string') return Buffer.from(body, 'utf8');
  if (Buffer.isBuffer(body)) return body;
  if (body instanceof Uint8Array) return Buffer.from(body.buffer, body.byteOffset, body.byteLength);
  if (body instanceof ArrayBuffer) return Buffer.from(body);
  if (body instanceof URLSearchParams) return Buffer.from(body.toString(), 'utf8');
  if (typeof Blob !== 'undefined' && body instanceof Blob) {
    return Buffer.from(await body.arrayBuffer());
  }
  return Buffer.from(String(body), 'utf8');
}

async function pinnedHttpRequest(
  parsed: URL,
  pinned: ResolvedAddress | undefined,
  init: RequestInit
): Promise<Response> {
  const isHttps = parsed.protocol === 'https:';
  const mod = isHttps ? https : http;
  const headers = headersInitToRecord(init.headers);
  const bodyBuf = await bodyInitToBuffer(init.body);
  if (bodyBuf && !Object.keys(headers).some((k) => k.toLowerCase() === 'content-length')) {
    headers['content-length'] = String(bodyBuf.byteLength);
  }
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '');
  if (!Object.keys(headers).some((k) => k.toLowerCase() === 'host')) {
    headers.host = parsed.host;
  }

  return new Promise<Response>((resolve, reject) => {
    const signal = init.signal;
    if (signal?.aborted) {
      reject(signal.reason instanceof Error ? signal.reason : new Error('Request aborted'));
      return;
    }

    const requestOptions: https.RequestOptions = {
      protocol: parsed.protocol,
      hostname,
      port: parsed.port ? Number(parsed.port) : isHttps ? 443 : 80,
      path: `${parsed.pathname}${parsed.search}`,
      method: (init.method || 'GET').toUpperCase(),
      headers,
      ...(isHttps ? { servername: net.isIP(hostname) ? undefined : hostname } : {}),
      ...(pinned
        ? {
            lookup: (
              _host: string,
              lookupOpts: { all?: boolean },
              cb: (err: NodeJS.ErrnoException | null, address: string | Array<{ address: string; family: number }>, family?: number) => void
            ) => {
              if (lookupOpts?.all) {
                cb(null, [{ address: pinned.address, family: pinned.family }]);
              } else {
                cb(null, pinned.address, pinned.family);
              }
            },
          }
        : {}),
    };

    const req = mod.request(requestOptions, (incoming) => {
      const status = incoming.statusCode ?? 502;
      const responseHeaders = new Headers();
      for (const [k, v] of Object.entries(incoming.headers)) {
        if (v === undefined) continue;
        if (Array.isArray(v)) {
          for (const item of v) responseHeaders.append(k, item);
        } else {
          responseHeaders.set(k, v);
        }
      }

      const nullBodyStatus = status === 204 || status === 205 || status === 304;
      const webStream = nullBodyStatus ? null : (Readable.toWeb(incoming) as unknown as ReadableStream);
      const response = new Response(webStream, {
        status,
        statusText: incoming.statusMessage || '',
        headers: responseHeaders,
      });
      resolve(response);
    });

    const onAbort = () => {
      req.destroy(signal?.reason instanceof Error ? signal.reason : new Error('Request aborted'));
    };

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    req.on('error', (err) => {
      if (signal) signal.removeEventListener('abort', onAbort);
      reject(err);
    });

    req.on('close', () => {
      if (signal) signal.removeEventListener('abort', onAbort);
    });

    if (bodyBuf) {
      req.write(bodyBuf);
    }
    req.end();
  });
}

export async function fetchSafeExternal(
  rawUrl: string,
  init: RequestInit = {},
  options: AssertExternalUrlOptions & { maxRedirects?: number } = {}
): Promise<Response> {
  const maxRedirects = options.maxRedirects ?? 3;
  let current = await validateAndResolveExternalUrl(rawUrl, options);

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const res = await pinnedHttpRequest(current.parsed, current.pinnedAddress, init);

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) {
        return res;
      }
      // Cancel/drain redirect body before following hop
      try {
        await res.body?.cancel();
      } catch {
        // Ignore stream cancel errors
      }
      if (hop === maxRedirects) {
        throw new Error('Too many redirects from external URL.');
      }
      const nextUrl = new URL(location, current.parsed.toString()).toString();
      current = await validateAndResolveExternalUrl(nextUrl, options);
      continue;
    }

    return res;
  }

  throw new Error('External redirect limit reached.');
}

export async function readResponseBodyWithLimit(res: Response, maxBytes: number): Promise<Buffer> {
  const contentLengthHeader = res.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      try {
        await res.body?.cancel();
      } catch {
        // Ignore
      }
      throw new Error(`Response body exceeds maximum allowed size (${maxBytes} bytes).`);
    }
  }

  if (!res.body) {
    return Buffer.alloc(0);
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new Error(`Response body exceeds maximum allowed size (${maxBytes} bytes).`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)));
}

const UNSAFE_REPO_PATH_CHARS = /[?#%\u0000-\u001f\u007f]/;

export function sanitizeRelativeRepoPath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.includes('\0') || trimmed.includes('\\') || UNSAFE_REPO_PATH_CHARS.test(trimmed)) {
    throw new Error(`Invalid file path "${rawPath}".`);
  }
  if (/^[a-zA-Z]:/.test(trimmed) || trimmed.startsWith('/')) {
    throw new Error(`Absolute paths are not allowed: "${rawPath}".`);
  }
  const segments = trimmed.split('/').filter((s) => s.length > 0);
  if (segments.length === 0) {
    throw new Error('Empty file path.');
  }
  for (const seg of segments) {
    if (seg === '.' || seg === '..' || !seg.trim() || UNSAFE_REPO_PATH_CHARS.test(seg)) {
      throw new Error(`Path segment "${seg}" is not allowed in "${rawPath}".`);
    }
  }
  return segments.join('/');
}

export function encodeRepoPathForGitHub(safePath: string): string {
  const verified = sanitizeRelativeRepoPath(safePath);
  return verified
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}
