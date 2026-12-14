import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// SDK 58（RN 0.88 → AGP 9）で R8 の既定が厳格になり、中身を書かない `-keep class X` は
// 引数なしの生成子を残さなくなった（android.r8.strictFullModeForKeepRules の既定が true）。
// ライブラリの consumer rules はその書き方のままなので、反射で生成子を呼ぶクラスは
// リリース版でだけ壊れる。tsc もテストも debug ビルドも通るので、ここで値を固定する。
// android/ は prebuild の生成物なので、規則は app.json（expo-build-properties）に置く。
const ROOT = join(__dirname, '..', '..')
const appJson = JSON.parse(readFileSync(join(ROOT, 'app.json'), 'utf8'))

function extraProguardRules(): string {
  const plugins: unknown[] = appJson.expo.plugins
  const entry = plugins.find(
    (p): p is [string, { android?: { extraProguardRules?: string } }] =>
      Array.isArray(p) && p[0] === 'expo-build-properties',
  )
  return entry?.[1]?.android?.extraProguardRules ?? ''
}

describe('R8 の keep 規則（AGP 9 の厳格モード対策）', () => {
  it('Room のデータベース実装の生成子を残す', () => {
    // 無いと WorkManagerInitializer が WorkDatabase_Impl を作れず、起動時に落ちる（タブレットで実際に落ちた）。
    expect(extraProguardRules()).toContain('-keep class * extends androidx.room.RoomDatabase { <init>(); }')
  })

  it('WorkManager の InputMerger の生成子を残す', () => {
    // 無いとウィジェットの裏の更新（OneTimeWorkRequest）が毎回
    // 「WM-InputMerger: NoSuchMethodException OverwritingInputMerger.<init>」で失敗し、描き直されない
    // （2026-12-14 にタブレットのリリース版で実測）。
    expect(extraProguardRules()).toContain('-keep class * extends androidx.work.InputMerger { <init>(); }')
  })
})
