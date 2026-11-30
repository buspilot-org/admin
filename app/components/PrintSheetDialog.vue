<script setup lang="ts">
// Print a QR sheet for a public route or stop (office#40). First the place
// it will hang (the sheet's label), which creates a print_sheet row: its ID
// goes into the link (?src=) so scans are counted per sheet, and the server
// sets the code. Then size and languages, with a preview drawn the same way
// as the print, the PDF and the PNG (utils/sheetCanvas.ts).
import type { Database } from '~/types/database.types'
import type { ExtraLang, SheetKind, SheetSize } from '~/utils/printSheet'
import type { SheetSpec } from '~/utils/sheetCanvas'

export interface PrintTarget {
  kind: SheetKind
  /** Route or stop ID. */
  id: string
  /** Translatable name (jsonb). */
  name: unknown
}
export interface PrintedSheet { id: string, code: string, label: string | null, created_at: string }

const props = defineProps<{ target: PrintTarget | null, sheet?: PrintedSheet | null, initialLabel?: string | null }>()
const open = defineModel<boolean>({ required: true })
const emit = defineEmits<{ created: [] }>()

const { t } = useI18n()
const supabase = useSupabaseClient<Database>()
const config = useRuntimeConfig()
const op = useOperator()
const notify = useNotify()

const label = ref('')
const busy = ref(false)
const created = ref<PrintedSheet | null>(null)
const size = ref<SheetSize>('a5')
const extraLangs = ref<ExtraLang[]>([])
const logo = shallowRef<HTMLImageElement | null>(null)
const preview = ref<HTMLCanvasElement | null>(null)
const printUrl = ref<string | null>(null)

const PREVIEW_WIDTH = 340

watch(open, async (isOpen) => {
  if (!isOpen) return
  label.value = props.initialLabel ?? ''
  created.value = props.sheet ?? null
  extraLangs.value = []
  logo.value = await loadImage(readBranding(op.operator.value?.branding).logo_url)
})

const operatorName = computed(() => pickText(op.operator.value?.name, 'ja', op.languages.value))
const forText = computed(() => {
  if (!props.target) return ''
  const name = pickText(props.target.name, 'ja', op.languages.value)
  return props.target.kind === 'route' ? `${t('publicQr.routeFor')}「${name}」` : t('publicQr.stopFor', { name })
})

const spec = computed<SheetSpec | null>(() => {
  const target = props.target
  const sheet = created.value
  if (!target || !sheet) return null
  const base = String(config.public.publicSiteUrl)
  const name = pickText(target.name, 'ja', op.languages.value)
  const nameEn = pickText(target.name, 'en', [])
  const date = dateInTimeZone(new Date(sheet.created_at), op.timezone.value)
  return {
    kind: target.kind,
    size: size.value,
    url: sheetUrl(base, target.kind, sheet.code, sheet.id),
    address: shortAddress(base, target.kind, sheet.code),
    name,
    nameEn: nameEn && nameEn !== name ? nameEn : null,
    operatorName: operatorName.value,
    logo: logo.value,
    extraLangs: EXTRA_LANGS.filter(l => extraLangs.value.includes(l)),
    footnote: [sheet.label, date].filter(Boolean).join(' · '),
  }
})

function drawPreview() {
  const canvas = preview.value
  const s = spec.value
  if (!canvas || !s) return
  const { w, h } = SHEET_SIZES[s.size]
  const ratio = window.devicePixelRatio || 1
  canvas.width = Math.round(PREVIEW_WIDTH * ratio)
  canvas.height = Math.round(PREVIEW_WIDTH * (h / w) * ratio)
  canvas.style.width = `${PREVIEW_WIDTH}px`
  canvas.style.height = `${PREVIEW_WIDTH * (h / w)}px`
  const ctx = canvas.getContext('2d')
  if (ctx) drawSheet(ctx, s, (PREVIEW_WIDTH * ratio) / w)
}
watch([spec, preview], () => nextTick(drawPreview))

async function create() {
  const target = props.target
  const operatorId = op.operator.value?.id
  if (!target || !operatorId || busy.value) return
  busy.value = true
  const { data, error } = await supabase
    .from('print_sheet')
    .insert({
      operator_id: operatorId,
      route_id: target.kind === 'route' ? target.id : null,
      stop_id: target.kind === 'stop' ? target.id : null,
      label: label.value.trim() || null,
    })
    .select('id, code, label, created_at')
    .single()
  busy.value = false
  if (error || !data) return notify.error(error ?? t('publicQr.createFailed'))
  created.value = data
  emit('created')
}

/**
 * Runs [make] with the logo; if the browser refuses to read the canvas
 * because of the logo (SecurityError: a cross-origin image, which
 * crossOrigin='anonymous' should prevent), once more without it (the
 * operator's name is on the sheet anyway). Other errors are reported.
 */
async function withoutTaint<T>(make: (s: SheetSpec) => Promise<T>): Promise<T | null> {
  const s = spec.value
  if (!s) return null
  try {
    return await make(s)
  }
  catch (err) {
    if (!s.logo || (err as { name?: string })?.name !== 'SecurityError') throw err
    logo.value = null
    return make({ ...s, logo: null })
  }
}

async function run(task: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  try {
    await task()
  }
  catch (err) {
    notify.error(err)
  }
  finally {
    busy.value = false
  }
}

function savePdf() {
  return run(async () => {
    const s = spec.value!
    const sheet = created.value!
    const blob = await withoutTaint(x => sheetPdf(x, `Buspilot ${s.address}`))
    if (blob) saveBlob(blob, sheetFileName(s.kind, sheet.code, sheet.id, s.size))
  })
}

function savePng() {
  return run(async () => {
    const s = spec.value!
    const sheet = created.value!
    saveBlob(await qrPng(s.url), sheetFileName(s.kind, sheet.code, sheet.id, 'qr'))
  })
}

function print() {
  return run(async () => {
    const s = spec.value!
    const blob = await withoutTaint(x => sheetPng(x))
    if (!blob) return
    if (printUrl.value) URL.revokeObjectURL(printUrl.value)
    printUrl.value = URL.createObjectURL(blob)
    await nextTick()
    const img = document.querySelector<HTMLImageElement>('.print-sheet--image img')
    await img?.decode().catch(() => {})
    const { w, h } = SHEET_SIZES[s.size]
    const page = document.createElement('style')
    page.textContent = `@page { size: ${w}mm ${h}mm; margin: 0; }`
    document.head.appendChild(page)
    document.body.classList.add('printing-sheet')
    const done = () => {
      document.body.classList.remove('printing-sheet')
      page.remove()
      window.removeEventListener('afterprint', done)
    }
    window.addEventListener('afterprint', done)
    window.print()
  })
}

onBeforeUnmount(() => {
  if (printUrl.value) URL.revokeObjectURL(printUrl.value)
})

const sizeMm = computed(() => SHEET_SIZES[size.value])
</script>

<template>
  <v-dialog v-model="open" max-width="760" scrollable>
    <v-card v-if="!created" :title="t('publicQr.dialogTitle')" :subtitle="forText">
      <v-card-text>
        <v-text-field
          v-model="label"
          :label="t('publicQr.labelField')"
          :hint="t('publicQr.labelHint')"
          persistent-hint
          maxlength="200"
          autofocus
          data-testid="sheet-label"
          @keyup.enter="create"
        />
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" :disabled="busy" @click="open = false">{{ t('common.cancel') }}</v-btn>
        <v-btn color="primary" variant="flat" :loading="busy" data-testid="sheet-create" @click="create">{{ t('publicQr.create') }}</v-btn>
      </v-card-actions>
    </v-card>

    <v-card v-else :title="t('publicQr.dialogTitle')" :subtitle="forText" data-testid="sheet-dialog">
      <v-card-text>
        <div class="d-flex flex-wrap ga-6">
          <div class="sheet-options">
            <div class="text-subtitle-2 mb-1">{{ t('publicQr.size') }}</div>
            <v-radio-group v-model="size" density="compact" hide-details data-testid="sheet-size">
              <v-radio v-for="s in SHEET_SIZE_KEYS" :key="s" :value="s" :label="t(`publicQr.sizes.${s}`)" />
            </v-radio-group>
            <div class="text-subtitle-2 mt-4 mb-1">{{ t('publicQr.extraLangs') }}</div>
            <v-checkbox
              v-for="l in EXTRA_LANGS"
              :key="l"
              v-model="extraLangs"
              :value="l"
              :label="t(`publicQr.langs.${l}`)"
              density="compact"
              hide-details
            />
            <p class="text-caption text-medium-emphasis mt-4">{{ t('publicQr.previewHint') }}</p>
          </div>
          <div class="sheet-preview">
            <canvas ref="preview" role="img" :aria-label="t('publicQr.previewLabel')" data-testid="sheet-preview" />
          </div>
        </div>
      </v-card-text>
      <v-card-actions class="flex-wrap">
        <v-btn prepend-icon="mdi-printer" variant="tonal" :disabled="busy" data-testid="sheet-print" @click="print">{{ t('publicQr.print') }}</v-btn>
        <v-btn prepend-icon="mdi-file-pdf-box" variant="text" :disabled="busy" data-testid="sheet-pdf" @click="savePdf">{{ t('publicQr.pdf') }}</v-btn>
        <v-btn prepend-icon="mdi-qrcode" variant="text" :disabled="busy" data-testid="sheet-png" @click="savePng">{{ t('publicQr.png') }}</v-btn>
        <v-spacer />
        <v-btn color="primary" variant="flat" data-testid="sheet-done" @click="open = false">{{ t('common.done') }}</v-btn>
      </v-card-actions>
    </v-card>

    <Teleport v-if="printUrl" to="body">
      <!-- Clipped 0.5 mm short of the page: an image exactly the page height
           can make browsers add an empty second page. -->
      <div class="print-sheet print-sheet--image" :style="{ height: `${sizeMm.h - 0.5}mm`, overflow: 'hidden' }">
        <img :src="printUrl" alt="" :style="{ width: `${sizeMm.w}mm`, height: `${sizeMm.h}mm` }">
      </div>
    </Teleport>
  </v-dialog>
</template>

<style scoped>
.sheet-options {
  flex: 1 1 220px;
}
.sheet-preview {
  flex: 0 0 auto;
  margin: 0 auto;
}
.sheet-preview canvas {
  display: block;
  box-shadow: 0 1px 6px rgb(0 0 0 / 25%);
  background: #fff;
}
</style>
