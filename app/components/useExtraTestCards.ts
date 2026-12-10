'use client'
import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { TestCardInfo } from '@/app/components/TestCards'
import { findMeasure } from '@/lib/mobility'

// Cards for the Depth Jump and Mobility Range tests. They load their own latest result so the pages that
// show the Tests & Benchmarks cards (coach and athlete) only have to add these to their list.
export function useExtraTestCards(pitcherId: string | undefined): TestCardInfo[] {
  const [cards, setCards] = useState<TestCardInfo[]>([])
  useEffect(() => {
    if (!pitcherId) return
    let alive = true
    const supabase = createClient()
    Promise.all([
      supabase.from('depth_jump_results').select('test_date,rsi_m_per_s,jump_height_in').eq('pitcher_id', pitcherId).order('created_at', { ascending: false }).limit(50),
      supabase.from('mobility_rom_results').select('test_date,screen_key,angle_deg').eq('pitcher_id', pitcherId).order('created_at', { ascending: false }).limit(50),
    ]).then(([dj, mob]) => {
      if (!alive) return
      const d = dj.data ?? [], m = mob.data ?? []
      setCards([
        {
          key: 'depth', title: 'Depth Jump', blurb: 'Step off a box, land, and jump back up fast. Shows ground contact time and RSI.',
          latest: d[0] ? `RSI ${Number(d[0].rsi_m_per_s).toFixed(2)} m/s` : null, latestDate: d[0]?.test_date ?? null, count: d.length,
        },
        {
          key: 'mobility', title: 'Mobility Range', blurb: 'Film a mobility screen and see the joint angle, with a comparison to your last test.',
          latest: m[0] ? `${findMeasure(m[0].screen_key)?.label ?? 'Mobility'} ${Math.round(Number(m[0].angle_deg))}°` : null,
          latestDate: m[0]?.test_date ?? null, count: m.length,
        },
      ])
    }).catch(() => {
      // The tables may not exist yet (the SQL has not been run). The cards still open the tools.
      if (alive) setCards([
        { key: 'depth', title: 'Depth Jump', blurb: 'Step off a box, land, and jump back up fast. Shows ground contact time and RSI.', latest: null, latestDate: null, count: 0 },
        { key: 'mobility', title: 'Mobility Range', blurb: 'Film a mobility screen and see the joint angle, with a comparison to your last test.', latest: null, latestDate: null, count: 0 },
      ])
    })
    return () => { alive = false }
  }, [pitcherId])
  // Before the first load finishes, still show the two cards so the layout does not jump.
  return cards.length ? cards : [
    { key: 'depth', title: 'Depth Jump', blurb: 'Step off a box, land, and jump back up fast. Shows ground contact time and RSI.', latest: null, latestDate: null, count: 0 },
    { key: 'mobility', title: 'Mobility Range', blurb: 'Film a mobility screen and see the joint angle, with a comparison to your last test.', latest: null, latestDate: null, count: 0 },
  ]
}
