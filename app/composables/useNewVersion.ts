/** True once a newer Office build is deployed than the one running in this tab (office#80). */
export function useNewVersion() {
  return useState<boolean>('new-version', () => false)
}
