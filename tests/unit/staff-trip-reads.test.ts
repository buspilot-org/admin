// A trip's vehicle and progress are for staff only (buspilot-org/server#87):
// the API roles cannot select trip_instance.progress_m,
// trip_instance.vehicle_id or trip.vehicle_id, so `select *` on these tables
// fails. The Office reads them through the views staff_trip_instance and
// staff_trip. This guard fails when a read of the tables asks for them again.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === 'types' ? [] : sourceFiles(path)
    return /\.(vue|ts)$/.test(name) ? [path] : []
  })
}

/** Each `.from('trip')` / `.from('trip_instance')` call with the text up to the end of its statement. */
function tableReads(source: string): string[] {
  const reads: string[] = []
  for (const m of source.matchAll(/\.from\(\s*['"](trip|trip_instance)['"]\s*\)/g)) {
    const rest = source.slice(m.index)
    const end = rest.search(/\n\s*\n|;\s*\n|\)\s*,\s*\n\s*(supabase|driver|loadSchedule|calendarsRunningOn)\b/)
    reads.push(end === -1 ? rest : rest.slice(0, end))
  }
  return reads
}

describe('trip vehicle and progress are read through the staff views', () => {
  const files = sourceFiles(join(__dirname, '../../app'))

  it('finds the source files', () => {
    expect(files.length).toBeGreaterThan(20)
  })

  for (const file of files) {
    const reads = tableReads(readFileSync(file, 'utf8'))
    if (reads.length === 0) continue
    it(`${file.replace(/^.*\/app\//, 'app/')}: no select *, vehicle_id or progress_m on trip or trip_instance`, () => {
      for (const read of reads) {
        // A select list must be a literal, so this check can see it.
        expect(read).not.toMatch(/\.select\(\s*\)|\.select\(\s*[^'"`\s]|\.select\(\s*['"`]\s*\*|vehicle_id|progress_m/)
      }
    })
  }
})
