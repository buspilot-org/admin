import type { Database } from '~/types/database.types'
import type { SupportGrant } from '~/utils/support'

/**
 * The selected operator's open support grant (office#96), shared by the
 * banner and the support page. Staff read grants (RLS); best effort: on an
 * error or an older server there is simply no banner.
 */
export function useSupportAccess() {
  const supabase = useSupabaseClient<Database>()
  const op = useOperator()
  const grant = useState<SupportGrant | null>('support-grant', () => null)
  const loadedFor = useState<string | null>('support-grant-for', () => null)

  async function reload() {
    const operatorId = op.currentId.value
    if (!operatorId) {
      grant.value = null
      loadedFor.value = null
      return
    }
    const { data, error } = await supabase.from('support_access')
      .select('id, granted_at, valid_until, ended_at')
      .eq('operator_id', operatorId)
      .is('ended_at', null)
      .gt('valid_until', new Date().toISOString())
      .order('valid_until', { ascending: false })
      .limit(1)
    if (operatorId !== op.currentId.value) return
    grant.value = error ? null : openGrant(data ?? [], new Date())
    loadedFor.value = operatorId
  }

  // Only for the operator it was loaded for.
  const current = computed(() => (loadedFor.value === op.currentId.value ? grant.value : null))
  return { grant: current, reload }
}
