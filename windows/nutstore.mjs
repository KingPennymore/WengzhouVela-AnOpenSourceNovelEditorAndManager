// Windows/Electron counterpart of the Android NutstoreBridge. The WebDAV password is kept in
// Electron safeStorage (DPAPI on Windows); the renderer only receives status, HTTP status and ETag.
import {Buffer} from 'node:buffer';
import {request as httpsRequest} from 'node:https';

const ENDPOINT = 'https://dav.jianguoyun.com/dav/';
const MAX_BODY = 12 * 1024 * 1024;
const MAX_RESPONSE = 12 * 1024 * 1024;
const PROPFIND_BODY = Buffer.from(
  '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>',
  'utf8',
);
const fail = (message, code = 'E_SYNC') => Object.assign(new Error(message), {code});
const authError = () => fail('坚果云登录已失效，请重新连接。', 'E_NUTSTORE_AUTH');

function davRequest({method, path, headers = {}, body = null}) {
  return new Promise((resolve, reject) => {
    const url = new URL(ENDPOINT + path);
    const request = httpsRequest(
      url,
      {
        method,
        headers: {
          'User-Agent': 'Vela-Windows/0.9.9.9',
          Accept: 'application/xml, application/octet-stream, */*',
          ...(body?.length ? {'Content-Length': body.length} : {}),
          ...headers,
        },
        timeout: 30000,
      },
      response => {
        const chunks = [];
        let bytes = 0;
        response.on('data', chunk => {
          bytes += chunk.length;
          if (bytes > MAX_RESPONSE) {
            request.destroy(new Error('坚果云响应过大。'));
            return;
          }
          chunks.push(Buffer.from(chunk));
        });
        response.on('end', () =>
          resolve({
            status: response.statusCode || 0,
            headers: response.headers,
            body: Buffer.concat(chunks),
          }),
        );
      },
    );
    request.on('timeout', () => request.destroy(new Error('连接坚果云超时。')));
    request.on('error', reject);
    if (body?.length) request.write(body);
    request.end();
  });
}

function safePath(value, {root = false} = {}) {
  if (typeof value !== 'string' || value.length > 480) throw fail('同步路径无效。', 'E_INVALID_PATH');
  if (root && value === '') return '';
  const trailing = value.endsWith('/');
  const core = trailing ? value.slice(0, -1) : value;
  if (
    !core ||
    value.startsWith('/') ||
    value.includes('\\') ||
    /[\u0000-\u001f\u007f]/.test(value) ||
    core.split('/').some(part => !part || part === '.' || part === '..')
  ) {
    throw fail('同步路径无效。', 'E_INVALID_PATH');
  }
  return (
    core
      .split('/')
      .map(part => encodeURIComponent(part))
      .join('/') + (trailing ? '/' : '')
  );
}

function basic(email, password) {
  return `Basic ${Buffer.from(`${email}:${password}`, 'utf8').toString('base64')}`;
}

export function createNutstoreBridge({credentials, request = davRequest} = {}) {
  if (!credentials) throw new Error('缺少 Windows 凭据存储。');

  function read() {
    try {
      const raw = credentials.read('nutstore');
      if (!raw) return null;
      const value = JSON.parse(raw);
      if (typeof value?.email !== 'string' || typeof value?.password !== 'string') return null;
      return value;
    } catch {
      return null;
    }
  }

  function status() {
    const value = read();
    return {configured: !!value, email: value?.email || ''};
  }

  async function login(email, password) {
    const account = String(email || '').trim();
    const secret = String(password || '');
    if (!account || !secret || account.length > 254 || secret.length > 512) {
      throw fail('请填写坚果云邮箱和应用密码。', 'E_INVALID_CREDENTIALS');
    }
    const result = await request({
      method: 'PROPFIND',
      path: '',
      headers: {
        Authorization: basic(account, secret),
        Depth: '0',
        'Content-Type': 'application/xml; charset=utf-8',
      },
      body: PROPFIND_BODY,
    });
    if ([401, 403].includes(result.status)) throw fail('坚果云账号或应用密码不正确。', 'E_NUTSTORE_AUTH');
    if (![200, 207].includes(result.status)) throw fail(`坚果云连接失败（HTTP ${result.status}）。`);
    credentials.write(JSON.stringify({email: account, password: secret}), 'nutstore');
    return {email: account};
  }

  async function requestOperation(data = {}) {
    const method = String(data.method || '').toUpperCase();
    if (!['GET', 'PUT', 'MKCOL', 'PROPFIND'].includes(method)) throw fail('不支持的坚果云请求。');
    const value = read();
    if (!value) throw authError();
    const path = safePath(data.path, {root: method === 'PROPFIND'});
    const body = data.body ? Buffer.from(String(data.body), 'base64') : null;
    if (body && body.length > MAX_BODY) throw fail('同步文稿超过 12 MB。', 'E_LIMIT');
    const headers = {Authorization: basic(value.email, value.password)};
    if (method === 'PROPFIND') {
      headers.Depth = '0';
      headers['Content-Type'] = 'application/xml; charset=utf-8';
    } else if (method === 'PUT') {
      headers['Content-Type'] = 'application/octet-stream';
    }
    for (const [key, source] of [['If-Match', data.ifMatch], ['If-None-Match', data.ifNoneMatch]]) {
      const text = String(source || '');
      if (text && (/[\r\n]/.test(text) || text.length > 512)) throw fail('同步条件无效。', 'E_INVALID_PATH');
      if (text) headers[key] = text;
    }
    const result = await request({method, path, headers, body});
    if ([401, 403].includes(result.status)) throw authError();
    return {
      status: result.status,
      etag: String(result.headers?.etag || ''),
      body: result.body?.length ? result.body.toString('base64') : '',
    };
  }

  function logout() {
    credentials.clear('nutstore');
    return true;
  }

  return {status, login, logout, request: requestOperation};
}
