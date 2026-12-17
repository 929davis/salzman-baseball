import { describe, it, expect, afterEach } from 'vitest'
import { GET, POST } from './route'

const post = (body: unknown) =>
  POST(new Request('http://localhost/api/auth/signup', { method: 'POST', body: JSON.stringify(body) }))
const valid = { email: 'a@b.com', password: 'secret1', fullName: 'A B' }

afterEach(() => { delete process.env.SIGNUP_INVITE_CODE })

describe('sign-up invite gate', () => {
  it('is off when SIGNUP_INVITE_CODE is not set', async () => {
    expect(await (await GET()).json()).toEqual({ required: false })
  })
  it('is on when SIGNUP_INVITE_CODE is set', async () => {
    process.env.SIGNUP_INVITE_CODE = 'abc'
    expect(await (await GET()).json()).toEqual({ required: true })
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
