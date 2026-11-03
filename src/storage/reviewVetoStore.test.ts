import { describe, it, expect, beforeEach, vi } from 'vitest'

// AsyncStorage をモック（reviewStateStore.test.ts と同方式）。
const mockStore: Record<string, string> = {}
const getItem = vi.fn((key: string): Promise<string | null> => Promise.resolve(mockStore[key] ?? null))
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: (key: string) => getItem(key),
    setItem: vi.fn((key: string, value: string) => {
      mockStore[key] = value
      return Promise.resolve()
    }),
    removeItem: vi.fn((key: string) => {
      delete mockStore[key]
      return Promise.resolve()
    }),
  },
}))

import { REVIEW_VETO_KEY, loadLastReviewVeto, saveLastReviewVeto } from './reviewVetoStore'
import { REVIEW_STATE_KEY, loadReviewState, peekLastRequestAt } from './reviewStateStore'
import { setDemoNamespace } from './asyncStorage'
import { DAY_MS, EMPTY_REVIEW_STATE, serializeReviewState } from '../review/reviewState'

const NOW = new Date(2026, 9, 15, 12, 0, 0).getTime()

describe('reviewVetoStore', () => {
  beforeEach(() => {
    Object.keys(mockStore).forEach((k) => delete mockStore[k])
    getItem.mockImplementation((key: string) => Promise.resolve(mockStore[key] ?? null))
    setDemoNamespace(false)
  })

  it('保存した理由と時刻を読み戻せる・評価の状態とは別のキー', async () => {
    await saveLastReviewVeto(NOW, 'near_class')
    expect(await loadLastReviewVeto()).toEqual({ at: NOW, reason: 'near_class' })
    expect(REVIEW_VETO_KEY).not.toBe(REVIEW_STATE_KEY)
    expect(mockStore[REVIEW_STATE_KEY]).toBeUndefined()
  })

  it('壊れた記録・読めない時は null（例外にしない）', async () => {
    mockStore[REVIEW_VETO_KEY] = '{oops'
    expect(await loadLastReviewVeto()).toBeNull()
    getItem.mockImplementation(() => Promise.reject(new Error('io')))
    expect(await loadLastReviewVeto()).toBeNull()
  })

  it('壊れた否決の記録は、評価の状態の読み込みに影響しない', async () => {
    mockStore[REVIEW_VETO_KEY] = '{oops'
    const s = { ...EMPTY_REVIEW_STATE, firstSeenAt: NOW - 20 * DAY_MS }
    mockStore[REVIEW_STATE_KEY] = serializeReviewState(s)
    expect(await loadReviewState(NOW)).toEqual({ state: s, health: 'ok' })
    expect(mockStore[REVIEW_VETO_KEY]).toBe('{oops')
  })

  it('デモ中はデモ名前空間へ書く（実ユーザーの記録を汚さない）', async () => {
    setDemoNamespace(true)
    await saveLastReviewVeto(NOW, 'demo')
    expect(mockStore[`demo:${REVIEW_VETO_KEY}`]).toBeDefined()
    expect(mockStore[REVIEW_VETO_KEY]).toBeUndefined()
    setDemoNamespace(false)
  })
})

describe('peekLastRequestAt（設定の表示用に読むだけ）', () => {
  beforeEach(() => {
    Object.keys(mockStore).forEach((k) => delete mockStore[k])
    getItem.mockImplementation((key: string) => Promise.resolve(mockStore[key] ?? null))
    setDemoNamespace(false)
  })

  it('最後の依頼の時刻を返す・何も書かない', async () => {
    mockStore[REVIEW_STATE_KEY] = serializeReviewState({ ...EMPTY_REVIEW_STATE, requests: [NOW - 200 * DAY_MS, NOW - DAY_MS] })
    const before = mockStore[REVIEW_STATE_KEY]
    expect(await peekLastRequestAt(NOW)).toBe(NOW - DAY_MS)
    expect(mockStore[REVIEW_STATE_KEY]).toBe(before)
  })

  it('未保存・依頼なし・壊れた保存は null（壊れた保存を直しもしない）', async () => {
    expect(await peekLastRequestAt(NOW)).toBeNull()
    mockStore[REVIEW_STATE_KEY] = serializeReviewState(EMPTY_REVIEW_STATE)
    expect(await peekLastRequestAt(NOW)).toBeNull()
    mockStore[REVIEW_STATE_KEY] = '{oops'
    expect(await peekLastRequestAt(NOW)).toBeNull()
    expect(mockStore[REVIEW_STATE_KEY]).toBe('{oops')
  })
})
