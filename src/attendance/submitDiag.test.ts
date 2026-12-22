import { describe, expect, it } from 'vitest'
import {
  SUBMIT_DIAG_MAX,
  SUBMIT_MAX_RETRY,
  appendSubmitDiag,
  formatSubmitDiag,
  shouldAutoRetrySubmit,
  toSubmitDiag,
  type SubmitDiag,
} from './submitDiag'
import type { SubmitResult } from './engine'

const base: SubmitResult = { result: '送信しました', ok: false, wrong: false, err: false }
const diag = (at: string): SubmitDiag => ({ at, courseName: null, ok: false, wrong: false, err: false, result: 'x' })

describe('appendSubmitDiag', () => {
  it('新しい順に足す', () => {
    const l = appendSubmitDiag([diag('a')], diag('b'))
    expect(l.map((d) => d.at)).toEqual(['b', 'a'])
  })
  it('上限で古いものを捨てる（無制限に貯めない）', () => {
    let l: SubmitDiag[] = []
    for (let i = 0; i < SUBMIT_DIAG_MAX + 5; i++) l = appendSubmitDiag(l, diag(String(i)))
    expect(l).toHaveLength(SUBMIT_DIAG_MAX)
    expect(l[0].at).toBe(String(SUBMIT_DIAG_MAX + 4)) // 最新が先頭
  })
})

/**
 * 自動再送はネットワーク層の失敗（ajaxError かつ HTTP の応答なし＝status 0 か未観測、
 * timeout/abort/parsererror を除く）の時だけ。status=0 は「届いていない」証明ではないが
 * （送信後のリセットでも 0 になる）、自動再送に最も安全なケースなので1回だけ許す。
 * 応答を受け取ったケースで再送すると、二重登録や誤送信のリスクを抱える。
 */
describe('shouldAutoRetrySubmit', () => {
  const ctx = { tries: 0, attended: false, hasCode: true }

  // status が未観測（undefined）でも再送側に倒す。private の actuator は status を必ず記録する
  // （既定 0）ので、undefined になるのは公開スタブの時だけ。ここで閉じると自動回復が黙って消える。
  it('ajaxError で HTTP の応答なし（status=0 か未観測）なら再送する', () => {
    expect(shouldAutoRetrySubmit({ ...ctx, result: { ...base, ajaxError: 'error', ajaxStatus: 0 } })).toBe(true)
    expect(shouldAutoRetrySubmit({ ...ctx, result: { ...base, ajaxError: 'error', ajaxStatus: undefined } })).toBe(true)
  })
  it('ajaxErrorが無ければ再送しない（届いたかもしれない＝二重登録を避ける）', () => {
    expect(shouldAutoRetrySubmit({ ...ctx, result: base })).toBe(false)
    expect(shouldAutoRetrySubmit({ ...ctx, result: { ...base, ajaxFired: true, ajaxDone: false } })).toBe(false)
  })
  it('コード誤りは再送しない（送っても無意味）', () => {
    expect(shouldAutoRetrySubmit({ ...ctx, result: { ...base, wrong: true, ajaxError: 'error', ajaxStatus: 0 } })).toBe(false)
  })
  // ok は応答文言の一致でしかなく誤爆する（2026-07-22）。一方 ajaxError かつ status=0 は
  // 自動再送に最も安全なケース。ここで止めると誤一致のせいで唯一の自動回復を失う（＝出席が落ちる）。
  it('ok=true でもネットワーク層の失敗（ajaxError・status=0）なら再送する', () => {
    expect(shouldAutoRetrySubmit({ ...ctx, result: { ...base, ok: true, ajaxError: 'error', ajaxStatus: 0 } })).toBe(true)
  })
  it('出席済みなら再送しない', () => {
    expect(shouldAutoRetrySubmit({ ...ctx, attended: true, result: { ...base, ajaxError: 'error', ajaxStatus: 0 } })).toBe(false)
  })
  it('コードを保持していなければ再送しない', () => {
    expect(shouldAutoRetrySubmit({ ...ctx, hasCode: false, result: { ...base, ajaxError: 'error', ajaxStatus: 0 } })).toBe(false)
  })
  // PrimeFaces の onerror は HTTP 4xx/5xx やタイムアウトでも発火し、その時サーバは POST を
  // 処理済みかもしれない（監査 L-1）。再送してよいのは HTTP の応答を一切受け取っていない
  // ネットワーク層の失敗（status=0 か未観測）で、かつタイムアウト・中断ではない時だけ。
  it('HTTP の応答（status>0）を受け取っていたら ajaxError でも再送しない', () => {
    for (const ajaxStatus of [200, 400, 403, 500, 502, 503]) {
      expect(shouldAutoRetrySubmit({ ...ctx, result: { ...base, ajaxError: 'error', ajaxStatus } })).toBe(false)
    }
  })
  it('タイムアウト・中断は status=0 でも再送しない（送信後に切れた＝届いたかもしれない）', () => {
    expect(shouldAutoRetrySubmit({ ...ctx, result: { ...base, ajaxError: 'timeout', ajaxStatus: 0 } })).toBe(false)
    expect(shouldAutoRetrySubmit({ ...ctx, result: { ...base, ajaxError: 'abort', ajaxStatus: 0 } })).toBe(false)
    expect(shouldAutoRetrySubmit({ ...ctx, result: { ...base, ajaxError: 'timeout' } })).toBe(false)
  })
  // parsererror は応答本文を解釈できなかった＝HTTP の応答は届いている（サーバは処理済みかもしれない）。
  it('parsererror は status に関わらず再送しない（応答が届いている）', () => {
    expect(shouldAutoRetrySubmit({ ...ctx, result: { ...base, ajaxError: 'parsererror', ajaxStatus: 0 } })).toBe(false)
    expect(shouldAutoRetrySubmit({ ...ctx, result: { ...base, ajaxError: 'parsererror' } })).toBe(false)
  })
  it('上限を超えたら再送しない（何度も撃たない）', () => {
    expect(shouldAutoRetrySubmit({ ...ctx, tries: SUBMIT_MAX_RETRY, result: { ...base, ajaxError: 'error', ajaxStatus: 0 } })).toBe(false)
  })
})

describe('toSubmitDiag / formatSubmitDiag', () => {
  it('診断値を保持し、コードそのものは持たない', () => {
    const d = toSubmitDiag(
      { ...base, btnFound: true, method: 'onclick', filled: 4, ajaxFired: true, ajaxDone: false, ajaxError: 'error', hint: '認証コードを入力してください' },
      { nowIso: '2026-07-16T10:00:00.000Z', courseName: '線形代数学１', note: '自動再送' },
    )
    expect(d.courseName).toBe('線形代数学１')
    expect(d.note).toBe('自動再送')
    expect(d.ajaxError).toBe('error')
    expect(JSON.stringify(d)).not.toContain('1234')
  })
  it('人が読める形に整形する', () => {
    const s = formatSubmitDiag(
      toSubmitDiag({ ...base, btnFound: true, method: 'onclick', ajaxFired: true, ajaxDone: true, ajaxStatus: 200 }, {
        nowIso: '2026-07-16T10:00:00.000Z',
        courseName: '法学',
      }),
    )
    expect(s).toContain('法学')
    expect(s).toContain('status=200')
    expect(s).toContain('method=onclick')
  })
})

// 診断の表示・伝播にテストが無く、フィールドを落としても全テストが緑のままだった（レビュー指摘）。
describe('診断に「200なのに失敗」の証拠が出る', () => {
  const d: SubmitDiag = {
    at: '2026-07-22T07:48:21.976Z',
    courseName: '基礎電気工学',
    ok: false,
    wrong: false,
    err: true,
    result: 'CLASSが入力を受け付けませんでした（登録されていません）',
    ajaxFired: true,
    ajaxDone: true,
    ajaxStatus: 200,
    ajaxInvalid: true,
    ajaxServerError: 'ViewExpired',
    okBy: '登録しました :: 出席登録しました',
    noneNow: true,
  }

  it('検証NG・サーバ例外を status と並べて出す', () => {
    const s = formatSubmitDiag(d)
    expect(s).toContain('status=200')
    expect(s).toContain('検証NG')
    expect(s).toContain('サーバ例外=ViewExpired')
  })

  it('成功判定の根拠と受付なしの注記を出す', () => {
    const s = formatSubmitDiag(d)
    expect(s).toContain('成功判定の根拠: 登録しました :: 出席登録しました')
    expect(s).toContain('受付中の授業なし')
  })

  it('観測できていない項目は出さない（毎行に空欄を並べない）', () => {
    const s = formatSubmitDiag({ ...d, ajaxInvalid: false, ajaxServerError: undefined, okBy: undefined, noneNow: false })
    expect(s).not.toContain('検証NG')
    expect(s).not.toContain('サーバ例外')
    expect(s).not.toContain('成功判定の根拠')
    expect(s).not.toContain('受付中の授業なし')
  })

  it('toSubmitDiag が新しい観測項目を落とさない', () => {
    const r: SubmitResult = {
      result: 'x',
      ok: false,
      wrong: false,
      err: true,
      ajaxInvalid: true,
      ajaxServerError: 'server-error',
      okBy: '出席済 :: …',
      noneNow: true,
    }
    expect(toSubmitDiag(r, { nowIso: 'now', courseName: null })).toMatchObject({
      ajaxInvalid: true,
      ajaxServerError: 'server-error',
      okBy: '出席済 :: …',
      noneNow: true,
    })
  })
})
