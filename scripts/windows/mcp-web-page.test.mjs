import assert from 'node:assert/strict'
import { test } from 'node:test'
import { completeApproval, page } from './mcp-web-page.mjs'

function render(send) {
  const response = {}
  send({
    writeHead(status, headers) { Object.assign(response, { status, headers }) },
    end(body) { response.body = body },
  })
  return response
}

test('completes OAuth in a new document while keeping the form on the same origin', () => {
  const form = render(res => page(res, '<form action="/approve" method="post"></form>'))
  const redirect = new URL('https://chatgpt.com/connector_platform_oauth_redirect?code=fixture&state=fixture')
  const result = render(res => completeApproval(res, redirect))

  assert.equal(form.headers['referrer-policy'], 'same-origin')
  assert.match(form.headers['content-security-policy'], /form-action 'self'/)
  assert.doesNotMatch(form.headers['content-security-policy'], /script-src/)
  assert.equal(result.status, 200)
  assert.equal(result.headers.location, undefined)
  assert.equal(result.headers['cache-control'], 'no-store')
  assert.equal(result.headers['referrer-policy'], 'no-referrer')
  assert.match(result.headers['content-security-policy'], /form-action 'self'/)
  assert.match(result.body, /href="https:\/\/chatgpt\.com\/connector_platform_oauth_redirect\?code=fixture&amp;state=fixture"/)
  const nonce = result.headers['content-security-policy'].match(/script-src 'nonce-([\w-]+)'/)?.[1]
  assert.ok(nonce)
  assert.ok(result.body.includes(`<script nonce="${nonce}">`))
})
