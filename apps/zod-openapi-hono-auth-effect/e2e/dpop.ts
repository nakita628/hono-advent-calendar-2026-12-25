/**
 * The DPoP side of a client (RFC 9449), written for the tests: it makes a key pair and signs
 * proofs, and lets a test bend every part of a proof to see the server refuse it.
 */
import { Buffer } from 'node:buffer'
import { createHash, randomUUID } from 'node:crypto'

export type PublicJwk = {
  readonly kty: string
  readonly crv: string
  readonly x: string
  readonly y: string
}

export type DpopKey = {
  readonly privateKey: CryptoKey
  /** The public key as it goes into the header of a proof. */
  readonly jwk: PublicJwk
  /** The private part (`d`), which a real client never sends. Only for the test that sends it. */
  readonly d: string
  /** JWK thumbprint (RFC 7638): what the server binds tokens to. */
  readonly jkt: string
}

export function encodeJson(value: unknown) {
  return Buffer.from(JSON.stringify(value)).toString('base64url')
}

export function decodeJson(value: string | undefined): unknown {
  return JSON.parse(Buffer.from(value ?? '', 'base64url').toString('utf8'))
}

/** Makes the key pair of a client (ECDSA P-256, the key of ES256). */
export async function generateDpopKey(): Promise<DpopKey> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
  ])
  const exported = await crypto.subtle.exportKey('jwk', pair.privateKey)
  const jwk = {
    kty: exported.kty ?? '',
    crv: exported.crv ?? '',
    x: exported.x ?? '',
    y: exported.y ?? '',
  }
  return {
    privateKey: pair.privateKey,
    jwk,
    d: exported.d ?? '',
    jkt: createHash('sha256')
      .update(JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y }))
      .digest('base64url'),
  }
}

/** The `ath` of a proof: base64url of the SHA-256 hash of the access token. */
export function hashAccessToken(accessToken: string) {
  return createHash('sha256').update(accessToken).digest('base64url')
}

/** Signs a JWS with ES256 (the signature is r || s, the format of JWS). */
export async function signEs256(privateKey: CryptoKey, header: unknown, payload: unknown) {
  const signingInput = `${encodeJson(header)}.${encodeJson(payload)}`
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    Buffer.from(signingInput),
  )
  return `${signingInput}.${Buffer.from(signature).toString('base64url')}`
}

export type ProofOptions = {
  readonly method: string
  /** URL of the request. The proof gets it without its query and fragment. */
  readonly url: string
  readonly nonce?: string | undefined
  /** The access token the request carries: the proof gets its hash (`ath`). */
  readonly accessToken?: string | undefined
  /** Replaces members of the header. A member set to undefined is left out. */
  readonly header?: Record<string, unknown>
  /** Replaces claims. A claim set to undefined is left out. */
  readonly claims?: Record<string, unknown>
  /** Signs with this key instead of the one whose public key is in the header. */
  readonly signWith?: CryptoKey
}

/** Signs a DPoP proof for one request. */
export function createProof(key: DpopKey, options: ProofOptions) {
  const url = new URL(options.url)
  return signEs256(
    options.signWith ?? key.privateKey,
    { typ: 'dpop+jwt', alg: 'ES256', jwk: key.jwk, ...options.header },
    {
      jti: randomUUID(),
      htm: options.method,
      htu: `${url.origin}${url.pathname}`,
      iat: Math.floor(Date.now() / 1000),
      ...(options.accessToken === undefined ? {} : { ath: hashAccessToken(options.accessToken) }),
      ...(options.nonce === undefined ? {} : { nonce: options.nonce }),
      ...options.claims,
    },
  )
}
