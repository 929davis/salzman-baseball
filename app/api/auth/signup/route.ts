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

// Lets the sign-up page know whether to show the invite-code box. Says nothing about the code itself.
export async function GET() {
  return Response.json({ required: inviteCode() !== '' })
}

export async function POST(request: Request) {
  let body: { email?: unknown; password?: unknown; fullName?: unknown; inviteCode?: unknown }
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
