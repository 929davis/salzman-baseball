import { describe, it, expect } from 'vitest'
import { calcDepthJump, validateDepthJump } from './depthJump'

describe('depth jump', () => {
  it('works out contact, flight, height and RSI from the three marks', () => {
    const m = calcDepthJump({ contactSec: 1.0, takeoffSec: 1.2, landingSec: 1.7 })
    expect(m.contactSec).toBeCloseTo(0.2, 9)
    expect(m.flightSec).toBeCloseTo(0.5, 9)
    // h = g t^2 / 8 = 9.81 * 0.25 / 8 = 0.3065625 m
    expect(m.jumpHeightIn).toBeCloseTo(0.3065625 * 39.3701, 4)
    expect(m.rsi).toBeCloseTo(0.3065625 / 0.2, 6) // 1.53 m/s
  })
  it('a quicker contact with the same flight gives a higher RSI', () => {
    const slow = calcDepthJump({ contactSec: 0, takeoffSec: 0.3, landingSec: 0.8 })
    const fast = calcDepthJump({ contactSec: 0, takeoffSec: 0.15, landingSec: 0.65 })
    expect(fast.rsi).toBeCloseTo(slow.rsi * 2, 6)
  })
  it('rejects marks that are out of order or missing', () => {
    expect(validateDepthJump({ contactSec: 1, takeoffSec: 1.2, landingSec: 1.7 })).toBeNull()
    expect(validateDepthJump({ contactSec: 1.2, takeoffSec: 1, landingSec: 1.7 })).toMatch(/Takeoff/)
    expect(validateDepthJump({ contactSec: 1, takeoffSec: 1.7, landingSec: 1.2 })).toMatch(/Landing/)
    expect(validateDepthJump({ contactSec: NaN, takeoffSec: 1, landingSec: 2 })).toMatch(/all three/)
  })
})
