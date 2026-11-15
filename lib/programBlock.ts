// Multi-week program templates ("blocks"), e.g. a 4-week pre-season block.
//
// A block is ordinary program text with week headers added. The exercise lines are the same
// "Category | Exercise | Prescription" rows the single-week import already understands; this file only
// splits a block into its weeks and labels them. It has no database or React code so it can be tested.
//
//   BLOCK: Pre-Season Build        (optional name)
//   WEEK 1 | Accumulation          (phase name after the week number is optional)
//   MONDAY
//   Main Exercises | Trap Bar Deadlift | 3x3 @ RPE 8
//   ...
//   WEEK 2 | Accumulation
//   ...
//
// Lines starting with "#" are comments and are ignored. Text with no WEEK header is a normal
// single-week program and is left to the existing import.

export type BlockWeek = { week: number; phase: string | null; lines: string[] }
export type ParsedBlock = { blockName: string | null; weeks: BlockWeek[]; errors: string[] }

export const MAX_BLOCK_WEEKS = 12

const WEEK_HEADER = /^week\s*(\d+)\s*(?:[|:—–-]\s*(.*))?$/i
const BLOCK_HEADER = /^block\s*:\s*(.+)$/i

export function parseBlock(text: string): ParsedBlock {
  const out: ParsedBlock = { blockName: null, weeks: [], errors: [] }
  let current: BlockWeek | null = null
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const blockMatch = line.match(BLOCK_HEADER)
    if (blockMatch && !current) { out.blockName = blockMatch[1].trim() || null; continue }
    const weekMatch = line.match(WEEK_HEADER)
    if (weekMatch) {
      current = { week: parseInt(weekMatch[1], 10), phase: (weekMatch[2] || '').trim() || null, lines: [] }
      out.weeks.push(current)
      continue
    }
    if (!current) { out.errors.push(`Text before the first WEEK header was ignored: "${line.slice(0, 50)}"`); continue }
    current.lines.push(line)
  }
  if (out.weeks.length === 0) { out.errors = []; return out } // not a block: a plain single-week program

  const numbers = out.weeks.map(w => w.week)
  if (new Set(numbers).size !== numbers.length) out.errors.push('A week number appears more than once.')
  if (numbers.some((n, i) => n !== i + 1)) out.errors.push('Weeks must be numbered 1, 2, 3, ... in order with none missing.')
  if (out.weeks.length > MAX_BLOCK_WEEKS) out.errors.push(`A block can have at most ${MAX_BLOCK_WEEKS} weeks.`)
  const empty = out.weeks.filter(w => w.lines.length === 0).map(w => w.week)
  if (empty.length) out.errors.push(`Week ${empty.join(', ')} has no exercises.`)
  return out
}

// What a saved program row says about where it sits in a block (null when it is not part of one).
export type BlockInfo = { blockName: string | null; week: number; of: number; phase: string | null }

type ProgramRowLike = { block_week?: number | null; block_length?: number | null; block_name?: string | null; phase?: string | null } | null | undefined

export function blockInfo(row: ProgramRowLike): BlockInfo | null {
  if (!row || !row.block_week || !row.block_length) return null
  return { blockName: row.block_name || null, week: row.block_week, of: row.block_length, phase: row.phase || null }
}

// "Week 2 of 4 · Accumulation"
export function blockLabel(info: BlockInfo): string {
  return `Week ${info.week} of ${info.of}${info.phase ? ` · ${info.phase}` : ''}`
}

// Turns a 4-week block into the dated rows to write: one per week, starting at `startMonday`.
export function blockRowMeta(block: ParsedBlock, weekIndex: number) {
  const w = block.weeks[weekIndex]
  return { block_name: block.blockName, block_week: w.week, block_length: block.weeks.length, phase: w.phase }
}
