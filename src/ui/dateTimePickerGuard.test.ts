import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { findStaticImportsOf } from '../nativeModuleGuard'

const PICKER = '@react-native-community/datetimepicker'

/** ラッパー自身だけが datetimepicker を直接 import してよい。 */
const ALLOW = new Set(['ui/DateTimeSheet.tsx'])

function listSources(dir: string): string[] {
  const out: string[] = []
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules') continue
    const p = join(dir, e.name)
    if (e.isDirectory()) out.push(...listSources(p))
    else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) out.push(p)
  }
  return out
}

/**
 * ラチェット: 日付/時刻ピッカーの生成点を src/ui/DateTimeSheet.tsx に一本化する。
 *
 * `@react-native-community/datetimepicker` は **OSで描画のされ方が根本的に違う**（Android は
 * ネイティブダイアログ、iOS はビュー階層へインライン埋め込み）。素で書くと Android では
 * 正しく見えるのに iOS では日付チップが常駐し、自前の欄と合わせて二重表示になる。
 *
 * 実際 3箇所すべてが同じ書き方で、3箇所すべてが iOS で壊れていた（実機 206 で発覚）。
 * 型チェックもテストも通ってしまい、**片方のOSでしか再現しない**ので、面を足した人が
 * 気づける保証が無い。直接 import を禁じておけば、新しい日付入力を足しても漏れない。
 */
describe('日付ピッカー生成点のガード（ラチェット）', () => {
  it('DateTimeSheet 以外は datetimepicker を直接 import しない', () => {
    const srcDir = join(__dirname, '..')
    const offenders: string[] = []
    for (const file of listSources(srcDir)) {
      const rel = file.replace(/\\/g, '/').split('/src/')[1]
      if (ALLOW.has(rel)) continue
      if (findStaticImportsOf(readFileSync(file, 'utf8'), [PICKER]).length > 0) {
        offenders.push(rel)
      }
    }
    expect(offenders).toEqual([])
  })

  it('ラッパーは実際にその依存を使っている（ALLOW が形骸化していない）', () => {
    const wrapper = readFileSync(join(__dirname, 'DateTimeSheet.tsx'), 'utf8')
    expect(findStaticImportsOf(wrapper, [PICKER]).length).toBe(1)
  })
})

/** ラッパー内の `<DateTimePicker ... />` 要素を属性文字列ごと取り出す。 */
function pickerElements(src: string): string[] {
  return [...src.matchAll(/<DateTimePicker\b([\s\S]*?)\/>/g)].map((m) => m[1])
}

/** `name={...}` の中身（波括弧の対応を数えて取る）。無ければ null。 */
function jsxProp(attrs: string, name: string): string | null {
  const start = attrs.search(new RegExp(`\\b${name}=\\{`))
  if (start < 0) return null
  let i = attrs.indexOf('{', start)
  const from = i + 1
  for (let depth = 0; i < attrs.length; i++) {
    if (attrs[i] === '{') depth++
    else if (attrs[i] === '}' && --depth === 0) return attrs.slice(from, i).trim()
  }
  return null
}

/**
 * `const name = useCallback(...)` の呼び出しの括弧の対応を数えて切り出し、最後の引数が空配列 `[]` かを見る。
 * 宣言が無ければ false（fail-open にしない）。
 */
function isEmptyDepsCallback(src: string, name: string): boolean {
  const head = `const ${name} = useCallback(`
  const start = src.indexOf(head)
  if (start < 0) return false
  const from = start + head.length
  for (let i = from, depth = 1; i < src.length; i++) {
    if (src[i] === '(') depth++
    else if (src[i] === ')' && --depth === 0) return /,\s*\[\s*\],?\s*$/.test(src.slice(from, i))
  }
  return false
}

/**
 * Android のダイアログは **開いている間に再レンダーされても開き直さない** こと。
 *
 * datetimepicker（9.1.0）の Android 版は `onChange` の同一性か `value` の時刻が変わるたびに
 * `DateTimePickerAndroid.open` を呼び直し、ネイティブ側は開いているダイアログを
 * updateDate/updateTime で初期値へ戻す。親は 30 秒ごと（出席中は 1 秒ごと）に再レンダー
 * されるので、インラインの矢印関数や毎レンダー作る Date を渡すと、選んでいる途中の日付が
 * 今日へ巻き戻る（実機で発覚・型チェックもテストも通る）。
 * vitest はレンダラを持たないので、ソースの形で「安定した参照を渡している」ことを固定する。
 */
describe('Android の日付ダイアログは再レンダーで巻き戻らない（ソースの形のガード）', () => {
  const wrapper = readFileSync(join(__dirname, 'DateTimeSheet.tsx'), 'utf8')
  const android = pickerElements(wrapper).filter((a) => !/display="spinner"/.test(a))

  it('Android 向けの DateTimePicker がちょうど1つある', () => {
    expect(android).toHaveLength(1)
  })

  it('onChange はレンダーをまたいで同一の参照（空依存の useCallback）を渡す', () => {
    const onChange = jsxProp(android[0], 'onChange')
    // インラインの関数式だとレンダーごとに別物になり、ダイアログが開き直される。
    expect(onChange).toMatch(/^[A-Za-z_$][\w$]*$/)
    expect(isEmptyDepsCallback(wrapper, onChange!)).toBe(true)
  })

  it('空依存の判定は、依存つきの useCallback を後ろの別の `, [])` で通さない', () => {
    // 最小一致の正規表現だと、依存が空でない宣言から後ろのコードの `, [])` まで飛んで通ってしまっていた。
    const loose = 'const h = useCallback((e) => f(e), [dep])\nconst g = useMemo(() => 1, [])\n'
    expect(isEmptyDepsCallback(loose, 'h')).toBe(false)
    expect(isEmptyDepsCallback('const h = useCallback(\n  (e) => f(e),\n  [],\n)\n', 'h')).toBe(true)
  })

  it('value は開いた時点で凍結した値（useState の初期値）を渡す', () => {
    const value = jsxProp(android[0], 'value')
    // props から直接渡すと、呼び出し側が毎レンダー作る Date で時刻が変わり開き直される。
    expect(value).toMatch(/^[A-Za-z_$][\w$]*$/)
    expect(wrapper).toMatch(new RegExp(`const \\[${value}\\] = useState\\(`))
  })
})
