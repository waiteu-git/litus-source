import { describe, it, expect } from 'vitest'
import {
  MEMO_MAX_LENGTH,
  applyAssignmentMemo,
  clampMemoText,
  deserializeAssignmentMemos,
  normalizeMemoText,
  serializeAssignmentMemos,
  type AssignmentMemoMap,
} from './assignmentMemoSerialize'

const URL_A = 'https://letus.ed.tus.ac.jp/mod/assign/view.php?id=1'
const NOW = '2026-10-21T00:00:00.000Z'

describe('assignmentMemoSerialize（保存と読み込み）', () => {
  it('書いて読むと同じものが戻る', () => {
    const map: AssignmentMemoMap = {
      [URL_A]: { text: '第2問は図を描く', updatedAt: NOW },
      'manual://x': { text: '先生に質問する', updatedAt: NOW },
    }
    expect(deserializeAssignmentMemos(serializeAssignmentMemos(map))).toEqual(map)
  })

  it('null・壊れた JSON・配列・数値は空の表', () => {
    expect(deserializeAssignmentMemos(null)).toEqual({})
    expect(deserializeAssignmentMemos('')).toEqual({})
    expect(deserializeAssignmentMemos('{oops')).toEqual({})
    expect(deserializeAssignmentMemos('[]')).toEqual({})
    expect(deserializeAssignmentMemos('42')).toEqual({})
  })

  it('壊れたエントリだけを読み飛ばし、正しいものは残す', () => {
    const raw = JSON.stringify({
      [URL_A]: { text: 'ok', updatedAt: NOW },
      b: { text: 1, updatedAt: NOW },
      c: { text: 'x' },
      d: 'string',
      e: null,
      f: [],
      g: { text: '   ', updatedAt: NOW },
    })
    expect(deserializeAssignmentMemos(raw)).toEqual({ [URL_A]: { text: 'ok', updatedAt: NOW } })
  })

  it('上限を超えて保存されていたものは上限で切って読む', () => {
    const raw = JSON.stringify({ [URL_A]: { text: 'あ'.repeat(MEMO_MAX_LENGTH + 50), updatedAt: NOW } })
    expect(deserializeAssignmentMemos(raw)[URL_A].text.length).toBe(MEMO_MAX_LENGTH)
  })
})

describe('1000字の上限', () => {
  it('上限は 1000', () => {
    expect(MEMO_MAX_LENGTH).toBe(1000)
  })

  it('1000字ちょうどはそのまま・1001字は 1000字に切る', () => {
    expect(clampMemoText('a'.repeat(1000))).toHaveLength(1000)
    expect(clampMemoText('a'.repeat(1001))).toHaveLength(1000)
    const m = applyAssignmentMemo({}, URL_A, 'b'.repeat(1500), NOW)
    expect(m[URL_A].text).toHaveLength(1000)
  })

  it('切り口で絵文字（サロゲートペア）を半分にしない', () => {
    const t = 'a'.repeat(999) + '😀'
    const out = clampMemoText(t)
    expect(out).toBe('a'.repeat(999))
  })
})

describe('空で保存＝消す', () => {
  it('空文字・空白だけは null（消す扱い）', () => {
    expect(normalizeMemoText('')).toBeNull()
    expect(normalizeMemoText('  \n\t ')).toBeNull()
    expect(normalizeMemoText('  メモ  ')).toBe('メモ')
  })

  it('空で保存するとその課題のメモが消え、他の課題のメモは残る', () => {
    const cur: AssignmentMemoMap = {
      [URL_A]: { text: 'a', updatedAt: NOW },
      b: { text: 'b', updatedAt: NOW },
    }
    const next = applyAssignmentMemo(cur, URL_A, '   ', NOW)
    expect(next).toEqual({ b: { text: 'b', updatedAt: NOW } })
    expect(cur[URL_A]).toBeDefined() // 元の表は変えない
  })

  it('メモの無い課題を空で保存しても何も変わらない（同じ表を返す）', () => {
    const cur: AssignmentMemoMap = { b: { text: 'b', updatedAt: NOW } }
    expect(applyAssignmentMemo(cur, URL_A, '', NOW)).toBe(cur)
  })

  it('書くと updatedAt が付く', () => {
    expect(applyAssignmentMemo({}, URL_A, 'x', NOW)).toEqual({ [URL_A]: { text: 'x', updatedAt: NOW } })
  })
})
