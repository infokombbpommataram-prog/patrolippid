import { Hono } from 'hono';
import {
  parseCookies,
  serializeCookie,
  signSession,
  verifySession,
  SessionPayload
} from '@ppid/shared';
import { AppEnv, Env } from './env';
import { loadDatabase } from './repo';

const SESSION_COOKIE = 'ppid_sesi';
const STATE_COOKIE = 'ppid_state';
const SESSION_SECONDS = 8 * 60 * 60;

export const authRoutes = new Hono<AppEnv>();

function baseUrl(c: { env: Env; req: { url: string } }): string {
  return c.env.PATROLI_BASE_URL || new URL(c.req.url).origin;
}

function randomState(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

authRoutes.get('/auth/login', (c) => {
  if (!c.env.GOOGLE_OAUTH_CLIENT_ID || !c.env.SESSION_SECRET) {
    return c.text('Login Google belum dikonfigurasi (GOOGLE_OAUTH_CLIENT_ID / SESSION_SECRET).', 503);
  }
  const state = randomState();
  const redirectUri = `${baseUrl(c)}/auth/callback`;
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', c.env.GOOGLE_OAUTH_CLIENT_ID);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'openid email profile');
  url.searchParams.set('state', state);
  url.searchParams.set('prompt', 'select_account');
  c.header(
    'Set-Cookie',
    serializeCookie(STATE_COOKIE, state, { maxAge: 600, sameSite: 'Lax' })
  );
  return c.redirect(url.toString(), 302);
});

authRoutes.get('/auth/callback', async (c) => {
  const code = c.req.query('code');
  const state = c.req.query('state');
  const cookieState = parseCookies(c.req.header('cookie'))[STATE_COOKIE];

  if (!code || !state || !cookieState || state !== cookieState) {
    return c.text('State OAuth tidak valid. Ulangi login.', 400);
  }
  if (!c.env.GOOGLE_OAUTH_CLIENT_ID || !c.env.GOOGLE_OAUTH_CLIENT_SECRET || !c.env.SESSION_SECRET) {
    return c.text('Login Google belum dikonfigurasi.', 503);
  }

  const redirectUri = `${baseUrl(c)}/auth/callback`;
  const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: c.env.GOOGLE_OAUTH_CLIENT_ID,
      client_secret: c.env.GOOGLE_OAUTH_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code'
    })
  });
  if (!tokenResp.ok) {
    return c.text(`Pertukaran kode OAuth gagal (${tokenResp.status}).`, 401);
  }
  const token = (await tokenResp.json()) as { access_token: string };
  const infoResp = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${token.access_token}` }
  });
  if (!infoResp.ok) return c.text('Gagal membaca profil Google.', 401);
  const info = (await infoResp.json()) as { email?: string; name?: string };
  const email = String(info.email || '').toLowerCase().trim();
  if (!email) return c.text('Email Google tidak tersedia.', 401);

  const db = await loadDatabase(c.env);
  const pengguna = db.pengguna.find((p) => p.email.toLowerCase().trim() === email && p.aktif);
  if (!pengguna) {
    return c.html(
      `<h1>Akses ditolak</h1><p>Email <strong>${email.replace(/[<>&"]/g, '')}</strong> tidak ada di daftar pengguna aktif PPID-DB.</p>`,
      403
    );
  }

  const exp = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  const session = await signSession(
    { email: pengguna.email, role: pengguna.peran, exp, nama: info.name },
    c.env.SESSION_SECRET
  );
  c.header('Set-Cookie', serializeCookie(SESSION_COOKIE, session, { maxAge: SESSION_SECONDS, sameSite: 'Lax' }));
  return c.redirect('/', 302);
});

/** Hanya untuk pengembangan lokal; aktif bila DEV_AUTH_EMAIL diisi. */
authRoutes.get('/auth/dev', async (c) => {
  if (!c.env.DEV_AUTH_EMAIL || !c.env.SESSION_SECRET) return c.notFound();
  const email = c.env.DEV_AUTH_EMAIL.toLowerCase();
  const db = await loadDatabase(c.env);
  const pengguna = db.pengguna.find((p) => p.email.toLowerCase() === email && p.aktif);
  if (!pengguna) return c.text('DEV_AUTH_EMAIL tidak ada di tab pengguna.', 403);
  const exp = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  const session = await signSession({ email: pengguna.email, role: pengguna.peran, exp, nama: 'Dev' }, c.env.SESSION_SECRET);
  c.header('Set-Cookie', serializeCookie(SESSION_COOKIE, session, { maxAge: SESSION_SECONDS, sameSite: 'Lax' }));
  return c.redirect('/', 302);
});

authRoutes.post('/auth/logout', (c) => {
  c.header('Set-Cookie', serializeCookie(SESSION_COOKIE, '', { maxAge: 0, sameSite: 'Lax' }));
  return c.redirect('/auth/login', 302);
});

export async function readSession(env: Env, cookieHeader: string | undefined): Promise<SessionPayload | null> {
  if (!env.SESSION_SECRET) return null;
  const token = parseCookies(cookieHeader)[SESSION_COOKIE];
  return verifySession(token, env.SESSION_SECRET);
}

export function canWrite(role: SessionPayload['role']): boolean {
  return role === 'admin' || role === 'operator';
}

export function isAdmin(role: SessionPayload['role']): boolean {
  return role === 'admin';
}
