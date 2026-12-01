import test from 'node:test';
import assert from 'node:assert/strict';
import {createNutstoreBridge} from '../windows/nutstore.mjs';

function fixture() {
  const store = new Map();
  const calls = [];
  const credentials = {
    read: provider => store.get(provider) || '',
    write: (value, provider) => store.set(provider, value),
    clear: provider => store.delete(provider),
  };
  const request = async args => {
    calls.push(args);
    if (args.path === '' && args.method === 'PROPFIND') {
      return {status: 207, headers: {etag: '"root"'}, body: Buffer.from('')};
    }
    if (args.path === 'vela-sync/manifest.json' && args.method === 'GET') {
      return {status: 200, headers: {etag: '"manifest"'}, body: Buffer.from('{"version":1}')};
    }
    if (args.path === 'vela-sync/docs/denied.json') return {status: 401, headers: {}, body: Buffer.from('')};
    return {status: 201, headers: {etag: '"new"'}, body: Buffer.from('')};
  };
  return {bridge: createNutstoreBridge({credentials, request}), store, calls};
}

test('Windows Nutstore bridge stores credentials and proxies WebDAV bodies', async () => {
  const {bridge, store, calls} = fixture();
  assert.deepEqual(bridge.status(), {configured: false, email: ''});
  assert.deepEqual(await bridge.login('writer@example.com', 'app-password'), {email: 'writer@example.com'});
  assert.deepEqual(bridge.status(), {configured: true, email: 'writer@example.com'});
  assert.match(store.get('nutstore'), /writer@example\.com/);
  assert.equal(calls[0].path, '');
  assert.match(calls[0].headers.Authorization, /^Basic /);

  const result = await bridge.request({method: 'GET', path: 'vela-sync/manifest.json'});
  assert.equal(result.status, 200);
  assert.equal(result.etag, '"manifest"');
  assert.equal(Buffer.from(result.body, 'base64').toString('utf8'), '{"version":1}');

  const put = await bridge.request({
    method: 'PUT',
    path: 'vela-sync/docs/a.json',
    body: Buffer.from('{"text":"你好"}').toString('base64'),
    ifMatch: '"old"',
  });
  assert.equal(put.status, 201);
  assert.equal(put.etag, '"new"');
  const write = calls.at(-1);
  assert.equal(write.headers['If-Match'], '"old"');
  assert.equal(write.body.toString('utf8'), '{"text":"你好"}');
  assert.match(write.path, /^vela-sync\/docs\/a\.json$/);
});

test('Windows Nutstore bridge accepts folder paths and rejects traversal', async () => {
  const {bridge, calls} = fixture();
  await bridge.login('writer@example.com', 'app-password');
  const mkcol = await bridge.request({method: 'MKCOL', path: 'vela-sync/docs/'});
  assert.equal(mkcol.status, 201);
  assert.equal(calls.at(-1).path, 'vela-sync/docs/');
  await assert.rejects(
    () => bridge.request({method: 'GET', path: '../outside.txt'}),
    error => error.code === 'E_INVALID_PATH',
  );
});

test('Windows Nutstore bridge reports expired credentials', async () => {
  const {bridge} = fixture();
  await bridge.login('writer@example.com', 'app-password');
  await assert.rejects(
    () => bridge.request({method: 'GET', path: 'vela-sync/docs/denied.json'}),
    error => error.code === 'E_NUTSTORE_AUTH',
  );
  bridge.logout();
  assert.deepEqual(bridge.status(), {configured: false, email: ''});
});
