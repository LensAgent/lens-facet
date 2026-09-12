import { describe, expect, it } from 'vitest'
import { deriveServerId, tokenHeaders } from './mcp-server-form.js'

describe('deriveServerId', () => {
  it('names the service, not the protocol or the suffix', () => {
    expect(deriveServerId('https://api.githubcopilot.com/mcp/')).toBe('githubcopilot')
    expect(deriveServerId('https://mcp.example.com/mcp')).toBe('example')
    expect(deriveServerId('https://tools.internal.corp/mcp')).toBe('internal')
  })

  it('tolerates an endpoint that is not yet a valid URL', () => {
    expect(deriveServerId('api.githubcopilot.com/mcp')).toBe('githubcopilot')
    expect(deriveServerId('')).toBe('')
  })

  it('produces an id the Server will accept', () => {
    // The config key pattern is ^[a-z0-9][a-z0-9._-]{0,63}$.
    for (const endpoint of ['https://API.GitHub_Copilot.com/mcp', 'https://a--b.example.org/mcp']) {
      expect(deriveServerId(endpoint)).toMatch(/^[a-z0-9][a-z0-9._-]{0,63}$/u)
    }
  })

  it('avoids an id already in use', () => {
    expect(deriveServerId('https://mcp.example.com/mcp', ['example'])).toBe('example-2')
    expect(deriveServerId('https://mcp.example.com/mcp', ['example', 'example-2'])).toBe('example-3')
  })
})

describe('tokenHeaders', () => {
  it('sends a bare token as a Bearer credential', () => {
    expect(tokenHeaders('ghp_abc')).toEqual({ Authorization: 'Bearer ghp_abc' })
  })

  it('does not add a second scheme to a token that has one', () => {
    expect(tokenHeaders('Bearer ghp_abc')).toEqual({ Authorization: 'Bearer ghp_abc' })
    expect(tokenHeaders('token ghp_abc')).toEqual({ Authorization: 'token ghp_abc' })
  })

  it('does not prefix a token for a non-Authorization header', () => {
    // A gateway reading `x-api-key` expects the token alone; a scheme there breaks the request.
    expect(tokenHeaders('abc123', 'x-api-key')).toEqual({ 'x-api-key': 'abc123' })
    expect(tokenHeaders('abc123', 'x-portkey-api-key')).toEqual({ 'x-portkey-api-key': 'abc123' })
  })

  it('treats the header name case-insensitively for the scheme rule', () => {
    expect(tokenHeaders('abc', 'authorization')).toEqual({ authorization: 'Bearer abc' })
  })

  it('omits the header when no token is given', () => {
    expect(tokenHeaders('')).toEqual({})
    expect(tokenHeaders('   ')).toEqual({})
  })
})
