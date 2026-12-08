// HMR stub of the shared static server (scripts/serve-static.mjs, FS5-ANSICHTSWECHSEL-B2): with `hmrStub` the server accepts
// the dev client's WebSockets on /hot and /message and holds them silently; without it nothing changes.

// TypeScript 6 no longer includes @types/node by itself (types: []); this test needs node:http and node:net.
/// <reference types="node" />

import type { Server } from 'node:http';
import { connect, type AddressInfo, type Socket } from 'node:net';

import { afterEach, describe, expect, it } from 'vitest';

import { createStaticServer, HMR_STUB_PATHS, websocketAccept } from '../../scripts/serve-static.mjs';

const servers: Server[] = [];

async function start(hmrStub: boolean): Promise<number> {
  const server: Server = createStaticServer({ rootFor: () => null, hmrStub });
  servers.push(server);
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
  return (server.address() as AddressInfo).port;
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise<void>((ok) => s.close(() => ok()))));
});

/** Raw client: handshake, then frames by hand (ping, close, large messages). */
function rawClient(port: number, path: string): Promise<{ socket: Socket; head: string; rest: Buffer }> {
  return new Promise((ok, ko) => {
    const socket = connect(port, '127.0.0.1', () => {
      socket.write(
        `GET ${path} HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
          'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n',
      );
    });
    let buf = Buffer.alloc(0);
    const onData = (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk]);
      const end = buf.indexOf('\r\n\r\n');
      if (end < 0) return;
      socket.off('data', onData);
      ok({ socket, head: buf.subarray(0, end).toString('latin1'), rest: buf.subarray(end + 4) });
    };
    socket.on('data', onData);
    socket.on('error', ko);
  });
}

/** A masked client frame (RFC 6455, section 5.2). */
function clientFrame(opcode: number, payload: Buffer): Buffer {
  const mask = Buffer.from([0x12, 0x34, 0x56, 0x78]);
  let header: Buffer;
  if (payload.length < 126) header = Buffer.from([0x80 | opcode, 0x80 | payload.length]);
  else if (payload.length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(payload.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(payload.length), 2);
  }
  const body = Buffer.from(payload);
  for (let i = 0; i < body.length; i++) body[i] ^= mask[i % 4];
  return Buffer.concat([header, mask, body]);
}

function nextData(socket: Socket, rest: Buffer): Promise<Buffer> {
  if (rest.length) return Promise.resolve(rest);
  return new Promise((ok) => socket.once('data', ok));
}

describe('serve-static: HMR stub', () => {
  it('computes Sec-WebSocket-Accept as in RFC 6455, section 1.3', () => {
    expect(websocketAccept('dGhlIHNhbXBsZSBub25jZQ==')).toBe('s3pPLMBiTxaQ9kYGzzhZRbK+xOo=');
  });

  it('accepts /hot and /message with 101 and the right accept value', async () => {
    const port = await start(true);
    expect([...HMR_STUB_PATHS]).toEqual(['/hot', '/message']);
    for (const path of ['/hot', '/message', '/hot?x=1']) {
      const { socket, head } = await rawClient(port, path);
      expect(head.split('\r\n')[0]).toBe('HTTP/1.1 101 Switching Protocols');
      expect(head).toContain('Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=');
      socket.destroy();
    }
  });

  it('refuses a WebSocket on any other path', async () => {
    const port = await start(true);
    const { socket, head } = await rawClient(port, '/somewhere');
    expect(head.split('\r\n')[0]).toBe('HTTP/1.1 404 Not Found');
    socket.destroy();
  });

  it('stays silent and open after messages of every length, answers ping with pong and echoes close', async () => {
    const port = await start(true);
    const { socket, rest } = await rawClient(port, '/hot');
    expect(rest.length).toBe(0); // the stub never sends data
    // small, 16-bit and 64-bit lengths, the large one in pieces
    socket.write(clientFrame(0x1, Buffer.from('{"type":"heartbeat"}')));
    socket.write(clientFrame(0x1, Buffer.alloc(3000, 'a')));
    const big = clientFrame(0x1, Buffer.alloc(200_000, 'b'));
    socket.write(big.subarray(0, 7));
    socket.write(big.subarray(7, 150_000));
    socket.write(big.subarray(150_000));
    socket.write(clientFrame(0x9, Buffer.from('hi')));
    const pong = await nextData(socket, Buffer.alloc(0));
    expect([...pong]).toEqual([0x8a, 2, 0x68, 0x69]); // unmasked pong with the ping's payload
    const closePayload = Buffer.alloc(2);
    closePayload.writeUInt16BE(1000);
    socket.write(clientFrame(0x8, closePayload));
    const echo = await nextData(socket, Buffer.alloc(0));
    expect([...echo]).toEqual([0x88, 2, 0x03, 0xe8]);
    await new Promise((ok) => socket.once('close', ok));
  });

  it('survives a client that resets the connection (tab closed, reload)', async () => {
    const port = await start(true);
    const first = await rawClient(port, '/hot');
    first.socket.write(clientFrame(0x1, Buffer.alloc(3000, 'a')).subarray(0, 100)); // half a frame, then gone
    first.socket.resetAndDestroy();
    await new Promise((ok) => setTimeout(ok, 50));
    const second = await rawClient(port, '/hot');
    expect(second.head.split('\r\n')[0]).toBe('HTTP/1.1 101 Switching Protocols');
    second.socket.destroy();
  });

  it('works with a real WebSocket client and lets close() end held sockets', async () => {
    const port = await start(true);
    const ws = new WebSocket(`ws://127.0.0.1:${port}/hot`);
    await new Promise<void>((ok, ko) => {
      ws.onopen = () => ok();
      ws.onerror = () => ko(new Error('WebSocket failed'));
    });
    let received = 0;
    ws.onmessage = () => received++;
    ws.send(JSON.stringify({ type: 'register-entrypoints', entryPoints: ['x'] }));
    await new Promise((ok) => setTimeout(ok, 50));
    expect(ws.readyState).toBe(WebSocket.OPEN);
    expect(received).toBe(0);
    const closed = new Promise((ok) => (ws.onclose = ok));
    await new Promise<void>((ok) => servers.pop()!.close(() => ok()));
    await closed;
  });

  it('without the option a WebSocket fails as before', async () => {
    const port = await start(false);
    const ws = new WebSocket(`ws://127.0.0.1:${port}/hot`);
    const outcome = await new Promise<string>((ok) => {
      ws.onopen = () => ok('open');
      ws.onerror = () => ok('error');
    });
    expect(outcome).toBe('error');
  });
});
