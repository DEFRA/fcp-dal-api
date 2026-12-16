import jwt from 'jsonwebtoken'
import StatusCodes from 'http-status-codes'
import { errors } from 'jose'
import { generateKeyPairSync } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { config } from '../../../app/config.js'
import { BadRequest, Forbidden, Unauthorized } from '../../../app/errors/graphql.js'

const info = vi.fn()
vi.doMock('../../../app/logger/logger.js', () => ({
  logger: { info, debug: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))
const { CRN_MISMATCH_MESSAGE, defraIdContext } = await import('../../../app/auth/defra-id.js')

describe('defraIdContext', () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const { privateKey: wrongPrivateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })

  const issuer = config.get('defraId.issuer')
  const audience = 'defra-id-test-audience'

  const signToken = (payload, key = privateKey) =>
    jwt.sign({ iss: issuer, aud: audience, ...payload }, key, {
      algorithm: 'RS256',
      expiresIn: '1h'
    })

  const jwksDataSource = () => ({ getPublicKey: vi.fn().mockResolvedValue(publicKey) })

  const traceId = 'trace-id'

  const originalGet = config.get.bind(config)
  let configGetSpy

  beforeEach(() => {
    configGetSpy = vi
      .spyOn(config, 'get')
      .mockImplementation((path) => (path === 'auth.disabled' ? false : originalGet(path)))
  })

  afterEach(() => {
    configGetSpy.mockRestore()
  })

  describe('token verification', () => {
    test('throws Unauthorized when the token is malformed', async () => {
      const jwks = jwksDataSource()

      await expect(
        defraIdContext({ externalAuthHeader: 'not-a-jwt' }, { traceId, jwksDataSource: jwks })
      ).rejects.toThrow(Unauthorized)

      expect(jwks.getPublicKey).not.toHaveBeenCalled()
    })

    test('throws Unauthorized when the signing algorithm is unsupported', async () => {
      const jwks = jwksDataSource()
      const token = jwt.sign({ iss: issuer, aud: audience, contactId: '9234567890' }, privateKey, {
        algorithm: 'RS512',
        expiresIn: '1h'
      })

      await expect(
        defraIdContext({ externalAuthHeader: token }, { traceId, jwksDataSource: jwks })
      ).rejects.toThrow(Unauthorized)

      expect(jwks.getPublicKey).not.toHaveBeenCalled()
    })

    test.each([new errors.JWKSNoMatchingKey(), new errors.JWKSMultipleMatchingKeys()])(
      'throws Unauthorized when signing key resolution fails with $code',
      async (error) => {
        const jwks = jwksDataSource()
        jwks.getPublicKey.mockRejectedValue(error)

        const token = signToken({ contactId: '9234567890' })

        await expect(
          defraIdContext({ externalAuthHeader: token }, { traceId, jwksDataSource: jwks })
        ).rejects.toThrow(Unauthorized)
      }
    )

    test.each([
      new Error('Unable to retrieve signing keys'),
      new errors.JWKSTimeout(),
      new errors.JWKSInvalid()
    ])(
      'throws Service Unavailable when signing keys cannot be retrieved: $message',
      async (error) => {
        const jwks = jwksDataSource()
        jwks.getPublicKey.mockRejectedValue(error)

        const token = signToken({ contactId: '9234567890' })

        await expect(
          defraIdContext({ externalAuthHeader: token }, { traceId, jwksDataSource: jwks })
        ).rejects.toMatchObject({
          message: 'Service Unavailable',
          extensions: {
            code: 'SERVICE UNAVAILABLE',
            http: {
              status: StatusCodes.SERVICE_UNAVAILABLE
            }
          }
        })
      }
    )

    test('throws Unauthorized when the token has no expiry', async () => {
      const token = jwt.sign({ iss: issuer, aud: audience, contactId: '9234567890' }, privateKey, {
        algorithm: 'RS256'
      })

      await expect(
        defraIdContext({ externalAuthHeader: token }, { traceId, jwksDataSource: jwksDataSource() })
      ).rejects.toThrow(Unauthorized)
    })

    test('throws Unauthorized when the token has expired', async () => {
      const token = jwt.sign({ iss: issuer, aud: audience, contactId: '9234567890' }, privateKey, {
        algorithm: 'RS256',
        expiresIn: -60
      })

      await expect(
        defraIdContext({ externalAuthHeader: token }, { traceId, jwksDataSource: jwksDataSource() })
      ).rejects.toThrow(Unauthorized)
    })

    test('throws Unauthorized when the token is not yet valid', async () => {
      const token = jwt.sign({ iss: issuer, aud: audience, contactId: '9234567890' }, privateKey, {
        algorithm: 'RS256',
        expiresIn: '1h',
        notBefore: 60
      })

      await expect(
        defraIdContext({ externalAuthHeader: token }, { traceId, jwksDataSource: jwksDataSource() })
      ).rejects.toThrow(Unauthorized)
    })

    test.each([
      ['missing issuer', { iss: undefined }],
      ['incorrect issuer', { iss: 'https://unexpected-issuer.example.com' }],
      ['empty issuer', { iss: '' }],
      ['missing audience', { aud: undefined }],
      ['null audience', { aud: null }],
      ['empty audience', { aud: '' }],
      ['blank audience', { aud: ' ' }],
      ['numeric audience', { aud: 123 }],
      ['boolean audience', { aud: true }],
      ['object audience', { aud: {} }],
      ['empty audience array', { aud: [] }],
      ['audience array containing an empty string', { aud: [audience, ''] }],
      ['audience array containing a blank string', { aud: [audience, ' '] }],
      ['audience array containing a number', { aud: [audience, 123] }],
      ['audience array containing null', { aud: [audience, null] }],
      ['nested audience array', { aud: [[audience]] }]
    ])('throws Unauthorized when the token has %s', async (_description, claims) => {
      const token = signToken({ contactId: '9234567890', ...claims })

      await expect(
        defraIdContext({ externalAuthHeader: token }, { traceId, jwksDataSource: jwksDataSource() })
      ).rejects.toThrow(Unauthorized)
    })

    test.each([
      ['string', 'another-audience'],
      ['array', ['another-audience', 'additional-audience']]
    ])('accepts a well-formed audience supplied as a %s', async (_description, aud) => {
      const token = signToken({
        contactId: '9234567890',
        aud
      })

      const ctx = await defraIdContext(
        { externalAuthHeader: token },
        { traceId, jwksDataSource: jwksDataSource() }
      )

      expect(ctx.crn()).toBe('9234567890')
    })

    test.each([
      ['defraId.issuer', null],
      ['defraId.issuer', undefined],
      ['defraId.issuer', ''],
      ['defraId.issuer', 'not-a-url']
    ])('rejects authentication when %s is configured as %j', async (configKey, value) => {
      const jwks = jwksDataSource()
      const token = signToken({ contactId: '9234567890' })

      configGetSpy.mockImplementation((path) => {
        if (path === configKey) {
          return value
        }

        return path === 'auth.disabled' ? false : originalGet(path)
      })

      await expect(
        defraIdContext({ externalAuthHeader: token }, { traceId, jwksDataSource: jwks })
      ).rejects.toThrow(Unauthorized)

      expect(jwks.getPublicKey).not.toHaveBeenCalled()
    })
  })

  describe('crn', () => {
    test('extracts crn from a verified token', async () => {
      const token = signToken({ contactId: '9234567890' })

      const ctx = await defraIdContext(
        { externalAuthHeader: token },
        { traceId, jwksDataSource: jwksDataSource() }
      )

      expect(ctx.crn()).toEqual('9234567890')
    })

    test('returns crn as a string when contactId is a number in the token', async () => {
      const token = signToken({ contactId: 9234567890 })

      const ctx = await defraIdContext(
        { externalAuthHeader: token },
        { traceId, jwksDataSource: jwksDataSource() }
      )

      expect(ctx.crn()).toBe('9234567890')
    })

    test.each([
      [null],
      [true],
      [{}],
      [[]],
      [{ crn: '9234567890' }],
      [''],
      [' '],
      ['not-a-crn'],
      ['823456789'],
      ['92345678901'],
      ['0000000000'], // sfd-id-check: allow
      [' 9234567890'],
      ['9234567890 '],
      ['9234567890\n'],
      ['923456789.0'],
      [-9234567890],
      [9234567890.5],
      [0]
    ])('throws BadRequest when contactId is invalid: %j', async (contactId) => {
      const token = signToken({ contactId })

      const ctx = await defraIdContext(
        { externalAuthHeader: token },
        { traceId, jwksDataSource: jwksDataSource() }
      )

      expect(() => ctx.crn()).toThrow(new BadRequest('Defra ID token does not contain crn'))
    })

    test('throws BadRequest when the verified token does not contain crn', async () => {
      const token = signToken({})

      const ctx = await defraIdContext(
        { externalAuthHeader: token },
        { traceId, jwksDataSource: jwksDataSource() }
      )

      expect(() => ctx.crn()).toThrow(new BadRequest('Defra ID token does not contain crn'))
    })

    test('throws an error when the token signature is invalid', async () => {
      const token = signToken({ contactId: '9234567890' }, wrongPrivateKey)

      await expect(
        defraIdContext({ externalAuthHeader: token }, { traceId, jwksDataSource: jwksDataSource() })
      ).rejects.toThrow(new Unauthorized('Defra ID token failed verification'))
    })
  })

  describe('assertCrnMatchesToken', () => {
    const externalUserCrn = '9234567890'
    const anotherUsersCrn = '9111111111'

    const contextFor = (payload) =>
      defraIdContext(
        { externalAuthHeader: signToken(payload) },
        { traceId, jwksDataSource: jwksDataSource() }
      )

    test('allows the crn in the token', async () => {
      const ctx = await contextFor({ contactId: externalUserCrn })

      expect(() => ctx.assertCrnMatchesToken(externalUserCrn)).not.toThrow()
    })

    test('allows the crn in the token when given as a number', async () => {
      const ctx = await contextFor({ contactId: externalUserCrn })

      expect(() => ctx.assertCrnMatchesToken(Number(externalUserCrn))).not.toThrow()
    })

    test('allows the crn in the token when it was issued as a number', async () => {
      const ctx = await contextFor({ contactId: Number(externalUserCrn) })

      expect(() => ctx.assertCrnMatchesToken(externalUserCrn)).not.toThrow()
    })

    test('throws Forbidden for any other crn', async () => {
      const ctx = await contextFor({ contactId: externalUserCrn })

      expect(() => ctx.assertCrnMatchesToken(anotherUsersCrn)).toThrow(
        new Forbidden(CRN_MISMATCH_MESSAGE)
      )
    })

    test('throws BadRequest when the token does not contain crn', async () => {
      const ctx = await contextFor({})

      expect(() => ctx.assertCrnMatchesToken(externalUserCrn)).toThrow(
        new BadRequest('Defra ID token does not contain crn')
      )
    })

    test('throws BadRequest when the token contains a malformed crn', async () => {
      const ctx = await contextFor({ contactId: 'not-a-crn' })

      expect(() => ctx.assertCrnMatchesToken('not-a-crn')).toThrow(
        new BadRequest('Defra ID token does not contain crn')
      )
    })

    test('throws Forbidden when the supplied crn has an invalid type', async () => {
      const ctx = await contextFor({ contactId: externalUserCrn })

      expect(() => ctx.assertCrnMatchesToken([externalUserCrn])).toThrow(
        new Forbidden(CRN_MISMATCH_MESSAGE)
      )
    })
  })

  describe('orgId', () => {
    test('extracts orgId when a relationship matches the given SBI', async () => {
      const token = signToken({ relationships: ['orgId1:887654321', 'orgId2:823456789'] })

      const ctx = await defraIdContext(
        { externalAuthHeader: token },
        { traceId, jwksDataSource: jwksDataSource() }
      )

      expect(ctx.orgId('823456789')).toBe('orgId2')
    })

    test('throws BadRequest if no relationship matches the given SBI', async () => {
      const token = signToken({ relationships: ['orgId1:887654321', 'orgId2:823456789'] })

      const ctx = await defraIdContext(
        { externalAuthHeader: token },
        { traceId, jwksDataSource: jwksDataSource() }
      )

      expect(() => ctx.orgId('800000000')).toThrow(BadRequest)
    })

    test('throws BadRequest if relationships is missing', async () => {
      const token = signToken({})

      const ctx = await defraIdContext(
        { externalAuthHeader: token },
        { traceId, jwksDataSource: jwksDataSource() }
      )

      expect(() => ctx.orgId('823456789')).toThrow(BadRequest)
    })

    test('throws BadRequest if relationships is not an array', async () => {
      const token = signToken({ relationships: 'not-an-array' })

      const ctx = await defraIdContext(
        { externalAuthHeader: token },
        { traceId, jwksDataSource: jwksDataSource() }
      )

      expect(() => ctx.orgId('823456789')).toThrow(BadRequest)
    })

    test.each([
      [[]],
      [[null]],
      [[123]],
      [[{}]],
      [[['orgId2:823456789']]],
      [['']],
      [['orgId2']],
      [[':823456789']],
      [['orgId2:']],
      [['orgId2:82345678']],
      [['orgId2:9234567890']],
      [['orgId2:000000000']], // sfd-id-check: allow
      [['orgId2:not-an-sbi']],
      [['orgId2:823456789 ']],
      [[' orgId2:823456789']],
      [['../orgId2:823456789']],
      [['org/id:823456789']],
      [['org%2Fid:823456789']],
      [['org?id:823456789']],
      [['org#id:823456789']],
      [['orgId2:823456789', null]]
    ])('throws BadRequest when relationships are invalid: %j', async (relationships) => {
      const token = signToken({ relationships })

      const ctx = await defraIdContext(
        { externalAuthHeader: token },
        { traceId, jwksDataSource: jwksDataSource() }
      )

      expect(() => ctx.orgId('823456789')).toThrow(
        new BadRequest('Defra ID token is not valid for the provided SBI')
      )
    })

    test('extracts orgId from a relationship containing additional metadata', async () => {
      const token = signToken({
        relationships: ['5565448:823456789:company name:1:Employee:1']
      })

      const ctx = await defraIdContext(
        { externalAuthHeader: token },
        { traceId, jwksDataSource: jwksDataSource() }
      )

      expect(ctx.orgId('823456789')).toBe('5565448')
    })

    test('allows multiple relationships for the same organisation and SBI', async () => {
      const token = signToken({
        relationships: [
          'orgId2:823456789:company name:1:Employee:1',
          'orgId2:823456789:company name:2:Agent:1'
        ]
      })

      const ctx = await defraIdContext(
        { externalAuthHeader: token },
        { traceId, jwksDataSource: jwksDataSource() }
      )

      expect(ctx.orgId('823456789')).toBe('orgId2')
    })

    test('throws BadRequest when relationships associate different organisation IDs with the same SBI', async () => {
      const token = signToken({
        relationships: ['orgId1:823456789', 'orgId2:823456789']
      })

      const ctx = await defraIdContext(
        { externalAuthHeader: token },
        { traceId, jwksDataSource: jwksDataSource() }
      )

      expect(() => ctx.orgId('823456789')).toThrow(
        new BadRequest('Defra ID token is not valid for the provided SBI')
      )
    })

    test('throws an error when the token signature is invalid', async () => {
      const token = signToken({ relationships: ['orgId2:823456789'] }, wrongPrivateKey)

      await expect(
        defraIdContext({ externalAuthHeader: token }, { traceId, jwksDataSource: jwksDataSource() })
      ).rejects.toThrow(Unauthorized)
    })
  })

  test('resolves to undefined, without attempting verification, when no externalAuthHeader is supplied', async () => {
    const jwks = jwksDataSource()

    const ctx = await defraIdContext(
      { externalAuthHeader: undefined },
      { traceId, jwksDataSource: jwks }
    )

    expect(ctx).toBeUndefined()
    expect(jwks.getPublicKey).not.toHaveBeenCalled()
  })
  test.each([false, true])(
    'logs only permitted Defra ID claims when auth.disabled is %s',
    async (authDisabled) => {
      configGetSpy.mockImplementation((path) =>
        path === 'auth.disabled' ? authDisabled : originalGet(path)
      )

      const token = signToken({
        aud: audience,
        sub: 'sub',
        serviceId: 'service-id',
        correlationId: 'correlation-id',
        currentRelationshipId: '5565448',
        sessionId: 'session-id',
        email: 'pii@defra.gov.uk',
        contactId: '9234567890',
        relationships: ['5565448:823456789:company name:1:Employee:1'],
        roles: ['role-id']
      })

      await defraIdContext(
        { externalAuthHeader: token },
        { traceId, jwksDataSource: jwksDataSource() }
      )

      expect(info).toHaveBeenCalledTimes(1)

      const { iat, exp } = jwt.decode(token)
      expect(info.mock.calls[0]).toEqual([
        '#DAL Request authentication - Defra ID token decoded',
        {
          type: 'http',
          code: 'DAL_REQUEST_AUTHENTICATION_DEFRA_ID_001',
          traceId: 'trace-id',
          tenant: {
            message: JSON.stringify({
              serviceId: 'service-id',
              correlationId: 'correlation-id',
              iat,
              exp
            })
          }
        }
      ])
    }
  )

  test('verifies the token once, not on every crn()/orgId() call', async () => {
    const jwks = jwksDataSource()
    const token = signToken({ contactId: '9234567890', relationships: ['orgId2:823456789'] })

    const ctx = await defraIdContext(
      { externalAuthHeader: token },
      { traceId, jwksDataSource: jwks }
    )
    ctx.crn()
    ctx.crn()
    ctx.orgId('823456789')

    expect(jwks.getPublicKey).toHaveBeenCalledTimes(1)
  })

  describe('defra id verification disabled (when auth.disabled is true)', () => {
    beforeEach(() => {
      configGetSpy.mockImplementation((path) =>
        path === 'auth.disabled' ? true : originalGet(path)
      )
    })

    test('decodes crn/orgId from the token without verifying its signature', async () => {
      const jwks = jwksDataSource()
      // Signed with a key the configured jwksDataSource would never accept, to prove the
      // signature isn't being checked at all in this mode.
      const token = signToken(
        { contactId: '9234567890', relationships: ['orgId2:823456789'] },
        wrongPrivateKey
      )

      const ctx = await defraIdContext(
        { externalAuthHeader: token },
        { traceId, jwksDataSource: jwks }
      )

      expect(ctx.crn()).toEqual('9234567890')
      expect(ctx.orgId('823456789')).toEqual('orgId2')
      expect(jwks.getPublicKey).not.toHaveBeenCalled()
    })

    test('can be called without a jwksDataSource', async () => {
      const token = signToken({ contactId: '9234567890' })

      const ctx = await defraIdContext({ externalAuthHeader: token }, { traceId })

      expect(ctx.crn()).toEqual('9234567890')
    })

    test('throws Unauthorized if the token cannot be decoded at all', async () => {
      await expect(
        defraIdContext(
          { externalAuthHeader: 'not-a-jwt' },
          { traceId, jwksDataSource: jwksDataSource() }
        )
      ).rejects.toThrow(Unauthorized)
    })

    test('does not log malformed diagnostic claims', async () => {
      const token = jwt.sign(
        JSON.stringify({
          serviceId: { email: 'user@example.com' },
          correlationId: ['sensitive-value'],
          iat: 'sensitive-value',
          exp: 'sensitive-value'
        }),
        privateKey,
        { algorithm: 'RS256' }
      )

      await defraIdContext({ externalAuthHeader: token }, { traceId })

      expect(JSON.parse(info.mock.calls[0][1].tenant.message)).toEqual({})
    })
  })
})
