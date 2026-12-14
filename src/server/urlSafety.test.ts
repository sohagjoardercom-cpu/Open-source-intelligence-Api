import test from 'node:test';
import assert from 'node:assert/strict';
import { isPrivateOrReservedIp, validatePublicUrlSyntax } from './urlSafety';

test('isPrivateOrReservedIp blocks private, loopback, link-local, and metadata IPs', () => {
  assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('10.0.0.5'), true);
  assert.equal(isPrivateOrReservedIp('172.16.0.1'), true);
  assert.equal(isPrivateOrReservedIp('192.168.1.10'), true);
  assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
  assert.equal(isPrivateOrReservedIp('::1'), true);
  assert.equal(isPrivateOrReservedIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('fe80::1'), true);

  assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);
  assert.equal(isPrivateOrReservedIp('1.1.1.1'), false);
});

test('validatePublicUrlSyntax blocks unsafe schemes and internal hosts', () => {
  assert.throws(() => validatePublicUrlSyntax('http://127.0.0.1:3000'));
  assert.throws(() => validatePublicUrlSyntax('http://localhost/admin'));
  assert.throws(() => validatePublicUrlSyntax('http://169.254.169.254/latest/meta-data/'));
  assert.throws(() => validatePublicUrlSyntax('file:///etc/passwd'));
  assert.throws(() => validatePublicUrlSyntax('https://user:pass@pe2p.com/'));

  const valid = validatePublicUrlSyntax('https://pe2p.com/');
  assert.equal(valid.hostname, 'pe2p.com');
});
