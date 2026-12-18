import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_ORIGIN_WHITELIST, resolveOriginWhitelist } from './webViewOriginWhitelist'

const guardSource = readFileSync(join(__dirname, 'GuardedWebView.tsx'), 'utf8')
const rnwShared = readFileSync(
  join(__dirname, '../../node_modules/react-native-webview/src/WebViewShared.tsx'),
  'utf8',
)

/**
 * react-native-webview の許可判定（WebViewShared.tsx の extractOrigin / compileWhitelist /
 * passesWhitelist）をそのまま写したもの。下のテストで本物の実装と食い違っていないかも見る。
 */
function passesRnwWhitelist(whitelist: readonly string[], url: string): boolean {
  const origin = /^[A-Za-z][A-Za-z0-9+\-.]+:(\/\/)?[^/]*/.exec(url)?.[0] ?? ''
  const esc = (s: string) => s.replace(/[|\\{}()[\]^$+*?.]/g, '\\$&').replace(/-/g, '\\x2d')
  const compiled = ['about:blank', ...whitelist].map((w) => `^${esc(w).replace(/\\\*/g, '.*')}`)
  return compiled.some((re) => new RegExp(re).test(origin))
}

describe('TinyMCE の srcdoc iframe を止めない（2026-12-17 LETUS のオンラインテキスト入力不可）', () => {
  it('写した判定は本物と同じ形をしている（ライブラリ更新で前提が変わったら落ちる）', () => {
    expect(rnwShared).toContain("const defaultOriginWhitelist = ['http://*', 'https://*'] as const;")
    expect(rnwShared).toContain("['about:blank', ...(originWhitelist || [])]")
  })

  it('既定の許可リストのままだと about:srcdoc は取り消される（不具合の再現）', () => {
    expect(passesRnwWhitelist(DEFAULT_ORIGIN_WHITELIST, 'about:srcdoc')).toBe(false)
  })

  it('resolveOriginWhitelist を通すと about:srcdoc が通る', () => {
    expect(passesRnwWhitelist(resolveOriginWhitelist(undefined), 'about:srcdoc')).toBe(true)
  })

  it('http/https/about:blank は従来どおり通り、他のスキームは従来どおり止まる', () => {
    const list = resolveOriginWhitelist(undefined)
    expect(passesRnwWhitelist(list, 'https://letus.ed.tus.ac.jp/mod/assign/view.php?id=1')).toBe(true)
    expect(passesRnwWhitelist(list, 'about:blank')).toBe(true)
    expect(passesRnwWhitelist(list, 'mailto:a@example.com')).toBe(false)
    expect(passesRnwWhitelist(list, 'tel:0300000000')).toBe(false)
    expect(passesRnwWhitelist(list, 'intent://x')).toBe(false)
  })

  it('呼び出し側の指定は残し、about:srcdoc を重ねて足すだけ', () => {
    expect(resolveOriginWhitelist(['*'])).toEqual(['*', 'about:srcdoc'])
    expect(resolveOriginWhitelist(['https://*', 'about:srcdoc'])).toEqual(['https://*', 'about:srcdoc'])
  })
})

/** ラチェット: 生成点で・呼び出し側の指定より後に効かなければ、どこかの画面で無音で戻る。 */
describe('GuardedWebView が許可リストを矯正する', () => {
  it('{...props} より後で originWhitelist={resolveOriginWhitelist(props.originWhitelist)} を渡す', () => {
    const spread = guardSource.indexOf('{...props}')
    const fix = guardSource.indexOf('originWhitelist={resolveOriginWhitelist(props.originWhitelist)}')
    expect(spread).toBeGreaterThan(-1)
    expect(fix).toBeGreaterThan(spread)
  })
})
