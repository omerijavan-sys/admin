// Supabase "Send Email" auth hook: every app shares one sign-in server, so this
// names each email after the app the person was using (taken from redirect_to).
// Secrets: SEND_EMAIL_HOOK_SECRET (from the hook page), RESEND_API_KEY,
// optional AUTH_EMAIL_FROM (address on a domain verified with Resend).
import { Webhook } from 'npm:standardwebhooks@1.0.0';

const BY_HOST: Record<string, string> = {
  auralis: 'Auralis', lyric: 'Aura Lyric Studio', admin: 'Aurora Admin', events: 'Aurora Events',
  primepay: 'Prime Pay', xora: 'XORA', pixel: 'PIXEL', pixellite: 'Pixel Lite', auri: 'Auri',
  neon: 'Neon', nuron: 'Nuron', snapdoc: 'SnapDoc', vibelab: 'Vibe Lab', vibelabx: 'Vibe Lab X',
  auroraai: 'Aurora AI', auratunes: 'AuraTunes', blocktown: 'Blocktown', codeforge: 'CodeForge',
  echovault: 'EchoVault', footscore: 'FootScore', hypecraft: 'HypeCraft', primepass: 'PrimePass',
  veripulse: 'VeriPulse', auroradare: 'Aurora Dare', auroradrive: 'Aurora Drive',
  auroravault: 'Aurora Vault', aurafighters: 'Aura Fighters', auroramotion: 'Aurora Motion',
  aurorastudio: 'Aurora Studio', aurorascholar: 'Aurora Scholar', aurorasentinel: 'Aurora Sentinel',
  primegramelite: 'Primegram Elite', primegramx: 'Primegram',
};
const BY_PATH: Record<string, string> = {
  ai: 'Aurora AI', primepay: 'Prime Pay', market: 'Aurora Market', events: 'Aurora Events',
  cinema: 'Aurora Cinema', chat: 'Aurora Chat', store: 'Prime Store', browser: 'Aurora Browser',
  elite: 'Primegram Elite', footscore: 'FootScore', studio: 'Aurora Studio', hypecraft: 'HypeCraft',
  blocktown: 'Blocktown', admin: 'Aurora Admin',
};

// Apps that return through a helper page on the main site: /ai/<key>-auth
const BY_BRIDGE: Record<string, string> = {
  auralis: 'Auralis', events: 'Aurora Events', lyric: 'Aura Lyric Studio', pay: 'Prime Pay', pixel: 'PIXEL', xora: 'XORA',
};

export function appName(redirectTo: string): string {
  try {
    const url = new URL(redirectTo);
    const host = url.hostname.replace(/^www\./, '');
    const first = url.pathname.split('/')[1] ?? '';
    if (host === 'primegramx.co.ke' || host === 'primegram-extreme.vercel.app') return 'Primegram';
    const bridge = url.pathname.match(/^\/ai\/([a-z]+)-auth(\/|$)/)?.[1];
    if (bridge && BY_BRIDGE[bridge]) return BY_BRIDGE[bridge];
    if (host === 'auroraprime.co.ke' || host === 'aurora-empire.vercel.app') return BY_PATH[first] ?? 'Aurora Empire';
    if (host.endsWith('.auroraprime.co.ke')) return BY_HOST[host.split('.')[0]] ?? 'Aurora Empire';
  } catch { /* a missing or app-scheme address falls through */ }
  return 'Aurora Empire';
}

const WORDS: Record<string, [subject: string, line: string, button: string]> = {
  signup: ['Confirm your email', 'Confirm your email address to finish creating your account.', 'Confirm email'],
  magiclink: ['Your sign-in link', 'Use this to sign in.', 'Sign in'],
  recovery: ['Reset your password', 'Use this to choose a new password.', 'Reset password'],
  invite: ['You are invited', 'Accept your invitation.', 'Accept invite'],
  email_change: ['Confirm your new email', 'Confirm the change of email address on your account.', 'Confirm change'],
  reauthentication: ['Your security code', 'Enter this code to continue.', ''],
};

type Mail = { to: string; subject: string; html: string };

// deno-lint-ignore no-explicit-any
export function buildMails(user: any, data: any, projectUrl: string): Mail[] {
  const type: string = data.email_action_type;
  const words = WORDS[type];
  if (!words) return []; // notices such as "password changed" are not sent
  const app = appName(data.redirect_to || data.site_url || '');
  const [subject, line, button] = words;
  const make = (to: string, code: string, hash: string): Mail => {
    const link = hash && button
      ? `${projectUrl}/auth/v1/verify?${new URLSearchParams({ token: hash, type, redirect_to: data.redirect_to || data.site_url })}`
      : '';
    return {
      to,
      subject: `${app}: ${subject}`,
      html: `<div style="font-family:Arial,sans-serif;max-width:440px;margin:auto;padding:24px;color:#111">
<h2 style="margin:0 0 12px">${app}</h2><p>${line}</p>
${link ? `<p><a href="${link.replace(/&/g, '&amp;')}" style="display:inline-block;background:#111;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none">${button}</a></p>` : ''}
${code ? `<p>${link ? 'Or enter this code' : 'Your code'}: <strong style="font-size:20px;letter-spacing:3px">${code}</strong></p>` : ''}
<p style="color:#666;font-size:12px">If you didn't ask for this, you can ignore this email. ${app} is part of AURORA EMPIRE.</p></div>`,
    };
  };
  if (type === 'email_change') {
    // Supabase's names are reversed: token_hash_new goes with the CURRENT address.
    const out: Mail[] = [];
    if (data.token_hash_new) out.push(make(user.email, data.token, data.token_hash_new));
    if (data.token_hash) out.push(make(user.new_email, data.token_new || data.token, data.token_hash));
    return out;
  }
  return [make(user.email, data.token, data.token_hash)];
}

const fail = (status: number, message: string) =>
  new Response(JSON.stringify({ error: { http_code: status, message } }), { status, headers: { 'Content-Type': 'application/json' } });

export async function handle(req: Request): Promise<Response> {
  const secret = Deno.env.get('SEND_EMAIL_HOOK_SECRET');
  const key = Deno.env.get('RESEND_API_KEY');
  if (!secret || !key) return fail(500, 'Email sending is not set up yet');
  const raw = await req.text();
  // deno-lint-ignore no-explicit-any
  let body: any;
  try {
    body = new Webhook(secret.replace('v1,whsec_', '')).verify(raw, Object.fromEntries(req.headers));
  } catch {
    return fail(401, 'Bad signature');
  }
  const from = Deno.env.get('AUTH_EMAIL_FROM') ?? 'no-reply@auroraprime.co.ke';
  const app = appName(body.email_data.redirect_to || body.email_data.site_url || '');
  for (const mail of buildMails(body.user, body.email_data, Deno.env.get('SUPABASE_URL')!)) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: `${app} <${from}>`, to: [mail.to], subject: mail.subject, html: mail.html }),
    });
    if (!res.ok) {
      console.error('resend', res.status, await res.text());
      return fail(500, 'We could not send the email. Please try again.');
    }
  }
  return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
}

Deno.serve(handle);
