import { describe, it, expect, afterEach, vi } from 'vitest'
import { GET, POST } from './route'

const post = (body: unknown) =>
  POST(new Request('http://localhost/api/auth/signup', { method: 'POST', body: JSON.stringify(body) }))
const valid = { email: 'a@b.com', password: 'secret1', fullName: 'A B' }

afterEach(() => {
  delete process.env.SIGNUP_INVITE_CODE
  delete process.env.TURNSTILE_SITE_KEY
  delete process.env.TURNSTILE_SECRET_KEY
  vi.unstubAllGlobals()
})

describe('sign-up "I\'m human" check (Turnstile)', () => {
  it('is off unless BOTH keys are set, and never reveals the secret', async () => {
    expect((await (await GET()).json()).turnstileSiteKey).toBeNull()
    process.env.TURNSTILE_SITE_KEY = 'site'
    expect((await (await GET()).json()).turnstileSiteKey).toBeNull()
    process.env.TURNSTILE_SECRET_KEY = 'secret'
    const body = await (await GET()).json()
    expect(body.turnstileSiteKey).toBe('site')
    expect(JSON.stringify(body)).not.toContain('secret')
  })
  it('refuses a sign-up with no token, without calling Cloudflare', async () => {
    process.env.TURNSTILE_SITE_KEY = 'site'; process.env.TURNSTILE_SECRET_KEY = 'secret'
    const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock)
    expect((await post(valid)).status).toBe(403)
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it('refuses when Cloudflare says the token is bad, or cannot be reached', async () => {
    process.env.TURNSTILE_SITE_KEY = 'site'; process.env.TURNSTILE_SECRET_KEY = 'secret'
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ json: async () => ({ success: false }) }))
    expect((await post({ ...valid, turnstileToken: 'bad' })).status).toBe(403)
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network')))
    expect((await post({ ...valid, turnstileToken: 'x' })).status).toBe(403)
  })
})

describe('sign-up invite gate', () => {
  it('is off when SIGNUP_INVITE_CODE is not set', async () => {
    expect(await (await GET()).json()).toEqual({ required: false, turnstileSiteKey: null })
  })
  it('is on when SIGNUP_INVITE_CODE is set', async () => {
    process.env.SIGNUP_INVITE_CODE = 'abc'
    expect(await (await GET()).json()).toEqual({ required: true, turnstileSiteKey: null })
  })
  it('refuses a missing or wrong code with 403, before any sign-up is attempted', async () => {
    process.env.SIGNUP_INVITE_CODE = 'abc'
    expect((await post(valid)).status).toBe(403)
    expect((await post({ ...valid, inviteCode: 'abd' })).status).toBe(403)
    expect((await post({ ...valid, inviteCode: 'abcd' })).status).toBe(403)
  })
  it('rejects incomplete details with 400', async () => {
    expect((await post({ ...valid, password: '123' })).status).toBe(400)
    expect((await post({ ...valid, fullName: '' })).status).toBe(400)
  })
})
