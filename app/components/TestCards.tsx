'use client'

// The video tests (CMJ, Hop Test, Plyo Push-Up, Depth Jump, Mobility Range) as tappable cards, shown at the top of the
// combined "Benchmarks" view on both the coach and athlete pages. Tapping a card opens that test's tool
// (the page decides what that means). Each card says plainly what the test is and shows the most recent
// result, with its date, so the athlete or coach can see where they stand before opening it.
//
// CMJ = countermovement jump: a quick dip, then a maximal jump. RSI = reactive strength index: how
// quickly a jump is produced after landing.

export type TestKey = 'cmj' | 'hop' | 'pushup' | 'depth' | 'mobility'

export type TestCardInfo = {
  key: TestKey
  title: string
  blurb: string            // one plain line: what the test is
  latest: string | null    // e.g. "15.2 in jump height"; null when never tested
  latestDate: string | null
  count: number
}

const C = {
  bg2: '#161b22', bg3: '#1c2333', border: '#30363d',
  gold: '#e8b84b', blue: '#58a6ff', text: '#e6edf3', textMuted: '#7d8590', textDim: '#484f58', white: '#ffffff',
}

export default function TestCards({ items, onOpen }: { items: TestCardInfo[]; onOpen: (key: TestKey) => void }) {
  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ fontSize: 11, color: C.textMuted, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '1px', marginBottom: 8 }}>
        Tests you can run from video
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 10 }}>
        {items.map(it => (
          <button key={it.key} onClick={() => onOpen(it.key)} aria-label={`Open the ${it.title} test`}
            style={{ textAlign: 'left', background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 12, padding: 14, cursor: 'pointer', color: C.text, minHeight: 44 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: C.white, marginBottom: 2 }}>{it.title}</div>
            <div style={{ fontSize: 11, color: C.textMuted, lineHeight: 1.4, marginBottom: 8 }}>{it.blurb}</div>
            {it.latest ? (
              <>
                <div style={{ fontSize: 15, fontWeight: 700, color: C.gold }}>{it.latest}</div>
                <div style={{ fontSize: 11, color: C.textDim }}>
                  Last tested {it.latestDate ?? 'earlier'}{it.count > 1 ? ` · ${it.count} tests` : ''}
                </div>
              </>
            ) : (
              <div style={{ fontSize: 12, color: C.textDim }}>Not tested yet</div>
            )}
            <div style={{ fontSize: 12, color: C.blue, fontWeight: 600, marginTop: 8 }}>Open the test →</div>
          </button>
        ))}
      </div>
    </div>
  )
}

/** Back link shown above a test's tool, returning to the combined Benchmarks view. */
export function BackToBenchmarks({ onClick }: { onClick: () => void }) {
  return (
    <button onClick={onClick}
      style={{ background: 'transparent', border: 'none', color: C.blue, fontSize: 13, cursor: 'pointer', padding: '4px 0', marginBottom: 12, minHeight: 32 }}>
      ← Back to Benchmarks
    </button>
  )
}
