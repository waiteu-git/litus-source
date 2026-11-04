import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * 時間割グリッドの「補講だけが入った空きコマ」の配線ラチェット（ソースを読んで検査する）。
 *
 * 空きコマはタップで個人予定の追加（その曜日・時限つき）を開く。補講を描くために空きコマを View にすると、
 * その週はそのコマに個人予定を足せなくなっていた（2026-11-04 のレビュー）。vitest はレンダラを持たないので、
 * 補講の枝も空きコマと同じ遷移を持つことをソースの形で固定する。
 */
const src = readFileSync(join(__dirname, 'TimetableScreen.tsx'), 'utf8')

/** 補講の枝（`mks.length > 0 ? (` から次の空きコマの枝の手前まで）。見つからなければ失敗させる。 */
function makeupBranch(): string {
  const start = src.indexOf('mks.length > 0 ? (')
  expect(start, '補講の枝が見つからない').toBeGreaterThan(-1)
  const end = src.indexOf(') : (', start)
  expect(end, '補講の枝の終端が見つからない').toBeGreaterThan(start)
  return src.slice(start, end)
}

describe('グリッドの補講だけのコマも、空きコマと同じく個人予定の追加を開く', () => {
  it('補講の枝は Pressable で、その曜日・時限つきで PersonalEventForm へ遷移する', () => {
    const branch = makeupBranch()
    expect(branch).toMatch(/<Pressable\b/)
    expect(branch).toMatch(/navigation\.navigate\('PersonalEventForm', \{ day: d as PersonalDayKey, period: p \}\)/)
  })
})
