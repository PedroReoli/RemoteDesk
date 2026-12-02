const CODE = /^RD1\.[A-Za-z0-9_-]{59}\.[A-Za-z0-9_-]{22}$/
const INVITE_PATH = '/convite'

export function supportInviteLink(origin: string, code: string): string | null {
  if (code.length !== 86 || !CODE.test(code)) return null
  try {
    const url = new URL(INVITE_PATH, origin)
    if (url.protocol !== 'https:' || url.username || url.password) return null
    url.hash = code
    return url.href
  } catch {
    return null
  }
}

export function readSupportInvite(value: string, origin: string): string | null {
  const input = value.trim()
  if (input.length === 86 && CODE.test(input)) return input
  if (input.length > 2048) return null
  try {
    const url = new URL(input)
    const code = url.hash.slice(1)
    return supportInviteLink(origin, code) === input ? code : null
  } catch {
    return null
  }
}
