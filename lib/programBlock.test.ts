import { describe, it, expect } from 'vitest'
import { parseBlock, blockInfo, blockLabel, blockRowMeta } from './programBlock'

const FOUR = `# comment
BLOCK: Pre-Season Build
WEEK 1 | Accumulation
MONDAY
Main Exercises | Trap Bar Deadlift | 3x3 @ RPE 8
WEEK 2 | Accumulation
MONDAY
Main Exercises | Trap Bar Deadlift | 3x3 @ RPE 8
WEEK 3 - Intensification
MONDAY
Main Exercises | Trap Bar Deadlift | 3x3 @ RPE 8
Week 4: Deload
MONDAY
Main Exercises | Trap Bar Deadlift | 2x3 @ RPE 6
`

describe('parseBlock', () => {
  it('splits a 4-week block with names and phases', () => {
    const b = parseBlock(FOUR)
    expect(b.errors).toEqual([])
    expect(b.blockName).toBe('Pre-Season Build')
    expect(b.weeks.map(w => [w.week, w.phase])).toEqual([[1, 'Accumulation'], [2, 'Accumulation'], [3, 'Intensification'], [4, 'Deload']])
    expect(b.weeks[0].lines).toEqual(['MONDAY', 'Main Exercises | Trap Bar Deadlift | 3x3 @ RPE 8'])
  })
  it('treats text without WEEK headers as a single week (no weeks, no errors)', () => {
    const b = parseBlock('MONDAY\nMain Exercises | Trap Bar Deadlift | 3x3')
    expect(b.weeks).toEqual([])
    expect(b.errors).toEqual([])
  })
  it('phase is optional', () => {
    expect(parseBlock('WEEK 1\nMONDAY\nAccessory | Plank | 2x20').weeks[0].phase).toBeNull()
  })
  it('flags missing, duplicate and empty weeks', () => {
    expect(parseBlock('WEEK 1\nMONDAY\nx | y | 1x1\nWEEK 3\nMONDAY\nx | y | 1x1').errors.join(' ')).toMatch(/numbered 1, 2, 3/)
    expect(parseBlock('WEEK 1\nMONDAY\nx | y | 1x1\nWEEK 1\nMONDAY\nx | y | 1x1').errors.join(' ')).toMatch(/more than once/)
    expect(parseBlock('WEEK 1\nMONDAY\nx | y | 1x1\nWEEK 2').errors.join(' ')).toMatch(/Week 2 has no exercises/)
  })
  it('reports text before the first week header', () => {
    expect(parseBlock('MONDAY\nWEEK 1\nMONDAY\nx | y | 1x1').errors[0]).toMatch(/before the first WEEK/)
  })
})

describe('block labels', () => {
  it('labels a row and carries row metadata', () => {
    const b = parseBlock(FOUR)
    const meta = blockRowMeta(b, 2)
    expect(meta).toEqual({ block_name: 'Pre-Season Build', block_week: 3, block_length: 4, phase: 'Intensification' })
    expect(blockLabel(blockInfo(meta)!)).toBe('Week 3 of 4 · Intensification')
  })
  it('returns null for a row that is not in a block', () => {
    expect(blockInfo({ block_week: null, block_length: null })).toBeNull()
    expect(blockInfo(null)).toBeNull()
  })
})
