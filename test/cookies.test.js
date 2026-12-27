'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { parseSetCookie, lumenSessionFromHeaders, cookieHeader } = require('../src/lib/cookies');

describe('cookies', () => {
  it('parses the production lumen_session cookie attributes', () => {
    const cookies = parseSetCookie(
      'lumen_session=tok_abc; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=1209600'
    );
    assert.equal(cookies.length, 1);
    assert.equal(cookies[0].name, 'lumen_session');
    assert.equal(cookies[0].value, 'tok_abc');
    assert.equal(cookies[0].httpOnly, true);
    assert.equal(cookies[0].secure, true);
    assert.equal(cookies[0].sameSite, 'Lax');
    assert.equal(cookies[0].maxAge, 1209600);
  });

  it('reads lumen_session from a Headers-like object', () => {
    const headers = {
      getSetCookie: () => ['other=1; Path=/', 'lumen_session=secret-token; Path=/; HttpOnly'],
    };
    assert.equal(lumenSessionFromHeaders(headers), 'secret-token');
    assert.equal(cookieHeader('secret-token'), 'lumen_session=secret-token');
  });
});
