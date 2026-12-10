import { jumpHeightMFromFlight, jumpHeightInFromFlight, INCHES_PER_METER } from './cmj'

// Depth (drop) jump: step off a box, land, and jump up again as fast as possible. Three moments are
// marked on a video, in order: first contact (feet touch the floor), takeoff (feet leave), landing
// (feet touch again). Times are REAL seconds.
//
// RSI here = jump height (metres) / ground contact time (seconds), the usual depth-jump definition.
// It is NOT the same number as the Hop Test's RSI (flight time / contact time, no units) or the CMJ
// tool's RSI-Modified (jump height / time to takeoff). They measure related things in different ways
// and must not be compared to each other.

export type DepthJumpMarks = { contactSec: number; takeoffSec: number; landingSec: number }

export function validateDepthJump(m: DepthJumpMarks): string | null {
  if ([m.contactSec, m.takeoffSec, m.landingSec].some(v => !Number.isFinite(v))) return 'Mark all three moments first.'
  if (m.takeoffSec <= m.contactSec) return 'Takeoff has to come after first contact.'
  if (m.landingSec <= m.takeoffSec) return 'Landing has to come after takeoff.'
  return null
}

export type DepthJumpMetrics = {
  contactSec: number
  flightSec: number
  jumpHeightIn: number
  rsi: number // metres per second
}

export function calcDepthJump(m: DepthJumpMarks): DepthJumpMetrics {
  const contactSec = m.takeoffSec - m.contactSec
  const flightSec = m.landingSec - m.takeoffSec
  return {
    contactSec,
    flightSec,
    jumpHeightIn: jumpHeightInFromFlight(flightSec),
    rsi: jumpHeightMFromFlight(flightSec) / contactSec,
  }
}

/** Plain-language read of the box height, kept as typed so it is saved exactly as entered. */
export const boxHeightLabel = (inches: number | null | undefined) => (inches != null && Number.isFinite(inches) ? `${inches} in box` : 'box height not entered')

export const metersToInches = (m: number) => m * INCHES_PER_METER
