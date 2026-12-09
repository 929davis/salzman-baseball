// Superset labels for program exercises. A label is a letter plus a position number: "A1", "A2",
// "B1" ... Exercises that share a letter, in the same day and section, form one superset.
// The label is stored on the program item as `ss`, so no database change is needed (programs
// are saved as JSON). Used by the import (parse), the week copy (serialize), and both pages.

// Accepts "A1", "a1", "A-1", "A 1", and the same with a "SS" or "Superset" in front ("SS A1",
// "Superset: A1"); returns "A1" or null when it is not a superset label.
export function parseSupersetLabel(raw: string | null | undefined): string | null {
  if (!raw) return null
  const m = raw.trim().match(/^(?:(?:ss|superset)\s*[:\-]?\s*)?([A-Za-z])\s*-?\s*(\d{1,2})$/i)
  if (!m) return null
  return `${m[1].toUpperCase()}${parseInt(m[2], 10)}`
}

// Claude can write the label in two places: the optional 4th field of a line
// ("Main Exercises | Goblet Squat | 3x8 @ RPE 7 | A1"), or glued to the front of the exercise name
// ("A1. Goblet Squat", "A1: Goblet Squat", "A1) Goblet Squat"). Returns the clean exercise name
// and the label, so the name can still be matched against the library exactly. The 4th field wins
// if both are present. A delimiter is required after the label, so a real name is never mistaken
// for one.
export function splitSupersetLabel(exName: string, fourthField?: string | null): { name: string; ss: string | null } {
  const fromField = parseSupersetLabel(fourthField)
  const m = exName.trim().match(/^([A-Za-z]\s*-?\s*\d{1,2})\s*[.:)–-]\s*(.+)$/)
  if (m) {
    const fromName = parseSupersetLabel(m[1])
    if (fromName) return { name: m[2].trim(), ss: fromField ?? fromName }
  }
  return { name: exName.trim(), ss: fromField }
}

const letterOf = (label: string | null | undefined) => (parseSupersetLabel(label) ?? '').charAt(0)
const numberOf = (label: string | null | undefined) => parseInt((parseSupersetLabel(label) ?? 'A0').slice(1), 10)

export type DisplayEntry<T> = {
  item: T
  idx: number            // position in the original list (edit and delete use this)
  label: string | null   // "A1" when this exercise is part of a real superset, else null
  group: string | null   // the letter, when part of a real superset
  groupStart: boolean
  groupEnd: boolean
  groupSize: number
}

// Orders a day/section list for display so each superset sits together, at the position of its
// first member and sorted by its numbers. A letter used by only one exercise is not a superset:
// that exercise shows as a normal one.
export function displayOrder<T extends { ss?: string | null }>(items: T[]): DisplayEntry<T>[] {
  const counts: Record<string, number> = {}
  items.forEach(it => { const l = letterOf(it.ss); if (l) counts[l] = (counts[l] || 0) + 1 })
  const real = (it: T) => { const l = letterOf(it.ss); return l && counts[l] > 1 ? l : '' }

  const out: DisplayEntry<T>[] = []
  const done = new Set<number>()
  items.forEach((it, i) => {
    if (done.has(i)) return
    const l = real(it)
    if (!l) {
      done.add(i)
      out.push({ item: it, idx: i, label: null, group: null, groupStart: false, groupEnd: false, groupSize: 1 })
      return
    }
    const members = items
      .map((m, idx) => ({ m, idx }))
      .filter(x => real(x.m) === l)
      .sort((a, b) => numberOf(a.m.ss) - numberOf(b.m.ss) || a.idx - b.idx)
    members.forEach((x, k) => {
      done.add(x.idx)
      out.push({
        item: x.m, idx: x.idx, label: parseSupersetLabel(x.m.ss), group: l,
        groupStart: k === 0, groupEnd: k === members.length - 1, groupSize: members.length,
      })
    })
  })
  return out
}

// Plain-language instruction line shown above a superset on the athlete page.
export function supersetInstruction(entries: { label: string | null }[]): string {
  const labels = entries.map(e => e.label).filter(Boolean) as string[]
  if (labels.length < 2) return ''
  const order = labels.length === 2 ? `${labels[0]}, then ${labels[1]}` : `${labels.slice(0, -1).join(', then ')}, then ${labels[labels.length - 1]}`
  return `Do ${order}, then rest. Repeat for each set.`
}
