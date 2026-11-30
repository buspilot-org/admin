<script setup lang="ts">
// QR codes for public places on a route's page (office#40): print a sheet
// for the route or one of its stops, the printed sheets with their scans
// (totals per day only, server#65), and changing a code that leaked
// (revoke_public_code, server#70). Private routes get one sentence on why
// there is nothing to print: they use invite codes.
import type { Database } from '~/types/database.types'
import type { PrintedSheet, PrintTarget } from '~/components/PrintSheetDialog.vue'
import type { ScanRow, ScanSummary } from '~/utils/printSheet'

type CodeRow = Database['public']['Tables']['public_code']['Row']
type SheetRow = Database['public']['Tables']['print_sheet']['Row']

const props = defineProps<{
  routeId: string
  routeName: unknown
  /** The route's stops (each once), in pattern order. */
  stops: { id: string, name: unknown }[]
  visibility: string
  active: boolean
}>()

const { t } = useI18n()
const supabase = useSupabaseClient<Database>()
const config = useRuntimeConfig()
const op = useOperator()
const text = useText()
const notify = useNotify()

const isPublic = computed(() => props.visibility === 'public' && props.active)
const codes = shallowRef<CodeRow[]>([])
const sheets = shallowRef<SheetRow[]>([])
const scans = shallowRef<ScanRow[]>([])
const loadError = ref<string | null>(null)
/** Stop codes that work through another public route (asked only on a route that is not public). */
const liveElsewhere = shallowRef<Set<string>>(new Set())
const today = ref('')
// Each load() gets a number; an answer to an older load is dropped.
let generation = 0
/** PostgREST returns at most this many rows per request (max_rows). */
const PAGE = 1000

const dialog = ref(false)
const target = ref<PrintTarget | null>(null)
const reprintSheet = ref<PrintedSheet | null>(null)
const reprintLabel = ref<string | null>(null)
const perDay = ref<SheetRow | null>(null)
const toDelete = ref<SheetRow | null>(null)
const toRevoke = ref<CodeRow | null>(null)
const busy = ref(false)

const stopIds = computed(() => props.stops.map(s => s.id))

/** All scan rows of [ids], page by page (one row per sheet and day, so they add up). */
async function loadScans(ids: string[]): Promise<ScanRow[]> {
  const rows: ScanRow[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('print_sheet_scan')
      .select('sheet_id, day, scans')
      .in('sheet_id', ids)
      .order('sheet_id')
      .order('day')
      .range(from, from + PAGE - 1)
    if (error) throw error
    rows.push(...data)
    if (data.length < PAGE) return rows
  }
}

async function load() {
  const gen = ++generation
  loadError.value = null
  today.value = dateInTimeZone(new Date(), op.timezone.value)
  // Sheets and codes of the route and of its stops (a stop's sheets show on
  // every route that serves it). UUIDs only, so the filter is safe to build.
  const filter = [`route_id.eq.${props.routeId}`, ...(stopIds.value.length ? [`stop_id.in.(${stopIds.value.join(',')})`] : [])].join(',')
  const [c, s] = await Promise.all([
    supabase.from('public_code').select('*').or(filter).is('revoked_at', null),
    supabase.from('print_sheet').select('*').or(filter).order('created_at', { ascending: false }),
  ])
  if (gen !== generation) return
  if (c.error || s.error) {
    loadError.value = (c.error ?? s.error)!.message
    return
  }
  try {
    // On a route that is not public, a stop's code still works while another
    // public route serves the stop (server: public_routes_of_stop).
    const stopCodes = isPublic.value ? [] : c.data.filter(x => x.stop_id).map(x => x.code)
    const [rows, live] = await Promise.all([
      s.data.length ? loadScans(s.data.map(x => x.id)) : Promise.resolve([]),
      Promise.all(stopCodes.map(async (code) => {
        const { data, error } = await supabase.rpc('resolve_public_code', { p_code: code })
        if (error) throw error
        return data.length > 0 ? code : null
      })),
    ])
    if (gen !== generation) return
    codes.value = c.data
    sheets.value = s.data
    scans.value = rows
    liveElsewhere.value = new Set(live.filter((x): x is string => !!x))
  }
  catch (err) {
    if (gen === generation) loadError.value = err instanceof Error ? err.message : String((err as { message?: string }).message ?? err)
  }
}
watch(() => [props.routeId, stopIds.value.join(','), op.operator.value?.id, isPublic.value], load, { immediate: true })

const activeCodes = computed(() => new Set(codes.value.map(c => c.code)))
/** Codes whose page is shown now: all of them on a public route, else stop codes that another public route keeps. */
const liveCodes = computed(() => new Set(codes.value.filter(c => isPublic.value || liveElsewhere.value.has(c.code)).map(c => c.code)))
const stateOf = (row: SheetRow) => sheetState(row.code, activeCodes.value, liveCodes.value.has(row.code))
const summary = computed(() => summarizeScans(scans.value, today.value))
const empty: ScanSummary = { last7: 0, last30: 0, total: 0, days: [] }
const stopName = computed(() => new Map(props.stops.map(s => [s.id, s.name])))

function targetOf(row: { route_id: string | null, stop_id: string | null }): PrintTarget | null {
  if (row.route_id) return { kind: 'route', id: row.route_id, name: props.routeName }
  if (row.stop_id && stopName.value.has(row.stop_id)) return { kind: 'stop', id: row.stop_id, name: stopName.value.get(row.stop_id) }
  return null
}
function forLabel(row: { route_id: string | null, stop_id: string | null }): string {
  if (row.route_id) return t('publicQr.routeFor')
  return t('publicQr.stopFor', { name: text(stopName.value.get(row.stop_id ?? '')) })
}
function address(row: CodeRow): string {
  return shortAddress(String(config.public.publicSiteUrl), row.kind === 'route' ? 'route' : 'stop', row.code)
}

function printNew(tg: PrintTarget, label: string | null = null) {
  target.value = tg
  reprintSheet.value = null
  reprintLabel.value = label
  dialog.value = true
}
function printAgain(row: SheetRow) {
  const tg = targetOf(row)
  if (!tg) return
  if (stateOf(row) === 'retired') {
    // The old code is gone for good: a new sheet with the new code, same place.
    printNew(tg, row.label)
    return
  }
  target.value = tg
  reprintSheet.value = { id: row.id, code: row.code, label: row.label, created_at: row.created_at }
  reprintLabel.value = null
  dialog.value = true
}

async function deleteSheet() {
  const row = toDelete.value
  if (!row || busy.value) return
  busy.value = true
  const { error } = await supabase.from('print_sheet').delete().eq('id', row.id)
  busy.value = false
  toDelete.value = null
  if (error) return notify.error(error)
  notify.success(t('common.deleted'))
  await load()
}

async function revoke() {
  const row = toRevoke.value
  if (!row || busy.value) return
  busy.value = true
  const { data, error } = await supabase.rpc('revoke_public_code', { p_code: row.code })
  busy.value = false
  toRevoke.value = null
  if (error) notify.error(error)
  else if (data) notify.success(t('publicQr.newCodeDone', { address: shortAddress(String(config.public.publicSiteUrl), row.kind === 'route' ? 'route' : 'stop', data) }))
  await load()
}

const sheetsOfCode = (code: string) => sheets.value.filter(s => s.code === code).length
function revokeText(row: CodeRow): string {
  const n = sheetsOfCode(row.code)
  return n > 0 ? t('publicQr.newCodeText', { address: address(row), n }, n) : t('publicQr.newCodeTextNone', { address: address(row) })
}
const codeName = (row: CodeRow) => (row.route_id ? text(props.routeName) : text(stopName.value.get(row.stop_id ?? '')))
// Codes in the order of the page: the route, then its stops.
const sortedCodes = computed(() => {
  const order = new Map<string, number>([[props.routeId, -1], ...props.stops.map((s, i) => [s.id, i] as [string, number])])
  return codes.value.filter(c => liveCodes.value.has(c.code)).sort((a, b) => (order.get(a.route_id ?? a.stop_id ?? '') ?? 999) - (order.get(b.route_id ?? b.stop_id ?? '') ?? 999))
})
const stateColor = { working: 'success', retired: 'default', not_public: 'warning' } as const
const printedDate = (row: SheetRow) => dateInTimeZone(new Date(row.created_at), op.timezone.value)
</script>

<template>
  <v-card border flat class="mt-6" data-testid="public-qr">
    <v-card-title class="text-subtitle-1">{{ t('publicQr.title') }}</v-card-title>
    <v-card-text>
      <v-alert v-if="loadError" type="error" variant="tonal" density="compact" class="mb-4">{{ t('common.loadFailed', { message: loadError }) }}</v-alert>

      <template v-if="isPublic">
        <p class="mb-4">{{ t('publicQr.intro') }}</p>
        <div class="d-flex flex-wrap ga-2 mb-6">
          <v-btn color="primary" variant="flat" prepend-icon="mdi-qrcode" data-testid="print-route" @click="printNew({ kind: 'route', id: routeId, name: routeName })">
            {{ t('publicQr.printRoute') }}
          </v-btn>
          <v-menu v-if="stops.length > 0">
            <template #activator="{ props: menu }">
              <v-btn v-bind="menu" variant="tonal" prepend-icon="mdi-map-marker" append-icon="mdi-menu-down" data-testid="print-stop">
                {{ t('publicQr.printStop') }}
              </v-btn>
            </template>
            <v-list density="compact">
              <v-list-item v-for="s in stops" :key="s.id" :title="text(s.name)" @click="printNew({ kind: 'stop', id: s.id, name: s.name })" />
            </v-list>
          </v-menu>
        </div>
      </template>
      <p v-else class="mb-4" data-testid="public-qr-private">{{ t(active ? 'publicQr.privateRoute' : 'publicQr.inactiveRoute') }}</p>

      <template v-if="sheets.length > 0 || isPublic">
        <div class="text-subtitle-2 mb-1">{{ t('publicQr.sheets') }}</div>
        <p v-if="sheets.length === 0" class="text-medium-emphasis">{{ t('publicQr.noSheets') }}</p>
        <template v-else>
          <v-table density="compact" data-testid="print-sheets">
            <thead>
              <tr>
                <th>{{ t('publicQr.colLabel') }}</th>
                <th>{{ t('publicQr.colFor') }}</th>
                <th>{{ t('publicQr.colPrinted') }}</th>
                <th class="text-end">{{ t('publicQr.colScans7') }}</th>
                <th class="text-end">{{ t('publicQr.colScans30') }}</th>
                <th class="text-end">{{ t('publicQr.colTotal') }}</th>
                <th>{{ t('publicQr.colState') }}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in sheets" :key="row.id" :data-testid="`sheet-${row.id}`">
                <td>{{ row.label || t('publicQr.noLabel') }}</td>
                <td>{{ forLabel(row) }}</td>
                <td class="tabular">{{ printedDate(row) }}</td>
                <td class="tabular text-end">{{ (summary.get(row.id) ?? empty).last7 }}</td>
                <td class="tabular text-end">{{ (summary.get(row.id) ?? empty).last30 }}</td>
                <td class="tabular text-end" data-testid="sheet-total">{{ (summary.get(row.id) ?? empty).total }}</td>
                <td>
                  <v-chip size="small" variant="tonal" :color="stateColor[stateOf(row)]" data-testid="sheet-state">
                    {{ t(`publicQr.state.${stateOf(row)}`) }}
                  </v-chip>
                </td>
                <td class="text-end text-no-wrap">
                  <v-menu>
                    <template #activator="{ props: menu }">
                      <v-btn v-bind="menu" icon="mdi-dots-vertical" variant="text" size="small" :aria-label="t('common.actions')" />
                    </template>
                    <v-list density="compact">
                      <v-list-item
                        v-if="isPublic && targetOf(row)"
                        prepend-icon="mdi-printer"
                        :title="t(stateOf(row) === 'retired' ? 'publicQr.reprint' : 'publicQr.printAgain')"
                        @click="printAgain(row)"
                      />
                      <v-list-item prepend-icon="mdi-chart-bar" :title="t('publicQr.perDay')" @click="perDay = row" />
                      <v-list-item prepend-icon="mdi-delete" :title="t('publicQr.delete')" @click="toDelete = row" />
                    </v-list>
                  </v-menu>
                </td>
              </tr>
            </tbody>
          </v-table>
          <p class="text-caption text-medium-emphasis mt-1">{{ t('publicQr.scansHint') }}</p>
        </template>
      </template>

      <template v-if="sortedCodes.length > 0">
        <div class="text-subtitle-2 mt-6 mb-1">{{ t('publicQr.codes') }}</div>
        <p class="text-body-2 mb-2">{{ t('publicQr.codesHint') }}</p>
        <v-list density="compact" class="py-0" data-testid="public-codes">
          <v-list-item v-for="c in sortedCodes" :key="c.code" class="px-0">
            <v-list-item-title>{{ codeName(c) }}</v-list-item-title>
            <v-list-item-subtitle>
              <span class="tabular">{{ address(c) }}</span> · {{ t('publicQr.sheetCount', sheetsOfCode(c.code)) }}
            </v-list-item-subtitle>
            <template #append>
              <v-btn variant="text" size="small" prepend-icon="mdi-refresh" :data-testid="`revoke-${c.code}`" @click="toRevoke = c">{{ t('publicQr.newCode') }}</v-btn>
            </template>
          </v-list-item>
        </v-list>
      </template>
    </v-card-text>

    <PrintSheetDialog v-model="dialog" :target="target" :sheet="reprintSheet" :initial-label="reprintLabel" @created="load" />

    <v-dialog :model-value="!!perDay" max-width="400" @update:model-value="perDay = null">
      <v-card v-if="perDay" :title="t('publicQr.perDayTitle', { label: perDay.label || t('publicQr.noLabel') })">
        <v-card-text>
          <p v-if="(summary.get(perDay.id) ?? empty).days.length === 0">{{ t('publicQr.perDayEmpty') }}</p>
          <v-table v-else density="compact" data-testid="sheet-days">
            <thead>
              <tr>
                <th>{{ t('publicQr.day') }}</th>
                <th class="text-end">{{ t('publicQr.scans') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="d in (summary.get(perDay.id) ?? empty).days" :key="d.day">
                <td class="tabular">{{ d.day }}</td>
                <td class="tabular text-end">{{ d.scans }}</td>
              </tr>
            </tbody>
          </v-table>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="perDay = null">{{ t('common.done') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <ConfirmDialog
      :model-value="!!toDelete"
      :title="t('publicQr.deleteTitle')"
      :text="t('publicQr.deleteText')"
      :confirm-label="t('common.delete')"
      :busy="busy"
      @update:model-value="toDelete = null"
      @confirm="deleteSheet"
    />
    <ConfirmDialog
      :model-value="!!toRevoke"
      :title="toRevoke ? t('publicQr.newCodeTitle', { name: codeName(toRevoke) }) : ''"
      :text="toRevoke ? revokeText(toRevoke) : ''"
      :confirm-label="t('publicQr.newCodeConfirm')"
      :busy="busy"
      @update:model-value="toRevoke = null"
      @confirm="revoke"
    />
  </v-card>
</template>
