// Demonstration videos for the built-in throwing drills, keyed by exercise id.
//
// These are defaults that ship with the app, so the links work without anyone having to attach
// them one at a time. A link saved in the database (the exercise_videos table, set from the
// video box on an exercise) always wins over a default here, so the coach can still replace any
// of them from the app. sql/throwing_drill_videos.sql writes the same links to the database if
// they should live there instead.
export const DEFAULT_DRILL_VIDEOS: Record<string, string> = {
  td_001: 'https://www.youtube.com/watch?v=ykbnzPTbDuI', // Two Knee Throw
  td_002: 'https://www.youtube.com/watch?v=g9g-VAI1KO4', // One Knee Throw
  td_003: 'https://www.youtube.com/watch?v=kDLF_fClvMY', // Rocker Drill
  td_005: 'https://www.youtube.com/watch?v=KuABZZAWL4o', // Split Stance Throw
  td_006: 'https://www.youtube.com/watch?v=UMeYM4IGUaA', // Walk Away Throw
  td_007: 'https://www.youtube.com/watch?v=VsNSfUhMNcc', // Toss Up Throw
  td_008: 'https://www.youtube.com/watch?v=4FVb5OlBt9k', // Forward Hop Throw
  td_012: 'https://www.youtube.com/watch?v=GWc5SyhQWsM', // Toss Up with Leg Lift
  td_017: 'https://www.youtube.com/watch?v=M_5PBXfLAuU', // Walking Windup
  td_020: 'https://www.youtube.com/watch?v=fIxSuzmDEjU', // Drop Step Throw
  td_021: 'https://www.youtube.com/watch?v=4JHy0dFWqAs', // Anterior Hop Throw
  td_022: 'https://www.youtube.com/watch?v=A1m3Wug9QR8', // Posterior Hop Throw
  td_029: 'https://www.youtube.com/watch?v=Xc_c17Ji5b0', // Ten Toes
  td_030: 'https://www.youtube.com/watch?v=O4jbDGmxeMw', // Trace Throws
  td_031: 'https://www.youtube.com/shorts/kWZ_zczreww', // Snap Throws
  td_032: 'https://www.youtube.com/shorts/BXbUe8bHap8', // Split Stance Snap Throws
  td_033: 'https://www.youtube.com/shorts/9b7v8kvvKL0', // Reverse Stationary Throws
  td_034: 'https://www.youtube.com/shorts/qCvo_M7ihno', // Stepovers
  td_035: 'https://www.youtube.com/shorts/M1rJJ_7Q_Ik', // Stomp and Step Overs
  td_036: 'https://www.youtube.com/shorts/4HuVeVFp1oU', // Slide Steps
}
