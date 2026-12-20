// Server-only. SIGNUP_INVITE_CODE never reaches the browser.
//
// Optional invite gate for sign-up. If the SIGNUP_INVITE_CODE environment variable is NOT set (the default),
// this route does nothing special and sign-up works exactly as before. If it IS set, sign-up requires the
// matching code. The code is checked here, on the server, and only then is the Supabase sign-up made.
//
// Limit worth knowing: this stops people who use the sign-up page. It cannot stop someone who calls
// Supabase's auth API directly with the public key, because Supabase's own sign-up stays open. Closing that
// needs a database-side check (a trigger on auth.users) and is not part of this change.
import { timingSafeEqual } from 'crypto'
import { createClient } from '@supabase/supabase-js'

function inviteCode(): string {
  return (process.env.SIGNUP_INVITE_CODE ?? '').trim()
}

function codesMatch(given: string, expected: string): boolean {
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

// Optional "I'm human" check (Cloudflare Turnstile) on SIGN-UP ONLY. Login is untouched, so existing members
// never see it. On only when BOTH TURNSTILE_SITE_KEY (public) and TURNSTILE_SECRET_KEY (private) are set in
// Vercel; with either missing, sign-up works as before. Keep Supabase's own CAPTCHA setting OFF: it applies to
// login too, which locked members out.
function turnstileKeys(): { site: string; secret: string } | null {
  const site = (process.env.TURNSTILE_SITE_KEY ?? '').trim()
  const secret = (process.env.TURNSTILE_SECRET_KEY ?? '').trim()
  return site && secret ? { site, secret } : null
}

async function turnstilePassed(token: string, secret: string, ip: string | null): Promise<boolean> {
  if (!token) return false
  try {
    const form = new URLSearchParams({ secret, response: token })
    if (ip) form.set('remoteip', ip)
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form })
    const data = await res.json()
    return data?.success === true
  } catch {
    return false // if the check itself cannot run, do not let the sign-up through
  }
}

// Lets the sign-up page know whether to show the invite-code box and the Turnstile box. The site key is
// public by design. Says nothing about the invite code itself.
export async function GET() {
  return Response.json({ required: inviteCode() !== '', turnstileSiteKey: turnstileKeys()?.site ?? null })
}

export async function POST(request: Request) {
  let body: { email?: unknown; password?: unknown; fullName?: unknown; inviteCode?: unknown; turnstileToken?: unknown }
  try { body = await request.json() } catch { return Response.json({ error: 'Bad request.' }, { status: 400 }) }

  const email = typeof body.email === 'string' ? body.email.trim() : ''
  const password = typeof body.password === 'string' ? body.password : ''
  const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : ''
  const given = typeof body.inviteCode === 'string' ? body.inviteCode.trim() : ''

  if (!fullName || !email || password.length < 6) {
    return Response.json({ error: 'Please enter your name, email and a password of at least 6 characters.' }, { status: 400 })
  }

  const expected = inviteCode()
  if (expected && !codesMatch(given, expected)) {
    return Response.json({ error: 'That invite code is not right. Ask Coach for the code.' }, { status: 403 })
  }

  const keys = turnstileKeys()
  if (keys) {
    const token = typeof body.turnstileToken === 'string' ? body.turnstileToken : ''
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null
    if (!(await turnstilePassed(token, keys.secret, ip))) {
      return Response.json({ error: 'Please complete the "I\'m human" check and try again.' }, { status: 403 })
    }
  }

  // Same call the page made before. No role is sent: the database makes every new account a pitcher.
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!)
  const origin = request.headers.get('origin') ?? new URL(request.url).origin
  const { error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { full_name: fullName }, emailRedirectTo: `${origin}/auth/callback` },
  })
  if (error) return Response.json({ error: error.message }, { status: 400 })
  return Response.json({ ok: true })
}
