import { describe, it, expect, beforeEach, vi } from 'vitest'

/**
 * 課題の自分用メモのストア。AsyncStorage を端末の中の表で置き換え、
 * 保存・読み込み・課題の記録との分離・「すべてのデータをリセット」で消えることを固定する。
 */

const mem = new Map<string, string>()

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (k: string) => (mem.has(k) ? mem.get(k)! : null),
    setItem: async (k: string, v: string) => {
      mem.set(k, v)
    },
    removeItem: async (k: string) => {
      mem.delete(k)
    },
    clear: async () => {
      mem.clear()
    },
    getAllKeys: async () => [...mem.keys()],
    multiRemove: async (keys: string[]) => {
      for (const k of keys) mem.delete(k)
    },
  },
}))
vi.mock('../notifications/notifier', () => ({
  cancelAllScheduledNotifications: async () => undefined,
}))
vi.mock('../widget/updateWidget', () => ({ notifyWidgetDataChanged: () => {} }))
vi.mock('./cookies', () => ({
  clearAllCookies: async () => undefined,
}))

import {
  ASSIGNMENT_MEMO_KEY,
  loadAssignmentMemos,
  removeAssignmentMemo,
  saveAssignmentMemo,
} from './assignmentMemoStore'
import { mutateAssignments } from './assignmentsStore'
import { resetAllData } from './resetAll'
import { setDemoNamespace } from './asyncStorage'

const URL_A = 'https://letus.ed.tus.ac.jp/mod/assign/view.php?id=1'
const NOW = new Date('2026-10-21T00:00:00.000Z')

beforeEach(() => {
  mem.clear()
  setDemoNamespace(false)
})

describe('assignmentMemoStore', () => {
  it('保存したメモを読み込める', async () => {
    await saveAssignmentMemo(URL_A, '図を描く', NOW)
    expect(await loadAssignmentMemos()).toEqual({ [URL_A]: { text: '図を描く', updatedAt: NOW.toISOString() } })
  })

  it('課題の記録とは別のキーに置く', async () => {
    expect(ASSIGNMENT_MEMO_KEY).not.toBe('letus.assignments.v1')
    await saveAssignmentMemo(URL_A, 'x', NOW)
    expect([...mem.keys()]).toEqual([ASSIGNMENT_MEMO_KEY])
  })

  it('同期で課題の記録が書き換わっても・課題が消えてもメモは残る', async () => {
    await saveAssignmentMemo(URL_A, '残る', NOW)
    // 同期の失敗などで課題の表が空になった状況。
    await mutateAssignments(() => ({}))
    expect((await loadAssignmentMemos())[URL_A]?.text).toBe('残る')
  })

  it('壊れたデータが入っていても落ちずに空として読み、上書きで直る', async () => {
    mem.set(ASSIGNMENT_MEMO_KEY, '{broken')
    expect(await loadAssignmentMemos()).toEqual({})
    await saveAssignmentMemo(URL_A, 'y', NOW)
    expect((await loadAssignmentMemos())[URL_A]?.text).toBe('y')
  })

  it('空で保存すると消える・removeAssignmentMemo でも消える', async () => {
    await saveAssignmentMemo(URL_A, 'a', NOW)
    await saveAssignmentMemo('b', 'b', NOW)
    await saveAssignmentMemo(URL_A, '  ', NOW)
    expect(Object.keys(await loadAssignmentMemos())).toEqual(['b'])
    await removeAssignmentMemo('b')
    expect(await loadAssignmentMemos()).toEqual({})
  })

  it('1000字を超える入力は 1000字で保存する', async () => {
    await saveAssignmentMemo(URL_A, 'z'.repeat(1200), NOW)
    expect((await loadAssignmentMemos())[URL_A]?.text).toHaveLength(1000)
  })

  it('並んだ書き込みでも取りこぼさない（直列キュー）', async () => {
    await Promise.all([saveAssignmentMemo('a', '1', NOW), saveAssignmentMemo('b', '2', NOW), saveAssignmentMemo('c', '3', NOW)])
    expect(Object.keys(await loadAssignmentMemos()).sort()).toEqual(['a', 'b', 'c'])
  })
})

describe('「すべてのデータをリセット」でメモも消える', () => {
  it('通常時: リセット後はメモのキーが残らない', async () => {
    await saveAssignmentMemo(URL_A, '消える', NOW)
    expect(mem.has(ASSIGNMENT_MEMO_KEY)).toBe(true)
    await resetAllData()
    expect(mem.has(ASSIGNMENT_MEMO_KEY)).toBe(false)
    expect(await loadAssignmentMemos()).toEqual({})
  })

  it('デモ中: デモのメモだけ消え、実ユーザーのメモは残る', async () => {
    await saveAssignmentMemo(URL_A, '本物', NOW)
    setDemoNamespace(true)
    await saveAssignmentMemo(URL_A, 'デモ', NOW)
    await resetAllData()
    expect(await loadAssignmentMemos()).toEqual({})
    setDemoNamespace(false)
    expect((await loadAssignmentMemos())[URL_A]?.text).toBe('本物')
  })
})
