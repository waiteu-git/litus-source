import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

/**
 * 課題の自分用メモは端末の外へ出さない（フィードバック・不具合報告の本文・メール・診断の書き出しに入れない）。
 *
 * src/report/ の各ファイルから相対 import を推移的にたどり、メモのストア・直列化・入力部品に
 * 1つも届かないことを固定する。型だけの import（import type / export type）は実行時に消えるので数えない。
 * あわせて、保存キーの文字列を src/report/ に直接書いていないことも見る。
 */

const SRC = resolve(__dirname, '..')
const REPORT = join(SRC, 'report')

const FORBIDDEN = [
  'storage/assignmentMemoStore.ts',
  'storage/assignmentMemoSerialize.ts',
  'assignments/AssignmentMemoField.tsx',
  'assignments/AssignmentMemoCard.tsx',
]

const SPEC_RES = [
  /^[ \t]*import[ \t]+(?!type[ \t])[^;]*?from[ \t]*['"]([^'"]+)['"]/gm,
  /^[ \t]*import[ \t]*['"]([^'"]+)['"]/gm,
  /^[ \t]*export[ \t]*(?:\*|\{)[^;]*?from[ \t]*['"]([^'"]+)['"]/gm,
  /(?<!\btypeof\s+)(?<![\w$.])import\s*\(\s*['"]([^'"]+)['"]/g,
  /(?<![\w$.])require\s*\(\s*['"]([^'"]+)['"]/g,
]

function relativeSpecs(source: string): string[] {
  const out: string[] = []
  for (const re of SPEC_RES) {
    re.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = re.exec(source)) !== null) if (m[1].startsWith('.')) out.push(m[1])
  }
  return out
}

function resolveFile(fromFile: string, spec: string): string | null {
  const base = resolve(dirname(fromFile), spec)
  for (const cand of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) {
    if (existsSync(cand) && statSync(cand).isFile()) return cand
  }
  return null
}

function reachableFrom(entries: string[]): Set<string> {
  const seen = new Set<string>()
  const stack = [...entries]
  while (stack.length) {
    const f = stack.pop()!
    if (seen.has(f)) continue
    seen.add(f)
    for (const spec of relativeSpecs(readFileSync(f, 'utf8'))) {
      const r = resolveFile(f, spec)
      if (r && !seen.has(r)) stack.push(r)
    }
  }
  return seen
}

const reportEntries = readdirSync(REPORT)
  .filter((n) => /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n))
  .map((n) => join(REPORT, n))

describe('課題のメモを外へ出さない（src/report/ のガード）', () => {
  it('src/report/ から推移的にたどっても、メモのストア・部品に届かない', () => {
    expect(reportEntries.length).toBeGreaterThan(0)
    const rel = [...reachableFrom(reportEntries)].map((p) => p.replace(/\\/g, '/').split('/src/')[1])
    expect(rel.filter((p) => FORBIDDEN.includes(p))).toEqual([])
  })

  it('src/report/ にメモの保存キーを直接書いていない', () => {
    for (const f of reportEntries) {
      expect(readFileSync(f, 'utf8')).not.toContain('assignmentMemos')
    }
  })

  it('検出器が働くこと（陽性対照: 詳細画面からはメモのストアに届く）', () => {
    const detail = join(SRC, 'screens', 'LetusAssignmentDetailScreen.tsx')
    const rel = [...reachableFrom([detail])].map((p) => p.replace(/\\/g, '/').split('/src/')[1])
    expect(rel).toContain('storage/assignmentMemoStore.ts')
  })
})
