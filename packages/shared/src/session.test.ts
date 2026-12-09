import { describe, expect, it } from 'vitest';
import { parseCookies, signSession, verifySession } from './session';

const SECRET = 'rahasia-uji-yang-cukup-panjang-123456';

describe('signSession / verifySession', () => {
  it('menandatangani dan memverifikasi sesi yang valid', async () => {
    const token = await signSession({ email: 'admin@example.com', role: 'admin', exp: 2000000000 }, SECRET);
    const payload = await verifySession(token, SECRET);
    expect(payload).toMatchObject({ email: 'admin@example.com', role: 'admin', exp: 2000000000 });
  });

  it('menolak token yang diubah', async () => {
    const token = await signSession({ email: 'admin@example.com', role: 'admin', exp: 2000000000 }, SECRET);
    expect(await verifySession(`${token}x`, SECRET)).toBeNull();
    const tampered = token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A');
    expect(await verifySession(tampered, SECRET)).toBeNull();
  });

  it('menolak secret yang salah', async () => {
    const token = await signSession({ email: 'admin@example.com', role: 'admin', exp: 2000000000 }, SECRET);
    expect(await verifySession(token, 'secret-lain')).toBeNull();
  });

  it('menolak sesi kedaluwarsa', async () => {
    const token = await signSession({ email: 'admin@example.com', role: 'admin', exp: 1000 }, SECRET);
    expect(await verifySession(token, SECRET, 2000 * 1000)).toBeNull();
  });

  it('menolak token berbentuk aneh', async () => {
    expect(await verifySession('', SECRET)).toBeNull();
    expect(await verifySession('a.b', SECRET)).toBeNull();
    expect(await verifySession('a.b.c', SECRET)).toBeNull();
  });
});

describe('parseCookies', () => {
  it('membaca beberapa cookie', () => {
    expect(parseCookies('a=1; sesi=abc.def; kosong=')).toEqual({ a: '1', sesi: 'abc.def', kosong: '' });
  });

  it('mengembalikan objek kosong untuk header kosong', () => {
    expect(parseCookies(undefined)).toEqual({});
    expect(parseCookies('')).toEqual({});
  });
});
