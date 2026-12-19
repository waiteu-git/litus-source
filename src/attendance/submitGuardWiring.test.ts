/**
 * 出席コードの送信 submit() に同期の二重起動ガードがあることを止めるラチェット（監査 L-2）。
 *
 * ボタンの disabled は再レンダー後にしか効かないため、連打すると submit() が2回走り、
 * 送信 JS が2本注入されうる。submitReaction の reactionBusyRef と同じく ref で同期に止める。
 * 解除は phase が 'submitting' を抜けた時（結果・再起動・やり直し）に一本化する＝自動再送は
 * submit() を通らず phase も submitting のままなので、ガードに阻まれない。
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const src = readFileSync('src/attendance/AttendanceEngineProvider.tsx', 'utf8')

describe('🔴 出席コードの送信は連打で二重に走らない', () => {
  it('submit() は先頭で submittingRef を見て、注入より前に同期で立てる', () => {
    const fn = src.slice(src.indexOf('function submit() {'))
    const guard = fn.indexOf('if (submittingRef.current) return')
    const set = fn.indexOf('submittingRef.current = true')
    const inject = fn.indexOf('inject(buildSubmitAttendanceJs(')
    expect(guard).toBeGreaterThan(0)
    expect(set).toBeGreaterThan(guard)
    expect(inject).toBeGreaterThan(set)
  })
  it("phase が 'submitting' を抜けたらガードを下ろす（結果・再起動・やり直しのどれでも）", () => {
    expect(src).toMatch(/if \(state\.phase !== 'submitting'\) submittingRef\.current = false/)
  })
  it('自動再送は submit() を通らない（ガードに阻まれない）', () => {
    const branch = src.slice(src.indexOf('if (retrying) {'), src.indexOf("dispatch({ kind: 'submitResult', result })"))
    expect(branch).toContain('inject(buildSubmitAttendanceJs(lastCodeRef.current))')
    expect(branch).not.toMatch(/\bsubmit\(\)/)
  })
})
