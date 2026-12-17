const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const WebSocket = require('ws');
const { RokoQueue, computeThemeVersion, DEFAULT_THEME } = require('../src/queue');

function makeLargePngDataUrl(targetBase64Len = 150000) {
  const byteLen = Math.floor((targetBase64Len * 3) / 4);
  const buf = Buffer.alloc(byteLen, 0x42);
  // PNG magic header
  buf[0] = 0x89;
  buf[1] = 0x50;
  buf[2] = 0x4e;
  buf[3] = 0x47;
  buf[4] = 0x0d;
  buf[5] = 0x0a;
  buf[6] = 0x1a;
  buf[7] = 0x0a;
  return `data:image/png;base64,${buf.toString('base64')}`;
}

test('RokoQueue computes deterministic themeVersion on init, hydrate, and update', () => {
  const logo = makeLargePngDataUrl(150000);
  const q1 = new RokoQueue({ slug: 'room-a', theme: { accent: '#ff2e93', watermarkMode: 'logo', watermarkLogo: logo } });
  const q2 = new RokoQueue({ slug: 'room-b', theme: { accent: '#ff2e93', watermarkMode: 'logo', watermarkLogo: logo } });

  assert.equal(typeof q1.themeVersion, 'string');
  assert.ok(q1.themeVersion.length >= 12);
  assert.equal(q1.themeVersion, q2.themeVersion, 'identical themes produce identical themeVersion');
  assert.equal(q1.themeVersion, computeThemeVersion(q1.theme));

  // Hydrate updates themeVersion
  const q3 = new RokoQueue({ slug: 'room-c' });
  const initialVersion = q3.themeVersion;
  q3.hydrateFromSnapshot({
    room: {
      name: 'Hydrated Room',
      venueType: 'Bar',
      normalPrice: 1,
      vipPrice: 5,
      theme: { accent: '#ff2e93', watermarkMode: 'logo', watermarkLogo: logo }
    },
    stats: { totalRevenue: 0, totalSongsPaid: 0 },
    activeRows: []
  });
  assert.notEqual(q3.themeVersion, initialVersion);
  assert.equal(q3.themeVersion, q1.themeVersion);

  // updateTheme changes themeVersion and does NOT call notify()
  let notifyCount = 0;
  q3.subscribe(() => {
    notifyCount += 1;
  });
  q3.updateTheme({ accent: '#22ff66' });
  assert.equal(notifyCount, 0, 'updateTheme should not trigger routine state notify()');
  assert.notEqual(q3.themeVersion, q1.themeVersion);
  assert.equal(q3.themeVersion, computeThemeVersion(q3.theme));
});

test('RokoQueue.notify omits theme and includes themeVersion; getState({ includeTheme: true }) includes both', () => {
  const logo = makeLargePngDataUrl(150000);
  const q = new RokoQueue({ slug: 'bench-room', theme: { watermarkMode: 'logo', watermarkLogo: logo } });

  const emitted = [];
  q.subscribe((state) => emitted.push(state));

  for (let i = 0; i < 20; i += 1) {
    q.enqueuePaidSong({
      orderId: `ord-${i}`,
      songId: `song-${i}`,
      title: `Song ${i}`,
      artist: `Artist ${i}`,
      youtubeId: '5w3Q6eC0R2E',
      requestedBy: `Guest ${i}`,
      amount: 0.01,
      priority: i % 5 === 0,
      transactionId: `tx-${i}`
    });
  }

  assert.equal(emitted.length, 20);
  const latestBroadcast = emitted[emitted.length - 1];
  assert.equal('theme' in latestBroadcast, false, 'routine state broadcast must omit theme');
  assert.equal(latestBroadcast.themeVersion, q.themeVersion);

  const fullState = q.getState({ includeTheme: true });
  assert.equal(fullState.themeVersion, q.themeVersion);
  assert.equal(fullState.theme.watermarkLogo, logo);

  // Before-and-after benchmark comparison for 20-song queue + 150 KB watermark logo
  const beforeBytes = Buffer.byteLength(JSON.stringify({ type: 'state', data: fullState }), 'utf8');
  const afterBytes = Buffer.byteLength(JSON.stringify({ type: 'state', data: latestBroadcast }), 'utf8');
  const reductionPct = ((beforeBytes - afterBytes) / beforeBytes) * 100;

  assert.ok(beforeBytes > 150000, `expected beforeBytes > 150 KB, got ${beforeBytes}`);
  assert.ok(afterBytes < 6500, `expected afterBytes < 6.5 KB for 20-song queue, got ${afterBytes}`);
  assert.ok(reductionPct > 95, `expected >95% byte reduction, got ${reductionPct.toFixed(2)}%`);
  console.log(`[benchmark] 20-song queue + 150 KB logo: before=${beforeBytes} B, after=${afterBytes} B, reduction=${reductionPct.toFixed(2)}%`);
});

test('End-to-end HTTP and WebSocket contract with live server', async () => {
  const port = 3456 + Math.floor(Math.random() * 500);
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}?room=astralx`;

  const serverProc = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: {
      ...process.env,
      PORT: String(port),
      DATABASE_URL: ''
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  // Wait for server to be ready
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Server startup timeout')), 8000);
    serverProc.stdout.on('data', (chunk) => {
      if (chunk.toString().includes('RokoPay activo')) {
        clearTimeout(timer);
        resolve();
      }
    });
    serverProc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Server exited early with code ${code}`));
    });
  });

  const ws = new WebSocket(wsUrl);
  const wsMessages = [];
  const waitForMsg = (predicate, timeoutMs = 4000) =>
    new Promise((resolve, reject) => {
      const existingIdx = wsMessages.findIndex(predicate);
      if (existingIdx !== -1) {
        return resolve(wsMessages.splice(existingIdx, 1)[0]);
      }
      const timer = setTimeout(() => reject(new Error('Timed out waiting for WS message')), timeoutMs);
      const onMsg = (raw) => {
        const parsed = JSON.parse(raw.toString());
        if (predicate(parsed)) {
          clearTimeout(timer);
          ws.off('message', onMsg);
          resolve(parsed);
        } else {
          wsMessages.push(parsed);
        }
      };
      ws.on('message', onMsg);
    });

  try {
    // 1. Initial WS connect delivers theme and themeVersion
    const initMsg = await waitForMsg((m) => m.type === 'state');
    assert.ok(initMsg.data.theme, 'initial WS state must include theme');
    assert.ok(initMsg.data.themeVersion, 'initial WS state must include themeVersion');
    const initialThemeVersion = initMsg.data.themeVersion;

    // 2. GET /api/state includes theme and themeVersion
    const stateRes = await fetch(`${baseUrl}/api/state?room=astralx`);
    assert.equal(stateRes.status, 200);
    const stateJson = await stateRes.json();
    assert.ok(stateJson.theme);
    assert.equal(stateJson.themeVersion, initialThemeVersion);

    // 3. Save a theme with a 150 KB logo via POST /api/rooms/astralx/theme
    const logo = makeLargePngDataUrl(150000);
    const themePromise = waitForMsg((m) => m.type === 'theme');
    const themeRes = await fetch(`${baseUrl}/api/rooms/astralx/theme`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-pin': '1234' },
      body: JSON.stringify({
        theme: {
          ...DEFAULT_THEME,
          accent: '#ff2e93',
          watermarkMode: 'logo',
          watermarkLogo: logo
        }
      })
    });
    assert.equal(themeRes.status, 200);
    const themeJson = await themeRes.json();
    assert.equal(themeJson.ok, true);
    assert.equal(themeJson.theme.accent, '#ff2e93');
    assert.ok(themeJson.themeVersion);
    assert.notEqual(themeJson.themeVersion, initialThemeVersion);

    const themeBroadcast = await themePromise;
    assert.equal(themeBroadcast.type, 'theme');
    assert.equal(themeBroadcast.data.theme.accent, '#ff2e93');
    assert.equal(themeBroadcast.data.themeVersion, themeJson.themeVersion);

    // 4. Login as admin and check GET /api/rooms and GET /api/rooms/astralx/admin
    const loginRes = await fetch(`${baseUrl}/api/rooms/astralx/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '1234' })
    });
    const loginJson = await loginRes.json();
    assert.ok(loginJson.token);

    const roomsRes = await fetch(`${baseUrl}/api/rooms`);
    const roomsJson = await roomsRes.json();
    assert.ok(roomsJson.rooms.length >= 1);
    for (const r of roomsJson.rooms) {
      assert.equal('theme' in r, false, 'GET /api/rooms must omit theme');
    }

    const adminRes = await fetch(`${baseUrl}/api/rooms/astralx/admin`, {
      headers: { 'x-admin-token': loginJson.token }
    });
    const adminJson = await adminRes.json();
    assert.equal(adminJson.room.theme.accent, '#ff2e93', 'admin response must include room.theme');
    assert.equal('theme' in adminJson.liveState, false, 'admin response must omit liveState.theme');
    assert.equal(adminJson.liveState.themeVersion, themeJson.themeVersion);

    // 5. Enqueue a song via demo payment and verify state broadcast omits theme
    const qrRes = await fetch(`${baseUrl}/api/codi/qr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        room: 'astralx',
        songId: 'song-1',
        requestedBy: 'Tester',
        priority: false
      })
    });
    const qrJson = await qrRes.json();
    assert.ok(qrJson.id);

    const enqueueStatePromise = waitForMsg((m) => m.type === 'state' && m.data?.nowPlaying?.orderId === qrJson.id);
    const payRes = await fetch(`${baseUrl}/api/codi/demo-pay/${encodeURIComponent(qrJson.id)}`, {
      method: 'POST'
    });
    assert.equal(payRes.status, 200);
    const enqueueStateMsg = await enqueueStatePromise;
    assert.equal('theme' in enqueueStateMsg.data, false, 'enqueue state broadcast must omit theme');
    assert.equal(enqueueStateMsg.data.themeVersion, themeJson.themeVersion);

    const enqueuePayloadBytes = Buffer.byteLength(JSON.stringify(enqueueStateMsg), 'utf8');
    const fullWithThemeBytes = Buffer.byteLength(
      JSON.stringify({ type: 'state', data: { ...enqueueStateMsg.data, theme: themeJson.theme } }),
      'utf8'
    );
    const liveReductionPct = ((fullWithThemeBytes - enqueuePayloadBytes) / fullWithThemeBytes) * 100;
    assert.ok(enqueuePayloadBytes < 5120, `expected enqueue WS payload < 5 KB, got ${enqueuePayloadBytes}`);
    assert.ok(liveReductionPct > 95, `expected >95% live WS reduction, got ${liveReductionPct.toFixed(2)}%`);

    // 6. Skip song and verify state broadcast omits theme
    const skipStatePromise = waitForMsg((m) => m.type === 'state' && m.data?.nowPlaying === null);
    const skipRes = await fetch(`${baseUrl}/api/screen/next`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-token': loginJson.token },
      body: JSON.stringify({ room: 'astralx', manual: true })
    });
    assert.equal(skipRes.status, 200);
    const skipStateMsg = await skipStatePromise;
    assert.equal('theme' in skipStateMsg.data, false, 'skip state broadcast must omit theme');
    assert.equal(skipStateMsg.data.themeVersion, themeJson.themeVersion);

    // 7. Clear queue and verify state broadcast omits theme
    const clearStatePromise = waitForMsg((m) => m.type === 'state');
    const clearRes = await fetch(`${baseUrl}/api/rooms/astralx/clear`, {
      method: 'POST',
      headers: { 'x-admin-token': loginJson.token }
    });
    assert.equal(clearRes.status, 200);
    const clearStateMsg = await clearStatePromise;
    assert.equal('theme' in clearStateMsg.data, false, 'clear state broadcast must omit theme');
    assert.equal(clearStateMsg.data.themeVersion, themeJson.themeVersion);
  } finally {
    ws.close();
    serverProc.kill('SIGTERM');
  }
});
