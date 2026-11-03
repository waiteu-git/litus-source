import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { REVIEW_VETOES, type ReviewVeto } from './reviewGate'
import {
  REVIEW_VETO_LABELS,
  formatReviewPromptLine,
  parseLastReviewVeto,
  serializeLastReviewVeto,
} from './reviewVeto'

const at = (m: number, d: number, h = 12, min = 0) => new Date(2026, m - 1, d, h, min, 0).getTime()

describe('否決の理由の表（REVIEW_VETO_LABELS）', () => {
  it('すべての ReviewVeto に、空でない短い日本語の言葉がある（表の過不足なし）', () => {
    expect(Object.keys(REVIEW_VETO_LABELS).sort()).toEqual([...REVIEW_VETOES].sort())
    for (const v of REVIEW_VETOES) {
      const label = REVIEW_VETO_LABELS[v]
      expect(label, v).toMatch(/\S/)
      expect(label.length, v).toBeLessThanOrEqual(16)
      // 内部の識別子（英小文字・_）をそのまま見せない。
      expect(label, v).not.toMatch(/[a-z_]{3,}/)
    }
  })

  it('言葉は理由ごとに違う（設定の1行で理由を取り違えない）', () => {
    const labels = Object.values(REVIEW_VETO_LABELS)
    expect(new Set(labels).size).toBe(labels.length)
  })
})

describe('最後の否決の記録（parse / serialize）', () => {
  it.each(REVIEW_VETOES.map((r) => [r]))('往復できる: %s', (reason) => {
    const v = { at: at(10, 15), reason: reason as ReviewVeto }
    expect(parseLastReviewVeto(serializeLastReviewVeto(v))).toEqual(v)
  })

  it.each([
    ['未保存', null],
    ['壊れた JSON', '{oops'],
    ['配列', '[]'],
    ['知らない理由', JSON.stringify({ at: 1, reason: 'nope' })],
    ['時刻が無い', JSON.stringify({ reason: 'near_class' })],
    ['時刻が0', JSON.stringify({ at: 0, reason: 'near_class' })],
    ['時刻が文字列', JSON.stringify({ at: '1', reason: 'near_class' })],
  ])('読めない形は null: %s', (_l, raw) => {
    expect(parseLastReviewVeto(raw)).toBeNull()
  })
})

describe('設定の1行（formatReviewPromptLine）', () => {
  it('否決の記録だけ: 出していない（理由・時刻）', () => {
    expect(
      formatReviewPromptLine({ disabled: null, lastVeto: { at: at(10, 15, 9, 5), reason: 'near_class' }, lastRequestAt: null }),
    ).toBe('評価のお願い：出していない（理由：授業の前後・10/15 09:05）')
  })

  it('お願いの後に否決があれば、理由と最後にお願いした日を並べる', () => {
    expect(
      formatReviewPromptLine({
        disabled: null,
        lastVeto: { at: at(10, 15), reason: 'session_requested' },
        lastRequestAt: at(10, 1),
      }),
    ).toBe('評価のお願い：出していない（理由：この起動でお願い済み・10/15 12:00）・最後にお願いした日：2026/10/01')
  })

  it('最後がお願い（否決より新しい）なら、最後にお願いした日', () => {
    expect(
      formatReviewPromptLine({ disabled: null, lastVeto: { at: at(9, 30), reason: 'too_new' }, lastRequestAt: at(10, 1) }),
    ).toBe('評価のお願い：最後にお願いした日：2026/10/01')
  })

  it('記録が無ければ、まだ判定していない', () => {
    expect(formatReviewPromptLine({ disabled: null, lastVeto: null, lastRequestAt: null })).toBe(
      '評価のお願い：まだ判定していません',
    )
  })

  it('評価そのものをしない版・状態（製品版でない・デモ）は、その理由を記録より優先する', () => {
    const lastVeto = { at: at(10, 15), reason: 'near_class' as const }
    expect(formatReviewPromptLine({ disabled: 'not_production', lastVeto, lastRequestAt: null })).toBe(
      '評価のお願い：出していない（理由：製品版ではない）',
    )
    expect(formatReviewPromptLine({ disabled: 'demo', lastVeto: null, lastRequestAt: null })).toBe(
      '評価のお願い：出していない（理由：デモの表示中）',
    )
  })
})

/**
 * 外へ送らないことの固定（ソースを読む形）。否決の記録を読み込んでよいのは、書き手（ホームの hook）・
 * 保存層・表示（設定画面）だけ。フィードバック・不具合報告（src/report/）やメール本文の組み立てからは届かない。
 */
describe('否決の記録は端末の外へ送らない（ラチェット）', () => {
  const SRC = join(__dirname, '..')
  const list = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      if (e.name === 'node_modules') return []
      const p = join(dir, e.name)
      if (e.isDirectory()) return list(p)
      return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [p] : []
    })
  const files = list(SRC).map((f) => ({ rel: relative(SRC, f).split(sep).join('/'), text: readFileSync(f, 'utf8') }))
  const strip = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  const IMPORTS_VETO = /(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"][^'"]*\/(?:reviewVeto|reviewVetoStore)['"]/

  it('計器の陽性対照: 実物の src/ を読めていて、報告の組み立て（src/report/）が在る', () => {
    expect(files.length).toBeGreaterThan(100)
    expect(files.find((f) => f.rel === 'report/feedback.ts')).toBeDefined()
    expect(files.find((f) => f.rel === 'report/FeedbackSheet.tsx')).toBeDefined()
    expect(IMPORTS_VETO.test("import { loadLastReviewVeto } from '../storage/reviewVetoStore'")).toBe(true)
    expect(IMPORTS_VETO.test("const m = await import('../review/reviewVeto')")).toBe(true)
    expect(IMPORTS_VETO.test("import { decideReview } from '../review/reviewGate'")).toBe(false)
  })

  it('否決の記録・表示を読み込むのは hook・保存層・設定画面だけ', () => {
    const hits = files.filter((f) => IMPORTS_VETO.test(strip(f.text))).map((f) => f.rel).sort()
    expect(hits).toEqual(['review/useStoreReviewPrompt.ts', 'screens/SettingsScreen.tsx', 'storage/reviewVetoStore.ts'])
  })

  it('保存キー（review.lastVeto）を書いているのは保存層だけ', () => {
    const hits = files.filter((f) => strip(f.text).includes('review.lastVeto')).map((f) => f.rel)
    expect(hits).toEqual(['storage/reviewVetoStore.ts'])
  })

  it('src/report/ は否決の記録にも評価の状態にも触れない', () => {
    for (const f of files.filter((x) => x.rel.startsWith('report/'))) {
      const t = strip(f.text)
      expect(t, f.rel).not.toMatch(/reviewVeto|ReviewVeto|reviewState|評価のお願い/)
    }
  })

  it('設定画面は、表示の1行をフィードバックの画面へ渡さない', () => {
    const settings = strip(files.find((f) => f.rel === 'screens/SettingsScreen.tsx')!.text)
    const sheet = settings.match(/<FeedbackSheet[\s\S]*?\/>/g) ?? []
    expect(sheet.length).toBe(1)
    expect(sheet[0]).not.toMatch(/reviewLine|ReviewVeto|reviewVeto/)
  })
})
