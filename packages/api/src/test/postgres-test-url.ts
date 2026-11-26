export function postgresTestUrl(value: string | undefined, required = false): string | undefined {
  if (value === undefined) {
    if (required) throw new Error('REMOTEDESK_TEST_DATABASE_URL é obrigatória para o gate PostgreSQL.')
    return undefined
  }

  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error('REMOTEDESK_TEST_DATABASE_URL inválida.')
  }

  const schemas = url.searchParams.getAll('schema')
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol)
    || url.hostname !== '127.0.0.1'
    || url.pathname !== '/remotedesk_validation'
    || url.hash
    || schemas.length > 1
    || schemas.some(schema => schema !== 'public')
    || [...url.searchParams.keys()].some(key => key !== 'schema')
  ) {
    throw new Error('O gate PostgreSQL exige um banco descartável remotedesk_validation em 127.0.0.1, no schema public.')
  }

  return url.href
}

export function getConfiguredPostgresTestUrl(): string | undefined {
  return postgresTestUrl(
    process.env.REMOTEDESK_TEST_DATABASE_URL,
    process.env.REMOTEDESK_REQUIRE_POSTGRES_TESTS === '1',
  )
}
