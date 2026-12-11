/**
 * Unit tests for `resolveLaunchToken` — the browser login token across DSH
 * generations.
 *
 * DSH ≤ 0.2.2 keeps the token in Connection (`authenticatedUrl`). DSH ≥ 0.2.3
 * removed that method; the Token provider contributes its signed URL through
 * the public `webserver/entry-url` event instead. Getting this wrong is not a
 * cosmetic bug: the panel's link, its QR code and the pairing redirect all go
 * dead. These cases run against the real source module.
 *
 *   node tests/compat.test.mjs
 */
import { Config, resolveLaunchToken } from '../src/index.js'

const failures = []
const check = (label, condition, extra = '') => {
  if (condition) {
    console.log(`✅ ${label}`)
  } else {
    failures.push(label)
    console.log(`❌ ${label}${extra ? ` — ${extra}` : ''}`)
  }
}

/** DSH ≤ 0.2.2: Connection owns the token. */
const legacyCtx = (href) => ({
  connection: {
    authenticatedUrl: (base) => new URL(href ?? `${base}?token=LEGACY-TOKEN`).href,
  },
  webServer: {},
  emit: () => {},
})

/** DSH ≥ 0.2.3: no Connection method; the Token provider answers entry-url. */
const modernCtx = (token, { throws = false } = {}) => ({
  connection: {},
  webServer: { id: 'webserver' },
  emit: (_subject, name, base, entries) => {
    if (throws) throw new Error('no entry-url listeners')
    if (name !== 'webserver/entry-url') return
    if (token !== null) entries.push({ label: 'dsh web', url: `${base}?token=${token}`, open: true })
    entries.push({ label: 'decoy', url: 'http://127.0.0.1/' })
  },
})

check('0.2.2：从 connection.authenticatedUrl 取 token', resolveLaunchToken(legacyCtx()) === 'LEGACY-TOKEN')
check('0.2.3：从 webserver/entry-url 的签名 URL 取 token', resolveLaunchToken(modernCtx('ENTRY-TOKEN')) === 'ENTRY-TOKEN')
check(
  '两者都在时以 0.2.2 的 Connection 为准',
  resolveLaunchToken({ ...legacyCtx(), emit: modernCtx('ENTRY-TOKEN').emit }) === 'LEGACY-TOKEN',
)
check(
  '0.2.2 的 URL 不带 token 时回落到 entry-url',
  resolveLaunchToken({
    connection: { authenticatedUrl: (base) => new URL(base).href },
    webServer: {},
    emit: modernCtx('FALLBACK-TOKEN').emit,
  }) === 'FALLBACK-TOKEN',
)
check(
  'authenticatedUrl 抛错时回落到 entry-url',
  resolveLaunchToken({
    connection: {
      authenticatedUrl: () => {
        throw new Error('removed in a newer DSH')
      },
    },
    webServer: {},
    emit: modernCtx('FALLBACK-TOKEN').emit,
  }) === 'FALLBACK-TOKEN',
)
check('没有 Token provider（entry-url 无监听）→ 空串', resolveLaunchToken(modernCtx(null)) === '')
check('entry-url 事件抛错 → 空串（不冒泡）', resolveLaunchToken(modernCtx('X', { throws: true })) === '')
check(
  'entry-url 没有 token 查询参数 → 空串',
  resolveLaunchToken({
    connection: {},
    webServer: {},
    emit: (_subject, _name, _base, entries) => entries.push({ label: 'x', url: 'http://127.0.0.1/' }),
  }) === '',
)
check('没有连接/没有 webServer → 空串（不抛错）', resolveLaunchToken({}) === '' && resolveLaunchToken(undefined) === '')

// The config schema keeps its shipped defaults and accepts a stored config that
// predates this fix (the plugin may be upgraded in place).
try {
  const defaults = Config({})
  check(
    'Config 默认值保持不变（volatile 开关 + servePort=443）',
    typeof defaults.enabled?.get === 'function' && defaults.servePort === 443 && defaults.pairing === true,
  )
} catch (error) {
  check(`Config 解析未抛错（实际：${error?.message ?? error}）`, false)
}

console.log(`\n${failures.length === 0 ? 'PASS' : `FAIL（${failures.length} 项）`}`)
if (failures.length > 0) {
  for (const line of failures) console.log(`  · ${line}`)
  process.exitCode = 1
}
