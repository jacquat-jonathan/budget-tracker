import { describe, expect, it } from 'vitest'
import { lastRelease, problems } from './check-migrations.mjs'

const released = ['supabase/migrations/20261101_a.sql', 'supabase/migrations/20261102_b.sql']

describe('released migrations are frozen', () => {
  it('compares with the highest version tag, by number', () => {
    expect(lastRelease(['v0.9.0', 'v0.10.0', 'v0.2.11', 'vnext'])).toBe('v0.10.0')
    expect(lastRelease(['vnext'])).toBeNull()
  })

  it('refuses an edited or deleted file', () => {
    expect(problems(released, [{ status: 'M', path: released[0] }])).toHaveLength(1)
    expect(problems(released, [{ status: 'D', path: released[1] }])).toHaveLength(1)
  })

  it('accepts a new file only after the released ones', () => {
    expect(
      problems(released, [{ status: 'A', path: 'supabase/migrations/20261103_c.sql' }]),
    ).toEqual([])
    expect(
      problems(released, [{ status: 'A', path: 'supabase/migrations/20261101_z.sql' }]),
    ).toHaveLength(1)
  })
})
