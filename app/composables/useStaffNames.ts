// Staff display names as far as the console can see them. The schema has no
// staff directory for the console yet (server follow-up), but checklist
// records keep a copy of the person's display name; owners and editors can
// read them (RLS). Unknown people fall back to a short id label.
import type { Database } from '~/types/database.types'

export function useStaffNames() {
  const supabase = useSupabaseClient<Database>()
  const user = useSupabaseUser()
  const { t } = useI18n()
  const names = shallowRef<Map<string, string>>(new Map())

  /** Loads names from the operator's newest records (best effort: errors leave the id labels). */
  async function load(operatorId: string, isStale: () => boolean = () => false) {
    const { data, error } = await supabase
      .from('checklist_record')
      .select('user_id, user_name, checked_at')
      .eq('operator_id', operatorId)
      .not('user_name', 'is', null)
      .order('checked_at', { ascending: false })
      .limit(1000)
    if (isStale() || error) return
    names.value = namesFromRecords(data ?? [])
  }

  /** Adds names from records a page loaded anyway. */
  function addFrom(records: readonly { user_id: string | null, user_name: string | null, checked_at: string }[]) {
    const merged = new Map(names.value)
    for (const [id, name] of namesFromRecords(records)) merged.set(id, name)
    names.value = merged
  }

  const label = (userId: string | null) => personLabel(userId, names.value, user.value?.sub ?? null, {
    you: t('drivers.you'),
    // Neutral: the person may be an owner or editor (for example "confirmed by").
    driver: t('drivers.staffMember'),
    unknown: t('drivers.unknown'),
  })

  return { names, load, addFrom, label }
}
