import { describe, expect, it } from 'vitest'
import {
  canFail,
  draftErrors,
  draftFromRow,
  expectedOf,
  missingAlcoholMoments,
  moveItem,
  newItemDraft,
  newOptionValue,
  rowFromDraft,
} from '../../app/utils/checklist'
import type { ChecklistItemRow } from '../../app/utils/checklist'

const LANGS = ['ja', 'en']

// The alcohol template's method item, as create_alcohol_check_template makes it.
const METHOD: ChecklistItemRow = {
  id: 'i1',
  key: 'method',
  label: { ja: '確認方法', en: 'Method' },
  help: null,
  kind: 'choice',
  required: true,
  expected: null,
  options: [
    { value: 'face_to_face', label: { ja: '対面', en: 'Face to face' } },
    { value: 'video', label: { ja: 'ビデオ通話', en: 'Video call' } },
  ],
  blocks_start: false,
  position: 20,
}

const DETECTED: ChecklistItemRow = {
  id: 'i2',
  key: 'alcohol_detected',
  label: { ja: '酒気帯びの有無', en: 'Alcohol detected' },
  help: null,
  kind: 'yes_no',
  required: true,
  expected: false,
  options: null,
  blocks_start: true,
  position: 50,
}

describe('checklist drafts', () => {
  it('round-trips a template yes/no item that blocks the start', () => {
    const d = draftFromRow(DETECTED, LANGS)
    expect(d.expectYesNo).toBe('no')
    expect(d.blocksStart).toBe(true)
    expect(rowFromDraft(d, 50)).toEqual({
      key: 'alcohol_detected',
      label: { ja: '酒気帯びの有無', en: 'Alcohol detected' },
      help: null,
      kind: 'yes_no',
      required: true,
      expected: false,
      options: null,
      blocks_start: true,
      position: 50,
    })
  })

  it('keeps choice option values (records store the value, not the label)', () => {
    const d = draftFromRow(METHOD, LANGS)
    expect(d.options.map(o => o.value)).toEqual(['face_to_face', 'video'])
    expect(rowFromDraft(d, 20).options).toEqual(METHOD.options)
    expect(expectedOf(d)).toBeNull()
    d.passing = ['video', 'gone']
    expect(expectedOf(d)).toEqual(['video'])
  })

  it('reads and writes number ranges', () => {
    const d = newItemDraft('number', LANGS)
    expect(expectedOf(d)).toBeNull()
    d.min = '0'
    expect(expectedOf(d)).toEqual({ min: 0 })
    d.max = '0.15'
    expect(expectedOf(d)).toEqual({ min: 0, max: 0.15 })
    const back = draftFromRow({ ...METHOD, kind: 'number', options: null, expected: { max: 3 } }, LANGS)
    expect([back.min, back.max]).toEqual(['', '3'])
  })

  it('never writes blocks_start without an expectation (the schema refuses it)', () => {
    const d = newItemDraft('yes_no', LANGS)
    d.label.ja = 'タイヤ'
    d.blocksStart = true
    expect(canFail(d)).toBe(false)
    expect(rowFromDraft(d, 10).blocks_start).toBe(false)
    d.expectYesNo = 'yes'
    expect(rowFromDraft(d, 10).blocks_start).toBe(true)
    // Notes and photos have no expectation.
    expect(canFail(newItemDraft('text', LANGS))).toBe(false)
    expect(expectedOf(newItemDraft('photo', LANGS))).toBeNull()
  })

  it('reports what is missing', () => {
    const d = newItemDraft('number', LANGS)
    expect(draftErrors(d)).toEqual(['label'])
    d.label.en = 'Fuel'
    d.min = '5'
    d.max = '2'
    expect(draftErrors(d)).toEqual(['range'])
    d.max = 'x'
    expect(draftErrors(d)).toEqual(['range'])
    d.max = '10'
    expect(draftErrors(d)).toEqual([])

    const c = newItemDraft('choice', LANGS)
    c.label.ja = '燃料'
    expect(draftErrors(c)).toEqual(['optionLabel'])
    c.options.forEach((o, i) => (o.label.ja = `選択${i}`))
    expect(draftErrors(c)).toEqual([])
    c.options = [{ value: 'a', label: { ja: 'A' } }, { value: 'a', label: { ja: 'B' } }]
    expect(draftErrors(c)).toEqual(['options'])
  })

  it('makes unused option values', () => {
    expect(newOptionValue([{ value: 'o1', label: {} }, { value: 'o3', label: {} }])).toBe('o4')
    expect(newOptionValue([{ value: 'o2', label: {} }])).toBe('o3')
    expect(newOptionValue([])).toBe('o1')
  })

  it('moves items within bounds', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c'])
    expect(moveItem(['a', 'b', 'c'], 2, -2)).toEqual(['c', 'a', 'b'])
    expect(moveItem(['a', 'b'], 0, -1)).toEqual(['a', 'b'])
  })

  it('knows which alcohol check moments are missing', () => {
    expect(missingAlcoholMoments([])).toEqual(['shift_start', 'shift_end'])
    expect(missingAlcoholMoments([
      { template: 'alcohol_check', moment: 'shift_start' },
      { template: null, moment: 'shift_end' },
    ])).toEqual(['shift_end'])
    expect(missingAlcoholMoments([
      { template: 'alcohol_check', moment: 'shift_start' },
      { template: 'alcohol_check', moment: 'shift_end' },
    ])).toEqual([])
  })
})
