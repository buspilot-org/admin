// Checklists (server#29): checks run at shift start, shift end or before each
// trip. The editor works on drafts; these helpers turn rows into drafts and
// back, and check a draft against the schema's rules
// (private.checklist_item_valid) before saving.
import type { I18nText } from './i18nText'
import { cleanI18nText, i18nFormValue } from './i18nText'

export const CHECKLIST_MOMENTS = ['shift_start', 'shift_end', 'before_trip'] as const
export type ChecklistMoment = typeof CHECKLIST_MOMENTS[number]

export const ITEM_KINDS = ['yes_no', 'number', 'text', 'choice', 'photo'] as const
export type ItemKind = typeof ITEM_KINDS[number]

/** The template whose records are kept exactly one year (道路交通法施行規則 第9条の10). */
export const ALCOHOL_TEMPLATE = 'alcohol_check'
/** The moments the server's alcohol template creates. */
export const ALCOHOL_MOMENTS: ChecklistMoment[] = ['shift_start', 'shift_end']

export interface ChecklistItemRow {
  id: string
  key: string | null
  label: unknown
  help: unknown
  kind: ItemKind
  required: boolean
  expected: unknown
  options: unknown
  blocks_start: boolean
  position: number
}

export interface ChoiceOption {
  value: string
  label: I18nText
}

/** One item in the editor. */
export interface ItemDraft {
  /** Stable key for the editor's list (survives moves and removals). */
  uid: string
  /** Existing item id, null for a new item. */
  id: string | null
  /** Stable machine key of template items (kept as is). */
  key: string | null
  label: I18nText
  help: I18nText
  kind: ItemKind
  required: boolean
  /** yes/no: which answer passes ('any' = no expectation). */
  expectYesNo: 'any' | 'yes' | 'no'
  /** number: passing range, as typed ('' = open). */
  min: string
  max: string
  options: ChoiceOption[]
  /** choice: the values that pass (none = no expectation). */
  passing: string[]
  blocksStart: boolean
}

function asOptions(value: unknown, languages: readonly string[]): ChoiceOption[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((o): o is { value: string, label: unknown } => !!o && typeof o === 'object' && typeof (o as { value?: unknown }).value === 'string')
    .map(o => ({ value: o.value, label: i18nFormValue(o.label, languages) }))
}

let draftSeq = 0

export function newItemDraft(kind: ItemKind, languages: readonly string[]): ItemDraft {
  return {
    uid: `draft-${++draftSeq}`,
    id: null,
    key: null,
    label: i18nFormValue({}, languages),
    help: i18nFormValue({}, languages),
    kind,
    required: true,
    expectYesNo: 'any',
    min: '',
    max: '',
    options: kind === 'choice' ? [{ value: 'o1', label: i18nFormValue({}, languages) }, { value: 'o2', label: i18nFormValue({}, languages) }] : [],
    passing: [],
    blocksStart: false,
  }
}

export function draftFromRow(row: ChecklistItemRow, languages: readonly string[]): ItemDraft {
  const draft = newItemDraft(row.kind, languages)
  draft.id = row.id
  draft.key = row.key
  draft.label = i18nFormValue(row.label, languages)
  draft.help = i18nFormValue(row.help, languages)
  draft.required = row.required
  draft.blocksStart = row.blocks_start
  draft.options = asOptions(row.options, languages)
  const exp = row.expected
  if (row.kind === 'yes_no' && typeof exp === 'boolean') draft.expectYesNo = exp ? 'yes' : 'no'
  if (row.kind === 'number' && exp && typeof exp === 'object' && !Array.isArray(exp)) {
    const { min, max } = exp as { min?: unknown, max?: unknown }
    draft.min = typeof min === 'number' ? String(min) : ''
    draft.max = typeof max === 'number' ? String(max) : ''
  }
  if (row.kind === 'choice' && Array.isArray(exp)) draft.passing = exp.filter((v): v is string => typeof v === 'string')
  return draft
}

function parseNumber(value: string): number | null | undefined {
  const s = value.trim()
  if (s === '') return null
  const n = Number(s)
  return Number.isFinite(n) ? n : undefined
}

/** The `expected` column for a draft: null when any answer passes. */
export function expectedOf(d: ItemDraft): unknown {
  switch (d.kind) {
    case 'yes_no':
      return d.expectYesNo === 'any' ? null : d.expectYesNo === 'yes'
    case 'number': {
      const min = parseNumber(d.min)
      const max = parseNumber(d.max)
      const out: { min?: number, max?: number } = {}
      if (typeof min === 'number') out.min = min
      if (typeof max === 'number') out.max = max
      return Object.keys(out).length > 0 ? out : null
    }
    case 'choice': {
      const values = new Set(d.options.map(o => o.value))
      const passing = d.passing.filter(v => values.has(v))
      return passing.length > 0 ? passing : null
    }
    default:
      return null
  }
}

/** Only an item with an expectation can fail, and only a failing item can block the start. */
export function canFail(d: ItemDraft): boolean {
  return expectedOf(d) !== null
}

export type DraftError = 'label' | 'range' | 'options' | 'optionLabel'

/** What is wrong with a draft (empty = ready to save). */
export function draftErrors(d: ItemDraft): DraftError[] {
  const errors: DraftError[] = []
  if (!cleanI18nText(d.label)) errors.push('label')
  if (d.kind === 'number') {
    const min = parseNumber(d.min)
    const max = parseNumber(d.max)
    if (min === undefined || max === undefined || (typeof min === 'number' && typeof max === 'number' && min > max)) errors.push('range')
  }
  if (d.kind === 'choice') {
    const values = d.options.map(o => o.value)
    if (d.options.length === 0 || new Set(values).size !== values.length) errors.push('options')
    if (d.options.some(o => !cleanI18nText(o.label))) errors.push('optionLabel')
  }
  return errors
}

/** The columns to write for a draft (operator and checklist are added by the caller). */
export function rowFromDraft(d: ItemDraft, position: number) {
  const expected = expectedOf(d)
  return {
    key: d.key,
    label: cleanI18nText(d.label)!,
    help: cleanI18nText(d.help),
    kind: d.kind,
    required: d.required,
    expected: expected as never,
    options: d.kind === 'choice'
      ? d.options.map(o => ({ value: o.value, label: cleanI18nText(o.label) ?? {} })) as never
      : null,
    // The schema refuses blocks_start without an expectation.
    blocks_start: d.blocksStart && expected !== null,
    position,
  }
}

/** A value for a new choice option that none of the others uses. */
export function newOptionValue(options: readonly ChoiceOption[]): string {
  const used = new Set(options.map(o => o.value))
  let n = options.length + 1
  while (used.has(`o${n}`)) n++
  return `o${n}`
}

/** Moves an element of a list by `delta` places (for reordering items). */
export function moveItem<T>(list: readonly T[], index: number, delta: number): T[] {
  const to = index + delta
  if (to < 0 || to >= list.length) return [...list]
  const out = [...list]
  const [x] = out.splice(index, 1)
  out.splice(to, 0, x!)
  return out
}

/** Which alcohol check moments an operator still lacks. */
export function missingAlcoholMoments(checklists: readonly { template: string | null, moment: string }[]): ChecklistMoment[] {
  return ALCOHOL_MOMENTS.filter(m => !checklists.some(c => c.template === ALCOHOL_TEMPLATE && c.moment === m))
}
