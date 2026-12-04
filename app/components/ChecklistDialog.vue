<script setup lang="ts">
// Create or edit one checklist: name, moment, vehicles, items. Items are
// drafts (utils/checklist.ts) until saved. Saving writes the checklist, then
// its items (one upsert, removed items deleted), then its vehicles. Records
// keep a copy of questions and answers, so editing never changes the log.
import { useDisplay } from 'vuetify'
import type { Database } from '~/types/database.types'
import type { ChecklistItemRow, ChecklistMoment, ItemDraft, ItemKind } from '~/utils/checklist'

export interface ChecklistFull {
  id: string
  name: unknown
  moment: ChecklistMoment
  template: string | null
  /** Alcohol check only: short (self-declaration) or full (legal record). */
  template_kind: string | null
  active: boolean
  sort_order: number
  checklist_item: ChecklistItemRow[]
  checklist_vehicle: { vehicle_id: string }[]
}

const props = defineProps<{
  checklist: ChecklistFull | null
  vehicles: readonly { id: string, name: string }[]
}>()
const open = defineModel<boolean>({ required: true })
const emit = defineEmits<{ saved: [] }>()

const { t } = useI18n()
const supabase = useSupabaseClient<Database>()
const op = useOperator()
const notify = useNotify()
const { smAndDown } = useDisplay()
const text = useText()

const name = ref<I18nText>({})
const moment = ref<ChecklistMoment>('shift_start')
const active = ref(true)
const appliesTo = ref<'all' | 'some'>('all')
const vehicleIds = ref<string[]>([])
const items = ref<ItemDraft[]>([])
const busy = ref(false)
// What the database holds for this dialog's checklist, updated after each
// step that succeeded. A save that failed halfway can then be retried: it
// continues from what was written instead of inserting a second checklist
// or duplicate items.
const savedId = ref<string | null>(null)
const pendingId = ref('')
const savedItemIds = ref<Set<string>>(new Set())
const savedVehicleIds = ref<string[]>([])


const isTemplate = computed(() => !!props.checklist?.template)

watch(open, (isOpen) => {
  if (!isOpen) return
  const c = props.checklist
  const langs = op.languages.value
  name.value = i18nFormValue(c?.name ?? {}, langs)
  moment.value = c?.moment ?? 'shift_start'
  active.value = c?.active ?? true
  vehicleIds.value = c?.checklist_vehicle.map(v => v.vehicle_id) ?? []
  appliesTo.value = vehicleIds.value.length > 0 ? 'some' : 'all'
  items.value = [...(c?.checklist_item ?? [])].sort((a, b) => a.position - b.position).map(row => draftFromRow(row, langs))
  savedId.value = c?.id ?? null
  // Fixed per opening, so a retry after a lost response finds the same row.
  pendingId.value = crypto.randomUUID()
  savedItemIds.value = new Set(c?.checklist_item.map(i => i.id) ?? [])
  savedVehicleIds.value = [...vehicleIds.value]
}, { immediate: true })

const KIND_ICONS: Record<ItemKind, string> = {
  yes_no: 'mdi-check-circle-outline',
  number: 'mdi-numeric',
  text: 'mdi-text',
  choice: 'mdi-format-list-bulleted',
  photo: 'mdi-camera-outline',
}

function addItem(kind: ItemKind) {
  items.value = [...items.value, newItemDraft(kind, op.languages.value)]
}
function removeItem(i: number) {
  items.value = items.value.filter((_, j) => j !== i)
}
function move(i: number, delta: number) {
  items.value = moveItem(items.value, i, delta)
}
function addOption(d: ItemDraft) {
  d.options = [...d.options, { value: newOptionValue(d.options), label: i18nFormValue({}, op.languages.value) }]
}
function removeOption(d: ItemDraft, value: string) {
  d.options = d.options.filter(o => o.value !== value)
  d.passing = d.passing.filter(v => v !== value)
}
function togglePassing(d: ItemDraft, value: string, on: boolean | null) {
  d.passing = on ? [...new Set([...d.passing, value])] : d.passing.filter(v => v !== value)
}
// Template items with a key are the fields the regulation asks for.
const lockedItem = (d: ItemDraft) => isTemplate.value && !!d.key

const errors = computed(() => items.value.map(draftErrors))
// The server takes at most 100 questions per checklist and 50 choices per question.
const itemsFull = computed(() => items.value.length >= LIST_MAX.itemsPerChecklist)
const optionsFull = (d: ItemDraft) => d.options.length >= LIST_MAX.choicesPerItem
const valid = computed(() =>
  !!cleanI18nText(name.value)
  && items.value.length > 0
  && items.value.length <= LIST_MAX.itemsPerChecklist
  && items.value.every(d => d.kind !== 'choice' || d.options.length <= LIST_MAX.choicesPerItem)
  && errors.value.every(e => e.length === 0)
  && (appliesTo.value === 'all' || vehicleIds.value.length > 0),
)

async function save() {
  const operatorId = op.currentId.value
  if (!valid.value || !operatorId) return
  busy.value = true
  try {
    // 1. The checklist (template: the moment stays, its unique index needs
    // it). A new checklist starts inactive, so staff never get a half-saved
    // one; it is switched on at the end.
    const values = { name: cleanI18nText(name.value)!, ...(isTemplate.value ? {} : { moment: moment.value }) }
    let checklistId = savedId.value
    if (checklistId) {
      const { error } = await supabase.from('checklist').update(values).eq('id', checklistId)
      if (error) throw error
    }
    else {
      checklistId = pendingId.value
      // Upsert: a retry after a lost response finds the row it already wrote.
      const { error } = await supabase.from('checklist').upsert(
        { ...values, id: checklistId, operator_id: operatorId, moment: moment.value, active: false },
        { onConflict: 'id', ignoreDuplicates: true },
      )
      if (error) throw error
      savedId.value = checklistId
    }

    // 2. Items: delete the removed ones first (the server counts at most 100
    // per checklist after each statement, so swapping one at the limit must
    // not pass 101), then write all in their order (new ones get their id
    // now, kept in the draft).
    for (const d of items.value) d.id ??= crypto.randomUUID()
    const keep = new Set(items.value.map(d => d.id!))
    const removed = [...savedItemIds.value].filter(id => !keep.has(id))
    if (removed.length > 0) {
      const { error } = await supabase.from('checklist_item').delete().in('id', removed)
      if (error) throw error
      savedItemIds.value = new Set([...savedItemIds.value].filter(id => keep.has(id)))
    }
    const startCheck = moment.value === 'shift_start'
    const rows = items.value.map((d, i) => {
      const row = rowFromDraft(d, (i + 1) * 10)
      // Regulated template items keep what the server set (the alcohol check
      // blocks at both moments: a failed end check needs someone else to confirm it).
      const blocks = lockedItem(d) ? d.blocksStart : row.blocks_start && startCheck
      return { ...row, blocks_start: blocks, id: d.id!, operator_id: operatorId, checklist_id: checklistId! }
    })
    const { error: itemsError } = await supabase.from('checklist_item').upsert(rows, { onConflict: 'id' })
    if (itemsError) throw itemsError
    savedItemIds.value = keep

    // 3. Vehicles (none = all vehicles).
    const desired = appliesTo.value === 'all' ? [] : vehicleIds.value
    const { add, remove } = diffIds(savedVehicleIds.value, desired)
    if (remove.length > 0) {
      const { error } = await supabase.from('checklist_vehicle').delete().eq('checklist_id', checklistId).in('vehicle_id', remove)
      if (error) throw error
      savedVehicleIds.value = savedVehicleIds.value.filter(id => !remove.includes(id))
    }
    if (add.length > 0) {
      const { error } = await supabase.from('checklist_vehicle').upsert(
        add.map(vehicleId => ({ operator_id: operatorId, checklist_id: checklistId!, vehicle_id: vehicleId })),
        { onConflict: 'checklist_id,vehicle_id', ignoreDuplicates: true },
      )
      if (error) throw error
      savedVehicleIds.value = [...savedVehicleIds.value, ...add]
    }

    // 4. On or off, last.
    const { error: activeError } = await supabase.from('checklist').update({ active: active.value }).eq('id', checklistId)
    if (activeError) throw activeError
    notify.success(t('common.saved'))
    open.value = false
  }
  catch (err) {
    notify.error(err)
  }
  finally {
    busy.value = false
    emit('saved')
  }
}
</script>

<template>
  <v-dialog v-model="open" max-width="760" scrollable :fullscreen="smAndDown">
    <v-card :title="checklist ? t('checklists.edit') : t('checklists.new')" data-testid="checklist-dialog">
      <v-card-text>
        <v-alert v-if="isTemplate" type="info" variant="tonal" density="compact" class="mb-4" icon="mdi-glass-wine" data-testid="alcohol-info">
          {{ t(`checklists.${checklist?.template_kind === 'short' ? 'alcoholInfoShort' : 'alcoholInfo'}${moment === 'shift_start' ? '' : 'End'}`) }}
        </v-alert>
        <I18nTextField v-model="name" :languages="op.languages.value" :label="t('checklists.name')" :maxlength="TEXT_MAX.name" required />
        <v-select
          v-model="moment"
          :items="CHECKLIST_MOMENTS.map(m => ({ value: m, title: t(`moment.${m}`) }))"
          :label="t('checklists.moment')"
          :hint="t(`momentHint.${moment}`)"
          :disabled="isTemplate"
          persistent-hint
          class="mb-3"
          data-testid="checklist-moment"
        />
        <v-radio-group v-model="appliesTo" :label="t('checklists.vehicles')" inline hide-details class="mb-1">
          <v-radio value="all" :label="t('checklists.allVehicles')" />
          <v-radio value="some" :label="t('checklists.someVehicles')" data-testid="some-vehicles" />
        </v-radio-group>
        <div v-if="appliesTo === 'some'" class="d-flex flex-wrap ga-x-4 mb-2">
          <v-checkbox v-for="v in vehicles" :key="v.id" v-model="vehicleIds" :value="v.id" :label="v.name" density="compact" hide-details data-testid="checklist-vehicle" />
          <div v-if="vehicleIds.length === 0" class="text-caption text-error w-100">{{ t('checklists.pickVehicle') }}</div>
        </div>
        <v-switch v-model="active" color="primary" :label="t('checklists.active')" :hint="t('checklists.activeHint')" persistent-hint class="mb-4" />

        <h3 class="text-subtitle-1 font-weight-bold mb-2">{{ t('checklists.items') }}</h3>
        <div v-if="items.length === 0" class="text-body-2 text-medium-emphasis mb-2">{{ t('checklists.noItems') }}</div>

        <v-card v-for="(d, i) in items" :key="d.uid" border flat class="mb-3" data-testid="checklist-item">
          <v-card-item class="pb-0">
            <div class="d-flex align-center ga-2">
              <v-icon :icon="KIND_ICONS[d.kind]" size="small" />
              <span class="text-body-2 font-weight-bold">{{ i + 1 }}. {{ t(`itemKind.${d.kind}`) }}</span>
              <v-spacer />
              <v-btn size="small" variant="text" icon="mdi-arrow-up" :disabled="i === 0" :aria-label="`${t('checklists.moveUp')} (${i + 1})`" @click="move(i, -1)" />
              <v-btn size="small" variant="text" icon="mdi-arrow-down" :disabled="i === items.length - 1" :aria-label="`${t('checklists.moveDown')} (${i + 1})`" @click="move(i, 1)" />
              <v-btn size="small" variant="text" icon="mdi-delete-outline" :disabled="lockedItem(d)" :aria-label="t('common.delete')" data-testid="remove-item" @click="removeItem(i)" />
            </div>
          </v-card-item>
          <v-card-text>
            <I18nTextField v-model="d.label" :languages="op.languages.value" :label="t('checklists.question')" :maxlength="TEXT_MAX.name" :disabled="lockedItem(d)" required />
            <I18nTextField v-model="d.help" :languages="op.languages.value" :label="t('checklists.help')" :maxlength="TEXT_MAX.note" />

            <div v-if="d.kind === 'yes_no'" class="mb-2">
              <div class="text-caption mb-1">{{ t('checklists.passesWhen') }}</div>
              <v-btn-toggle v-model="d.expectYesNo" mandatory density="compact" variant="outlined" divided :disabled="lockedItem(d)" :aria-label="t('checklists.passesWhen')" data-testid="expect-yes-no">
                <v-btn value="any" size="small">{{ t('checklists.anyAnswer') }}</v-btn>
                <v-btn value="yes" size="small">{{ t('common.yes') }}</v-btn>
                <v-btn value="no" size="small">{{ t('common.no') }}</v-btn>
              </v-btn-toggle>
            </div>

            <div v-else-if="d.kind === 'number'" class="d-flex ga-3">
              <v-text-field v-model="d.min" type="number" :label="t('checklists.min')" :disabled="lockedItem(d)" density="compact" data-testid="number-min" />
              <v-text-field v-model="d.max" type="number" :label="t('checklists.max')" :disabled="lockedItem(d)" density="compact" data-testid="number-max" />
            </div>
            <div v-if="errors[i]?.includes('range')" class="text-caption text-error mb-2">{{ t('checklists.rangeInvalid') }}</div>

            <div v-if="d.kind === 'choice'" class="mb-2">
              <div class="text-caption mb-1">{{ t('checklists.options') }}</div>
              <div v-for="o in d.options" :key="o.value" class="d-flex align-start ga-2">
                <I18nTextField v-model="o.label" :languages="op.languages.value" :label="t('checklists.option')" :maxlength="TEXT_MAX.name" :disabled="lockedItem(d)" required class="flex-grow-1" />
                <v-checkbox
                  :model-value="d.passing.includes(o.value)"
                  :label="t('checklists.passes')"
                  :aria-label="`${t('checklists.passes')}: ${text(o.label)}`"
                  :disabled="lockedItem(d)"
                  density="compact"
                  hide-details
                  @update:model-value="v => togglePassing(d, o.value, v)"
                />
                <v-btn size="small" variant="text" icon="mdi-close" :disabled="lockedItem(d) || d.options.length <= 1" :aria-label="t('common.delete')" @click="removeOption(d, o.value)" />
              </div>
              <v-btn size="small" variant="text" prepend-icon="mdi-plus" :disabled="optionsFull(d)" @click="addOption(d)">{{ t('checklists.addOption') }}</v-btn>
              <div v-if="optionsFull(d)" class="text-caption" :class="d.options.length > LIST_MAX.choicesPerItem ? 'text-error' : 'text-medium-emphasis'">{{ d.options.length > LIST_MAX.choicesPerItem ? t('limits.reduce', { limit: t('limits.choicesPerItem', { n: LIST_MAX.choicesPerItem }) }) : t('limits.choicesPerItem', { n: LIST_MAX.choicesPerItem }) }}</div>
            </div>

            <div class="d-flex flex-wrap ga-x-6">
              <v-switch v-model="d.required" color="primary" :label="t('checklists.required')" :disabled="lockedItem(d)" density="compact" hide-details />
              <v-switch
                v-if="moment === 'shift_start'"
                v-model="d.blocksStart"
                color="error"
                :label="t('checklists.blocksStart')"
                :disabled="!canFail(d) || lockedItem(d)"
                density="compact"
                hide-details
                data-testid="blocks-start"
              />
            </div>
            <div v-if="moment === 'shift_start' && !canFail(d) && d.kind !== 'text' && d.kind !== 'photo'" class="text-caption text-medium-emphasis">{{ t('checklists.blocksNeedsExpectation') }}</div>
          </v-card-text>
        </v-card>

        <div class="d-flex flex-wrap align-center ga-2">
          <span class="text-body-2">{{ t('checklists.addItem') }}</span>
          <v-btn v-for="k in ITEM_KINDS" :key="k" size="small" variant="tonal" :prepend-icon="KIND_ICONS[k]" :disabled="itemsFull" :data-testid="`add-item-${k}`" @click="addItem(k)">{{ t(`itemKind.${k}`) }}</v-btn>
        </div>
        <p v-if="itemsFull" class="text-caption mt-2" :class="items.length > LIST_MAX.itemsPerChecklist ? 'text-error' : 'text-medium-emphasis'" data-testid="checklist-items-cap">{{ items.length > LIST_MAX.itemsPerChecklist ? t('limits.reduce', { limit: t('limits.perParent.items_per_checklist', { n: LIST_MAX.itemsPerChecklist }) }) : t('limits.perParent.items_per_checklist', { n: LIST_MAX.itemsPerChecklist }) }}</p>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" @click="open = false">{{ t('common.cancel') }}</v-btn>
        <v-btn color="primary" variant="flat" :loading="busy" :disabled="!valid" data-testid="save-checklist" @click="save">{{ t('common.save') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
