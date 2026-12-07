import { describe, it, expect } from 'vitest'
import { parseSupersetLabel, displayOrder, supersetInstruction } from './superset'

describe('parseSupersetLabel', () => {
  it('accepts A1 and common variants', () => {
    expect(parseSupersetLabel('A1')).toBe('A1')
    expect(parseSupersetLabel('a2')).toBe('A2')
    expect(parseSupersetLabel(' B-1 ')).toBe('B1')
    expect(parseSupersetLabel('C 3')).toBe('C3')
  })
  it('rejects anything else', () => {
    expect(parseSupersetLabel('')).toBeNull()
    expect(parseSupersetLabel(undefined)).toBeNull()
    expect(parseSupersetLabel('slow eccentric')).toBeNull()
    expect(parseSupersetLabel('AA1')).toBeNull()
    expect(parseSupersetLabel('1A')).toBeNull()
  })
})

describe('displayOrder', () => {
  const ex = (name: string, ss?: string) => ({ name, ss })

  it('keeps plain lists in order with no groups', () => {
    const out = displayOrder([ex('x'), ex('y')])
    expect(out.map(e => e.item.name)).toEqual(['x', 'y'])
    expect(out.every(e => e.group === null)).toBe(true)
  })

  it('groups a superset and marks its start and end', () => {
    const out = displayOrder([ex('Squat', 'A1'), ex('Pull-Apart', 'A2'), ex('Plank')])
    expect(out.map(e => e.item.name)).toEqual(['Squat', 'Pull-Apart', 'Plank'])
    expect(out[0]).toMatchObject({ group: 'A', groupStart: true, groupEnd: false, groupSize: 2, label: 'A1' })
    expect(out[1]).toMatchObject({ group: 'A', groupStart: false, groupEnd: true, label: 'A2' })
    expect(out[2].group).toBeNull()
  })

  it('pulls separated members together and sorts by number, keeping original indexes', () => {
    const out = displayOrder([ex('A2 move', 'A2'), ex('Solo'), ex('A1 move', 'A1')])
    expect(out.map(e => e.item.name)).toEqual(['A1 move', 'A2 move', 'Solo'])
    expect(out.map(e => e.idx)).toEqual([2, 0, 1])
  })

  it('treats a letter used once as a normal exercise', () => {
    const out = displayOrder([ex('Only', 'A1'), ex('Other')])
    expect(out[0].group).toBeNull()
    expect(out[0].label).toBeNull()
  })

  it('handles a tri-set and two separate supersets', () => {
    const out = displayOrder([ex('a', 'A1'), ex('b', 'B1'), ex('c', 'A2'), ex('d', 'B2'), ex('e', 'A3')])
    expect(out.map(e => e.item.name)).toEqual(['a', 'c', 'e', 'b', 'd'])
    expect(out[0].groupSize).toBe(3)
  })
})

describe('supersetInstruction', () => {
  it('writes plain directions', () => {
    expect(supersetInstruction([{ label: 'A1' }, { label: 'A2' }])).toBe('Do A1, then A2, then rest. Repeat for each set.')
    expect(supersetInstruction([{ label: 'B1' }, { label: 'B2' }, { label: 'B3' }])).toBe('Do B1, then B2, then B3, then rest. Repeat for each set.')
  })
})
