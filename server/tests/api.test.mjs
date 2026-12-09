import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const tempDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'procucev-stt-test-'));
process.env.PGLITE_DATA_DIR = tempDbDir;
process.env.DATABASE_URL = '';

const { createAppServer } = await import('../../dist/server/index.js');

let server;
let db;
let baseUrl;
let wsUrl;

test.before(async () => {
  const appSetup = await createAppServer();
  server = appSetup.server;
  db = appSetup.db;

  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });

  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
  wsUrl = `ws://127.0.0.1:${addr.port}/ws/transcribe`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await db.close();
  fs.rmSync(tempDbDir, { recursive: true, force: true });
});

test('GET /api/health returns ok and PostgreSQL driver', async () => {
  const res = await fetch(`${baseUrl}/api/health`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.dbDriver, 'pglite');
});

test('Full CRUD lifecycle for multilingual Hindi + English transcriptions', async () => {
  // CREATE
  const createRes = await fetch(`${baseUrl}/api/transcriptions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Hinglish Test Call',
      transcript: 'Namaste team, aaj ka deployment 6 PM ko complete hoga.',
      language: 'hinglish',
      engine: 'whisper-local',
      duration_seconds: 8.4,
      notes: 'Integration test note',
      tags: ['test', 'hinglish'],
      segments: [
        {
          id: 's1',
          text: 'Namaste team, aaj ka deployment 6 PM ko complete hoga.',
          startSec: 0,
          endSec: 8.4,
          isFinal: true,
          createdAt: new Date().toISOString(),
        },
      ],
    }),
  });
  assert.equal(createRes.status, 201);
  const created = await createRes.json();
  assert.ok(created.id > 0);
  assert.equal(created.title, 'Hinglish Test Call');
  assert.ok(created.detected_languages.includes('Hinglish'));
  assert.ok(created.detected_languages.includes('English'));

  // READ list + search
  const listRes = await fetch(`${baseUrl}/api/transcriptions?search=deployment`);
  assert.equal(listRes.status, 200);
  const listData = await listRes.json();
  assert.equal(listData.total, 1);
  assert.equal(listData.items[0].id, created.id);
  assert.equal(listData.stats.totalCount, 1);

  // READ single
  const getRes = await fetch(`${baseUrl}/api/transcriptions/${created.id}`);
  assert.equal(getRes.status, 200);
  const fetched = await getRes.json();
  assert.equal(fetched.transcript, created.transcript);

  // UPDATE (PATCH)
  const patchRes = await fetch(`${baseUrl}/api/transcriptions/${created.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Updated Devanagari + English Title',
      transcript: 'नमस्ते team, deployment complete हो गया है।',
      tags: ['updated', 'hindi'],
    }),
  });
  assert.equal(patchRes.status, 200);
  const updated = await patchRes.json();
  assert.equal(updated.title, 'Updated Devanagari + English Title');
  assert.ok(updated.detected_languages.includes('Hindi'));
  assert.ok(updated.detected_languages.includes('English'));

  // DELETE single
  const delRes = await fetch(`${baseUrl}/api/transcriptions/${created.id}`, {
    method: 'DELETE',
  });
  assert.equal(delRes.status, 200);

  const afterDel = await fetch(`${baseUrl}/api/transcriptions/${created.id}`);
  assert.equal(afterDel.status, 404);
});

test('Seed demo records and bulk delete', async () => {
  const seedRes = await fetch(`${baseUrl}/api/transcriptions/seed`, { method: 'POST' });
  assert.equal(seedRes.status, 201);
  const seeded = await seedRes.json();
  assert.equal(seeded.createdCount, 3);

  const ids = seeded.items.map((item) => item.id);
  const bulkRes = await fetch(`${baseUrl}/api/transcriptions`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids }),
  });
  assert.equal(bulkRes.status, 200);
  const bulkBody = await bulkRes.json();
  assert.equal(bulkBody.deletedCount, 3);
});

test('WebSocket /ws/transcribe responds to ping and stop control frames', async () => {
  await new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const timeout = setTimeout(() => {
      ws.terminate();
      reject(new Error('WebSocket test timed out'));
    }, 5000);

    ws.on('open', () => {
      ws.send(JSON.stringify({ type: 'ping' }));
    });

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'pong') {
        ws.send(JSON.stringify({ type: 'stop', save: false }));
      } else if (msg.type === 'stopped') {
        clearTimeout(timeout);
        ws.close();
        resolve();
      }
    });

    ws.on('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });
});
