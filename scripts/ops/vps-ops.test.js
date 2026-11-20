import assert from 'node:assert/strict'
import { test } from 'node:test'

import { buildDeployCommands, buildRollbackCommands } from './vps-ops.js'

test('deploy builds, starts dependencies and gates rollout on /readyz', () => {
  const commands = buildDeployCommands({
    composeFile: 'docker-compose.yml',
    url: 'https://desk.example.com/readyz',
  })

  assert.deepEqual(commands, [
    'docker compose -f docker-compose.yml build api migrate',
    'docker compose -f docker-compose.yml up -d postgres',
    'docker compose -f docker-compose.yml up -d --no-restart api',
    'curl -fsS --max-time 10 --retry 6 --retry-delay 5 --retry-all-errors "https://desk.example.com/readyz" >/dev/null',
  ])
})

test('rollback fails closed without an explicit image', () => {
  assert.throws(() => buildRollbackCommands({ image: '' }), /rollback exige imagem/)
  assert.throws(() => buildRollbackCommands({ image: 'remotedesk-api:../../etc' }), /unsafe image reference/)
})

test('rollback preserves the database and checks readiness', () => {
  const commands = buildRollbackCommands({
    image: 'remotedesk-api:stable',
    url: 'https://desk.example.com/readyz',
  })

  assert.deepEqual(commands, [
    'docker tag remotedesk-api:stable remotedesk-api:latest',
    'docker compose up -d --no-restart api',
    'curl -fsS --max-time 10 --retry 6 --retry-delay 5 --retry-all-errors "https://desk.example.com/readyz" >/dev/null',
  ])
  assert.ok(!commands.some((command) => /postgres|migrate|down|rm /.test(command)))
})
