// Writes docs/Salzman_Exercise_Library_For_Claude.md from the built-in library in lib/exerciseLibrary.ts.
// No database access: coach-added (custom) exercises and in-app edits live in Supabase and are NOT included.
// Retired (deprecated) exercises are left out, as in the pickers. Older names (aliases) are listed next to the
// current name so a pasted program that uses one still makes sense.
//
// Usage: node scripts/export-library-markdown.mjs

import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const src = fs.readFileSync(path.join(ROOT, 'lib', 'exerciseLibrary.ts'), 'utf8')

const start = src.indexOf('export const BUILT_IN_EXERCISES')
const open = src.indexOf('= [', start) + 2
const end = src.indexOf('\n]', open)
const exercises = new Function(`return ${src.slice(open, end + 2)}`)()
const version = src.match(/LIBRARY_VERSION = '([^']+)'/)?.[1] ?? 'unknown'
const lastCleaned = src.match(/LIBRARY_LAST_CLEANED = '([^']+)'/)?.[1] ?? 'unknown'

const CATEGORY_ORDER = ['Pre-Throwing', 'Throwing', 'Post-Throwing', 'Speed/Power', 'Main Exercises', 'Accessory', 'Recovery']
const live = exercises.filter(e => !e.deprecated)

const lines = [
  '# Salzman Baseball exercise library (for Claude)',
  '',
  `library_version: ${version}`,
  `last_cleaned: ${lastCleaned}`,
  `exercises: ${live.length} (retired exercises are not listed)`,
  '',
  'Use the names below exactly (capital letters do not matter). An "also accepted as" name is an older name that still works.',
  '',
  'Paste format, one exercise per line:',
  '',
  '    DAY | Category | Exercise Name | Sets x Reps @ Load',
  '',
  'Categories: ' + CATEGORY_ORDER.join(', ') + '.',
  'CNS = central nervous system load (how heavy the exercise is on it): Low, Moderate or High.',
  '',
]
for (const cat of CATEGORY_ORDER) {
  const inCat = live.filter(e => e.category === cat).sort((a, b) => a.name.localeCompare(b.name))
  if (!inCat.length) continue
  lines.push(`## ${cat} (${inCat.length})`, '')
  for (const e of inCat) {
    const also = e.aliases?.length ? ` (also accepted as: ${e.aliases.join(', ')})` : ''
    lines.push(`- **${e.name}**${also}. CNS ${e.cns}. ${String(e.description).trim()}`)
  }
  lines.push('')
}
const out = path.join(ROOT, 'docs', 'Salzman_Exercise_Library_For_Claude.md')
fs.writeFileSync(out, lines.join('\n'))
console.log(`wrote ${out}: ${live.length} exercises`)
