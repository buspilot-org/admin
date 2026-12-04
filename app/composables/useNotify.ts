import { limitMessage, limitProblem } from '~/utils/limits'

export interface Notice {
  id: number
  text: string
  color: 'success' | 'error' | 'info'
}

/**
 * Snackbar messages. Errors from Supabase are shown with their message (no
 * personal data in them), except the server's limits, which get a plain
 * message of their own.
 */
export function useNotify() {
  const notices = useState<Notice[]>('notices', () => [])
  const { t, locale } = useI18n()
  const next = useState('notice-seq', () => 0)

  function push(text: string, color: Notice['color']) {
    notices.value = [...notices.value, { id: ++next.value, text, color }]
  }

  return {
    notices,
    success: (text: string) => push(text, 'success'),
    info: (text: string) => push(text, 'info'),
    /** A refusal explained in plain words (no "try again"). */
    problem: (text: string) => push(text, 'error'),
    error: (err: unknown) => {
      const limit = limitProblem(err)
      if (limit) return push(limitMessage(limit, t, locale.value), 'error')
      const message = err && typeof err === 'object' && 'message' in err ? String((err as { message: unknown }).message) : String(err)
      push(t('common.error', { message }), 'error')
    },
    dismiss: (id: number) => {
      notices.value = notices.value.filter(n => n.id !== id)
    },
  }
}
