import * as http from 'http';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { ApiRouter, ApiContext } from './apiRouter';
import { getRuntimeRoot } from '../utils/paths';
import { LogEntry } from '../utils/logger';

const WEB_AUTH_COOKIE_NAME = 'steam_bot_session';
const WEB_AUTH_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

function isLoopbackHost(raw?: string): boolean {
  const h = String(raw || '').trim().toLowerCase();
  return !h || h === '127.0.0.1' || h === 'localhost' || h === '::1' || h === '[::1]';
}

function sha256Equal(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(String(a || ''), 'utf8').digest();
  const hb = crypto.createHash('sha256').update(String(b || ''), 'utf8').digest();
  return crypto.timingSafeEqual(ha, hb);
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

export class WebServer {
  private server: http.Server | null = null;
  private apiRouter: ApiRouter;
  private port: number = 3000;
  private host: string = '127.0.0.1';
  private staticDir: string;
  private sseClients: Set<http.ServerResponse> = new Set();
  private logUnsubscribe: (() => void) | null = null;
  private sseHeartbeatTimer: NodeJS.Timeout | null = null;
  private readonly sessionSigningKey: Buffer = crypto.randomBytes(32);
  private readonly startedAtMs: number = Date.now();
  private readonly failedLoginAttempts: Map<string, { count: number; resetAt: number }> = new Map();

  constructor(private ctx: ApiContext) {
    this.apiRouter = new ApiRouter(ctx);
    this.staticDir = this.resolveStaticDir();
    this.host = String(ctx.config?.WEB_UI_HOST || '127.0.0.1').trim() || '127.0.0.1';
  }

  private resolveStaticDir(): string {
    const root = getRuntimeRoot();
    const candidates = [
      path.resolve(root, 'dist', 'ui'),
      path.resolve(root, 'src', 'ui'),
      path.resolve(__dirname, '..', 'ui'),
      path.resolve(__dirname, 'ui')
    ];

    for (const dir of candidates) {
      if (fs.existsSync(dir) && fs.existsSync(path.join(dir, 'index.html'))) {
        return dir;
      }
    }
    return path.resolve(root, 'src', 'ui');
  }

  public getPort(): number {
    return this.port;
  }

  public getHost(): string {
    return this.host;
  }

  public getUrl(): string {
    const displayHost = this.host === '0.0.0.0' || this.host === '::' ? '127.0.0.1' : this.host;
    return `http://${displayHost}:${this.port}`;
  }

  private getConfiguredPassword(): string {
    return String(this.ctx.config?.WEB_UI_PASSWORD || '').trim();
  }

  private getAllowedHostsList(): string[] {
    return String(this.ctx.config?.WEB_UI_ALLOWED_HOSTS || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
  }

  private createSessionToken(password: string): string {
    const exp = Math.floor(Date.now() / 1000) + WEB_AUTH_TTL_SECONDS;
    const pwHashPrefix = crypto.createHash('sha256').update(password, 'utf8').digest('hex').slice(0, 16);
    const payload = `${exp}.${pwHashPrefix}`;
    const sig = crypto.createHmac('sha256', this.sessionSigningKey).update(payload).digest('hex');
    return `${payload}.${sig}`;
  }

  private verifySessionToken(token: string | undefined, password: string): boolean {
    if (!token || !password) return false;
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    const [expStr, pwPrefix, sig] = parts;
    const exp = parseInt(expStr, 10);
    if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;

    const expectedPrefix = crypto.createHash('sha256').update(password, 'utf8').digest('hex').slice(0, 16);
    if (!sha256Equal(pwPrefix, expectedPrefix)) return false;

    const payload = `${expStr}.${pwPrefix}`;
    const expectedSig = crypto.createHmac('sha256', this.sessionSigningKey).update(payload).digest('hex');
    return sha256Equal(sig, expectedSig);
  }

  private isRequestAuthenticated(req: http.IncomingMessage): boolean {
    const configuredPw = this.getConfiguredPassword();
    if (!configuredPw) return true;

    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    if (/^Bearer\s+/i.test(authHeader)) {
      const candidate = authHeader.replace(/^Bearer\s+/i, '').trim();
      if (candidate && sha256Equal(candidate, configuredPw)) {
        return true;
      }
    }

    const cookies = parseCookies(req.headers.cookie);
    return this.verifySessionToken(cookies[WEB_AUTH_COOKIE_NAME], configuredPw);
  }

  private checkAndRecordLoginAttempt(ip: string, success: boolean): { allowed: boolean; retryAfterSec?: number } {
    const now = Date.now();
    const key = ip || 'unknown';
    if (success) {
      this.failedLoginAttempts.delete(key);
      return { allowed: true };
    }
    const cur = this.failedLoginAttempts.get(key);
    if (!cur || now >= cur.resetAt) {
      this.failedLoginAttempts.set(key, { count: 1, resetAt: now + 5 * 60 * 1000 });
      return { allowed: true };
    }
    cur.count++;
    if (cur.count > 10) {
      return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((cur.resetAt - now) / 1000)) };
    }
    return { allowed: true };
  }

  public broadcastEvent(eventName: string, payload: any): void {
    if (this.sseClients.size === 0) return;
    let serialized = '';
    try {
      serialized = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    } catch {
      return;
    }
    for (const client of this.sseClients) {
      try {
        client.write(serialized);
      } catch {
        this.sseClients.delete(client);
      }
    }
  }

  public async start(preferredPort: number = 3000, overrideHost?: string): Promise<number> {
    const requestedHost = String(overrideHost ?? this.ctx.config?.WEB_UI_HOST ?? '127.0.0.1').trim() || '127.0.0.1';
    if (!isLoopbackHost(requestedHost) && !this.getConfiguredPassword()) {
      this.ctx.logger.warn('WEB_SERVER_UNPROTECTED_REMOTE_BLOCKED', {
        requestedHost,
        action: 'Fallback to 127.0.0.1 because WEB_UI_PASSWORD is empty'
      });
      this.host = '127.0.0.1';
    } else {
      this.host = requestedHost;
    }

    return new Promise<number>((resolve, reject) => {
      const maxPortAttempts = 20;

      const tryListen = (portToTry: number) => {
        const srv = http.createServer((req, res) => {
          this.handleHttpRequest(req, res).catch((err: any) => {
            try {
              if (!res.headersSent) {
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, error: 'Internal server error' }));
              } else if (!res.writableEnded) {
                res.end();
              }
            } catch {}
            this.ctx.logger.warn('WEB_SERVER_UNHANDLED_REQUEST_ERROR', {
              url: req.url,
              error: err?.message || String(err)
            });
          });
        });

        srv.once('error', (err: any) => {
          if (err.code === 'EADDRINUSE') {
            srv.close();
            if (portToTry - preferredPort < maxPortAttempts) {
              tryListen(portToTry + 1);
            } else {
              reject(new Error(`Could not find an open port between ${preferredPort} and ${portToTry}`));
            }
          } else {
            reject(err);
          }
        });

        srv.once('listening', () => {
          this.server = srv;
          const addr = srv.address();
          this.port = addr && typeof addr === 'object' ? addr.port : portToTry;

          if (typeof this.ctx.logger.subscribe === 'function') {
            this.logUnsubscribe = this.ctx.logger.subscribe((entry: LogEntry) => {
              this.broadcastEvent('log', entry);
            });
          }

          this.sseHeartbeatTimer = setInterval(() => {
            if (this.sseClients.size === 0) return;
            for (const client of this.sseClients) {
              try {
                client.write(': ping\n\n');
              } catch {
                this.sseClients.delete(client);
              }
            }
          }, 20000);
          if (typeof this.sseHeartbeatTimer.unref === 'function') {
            this.sseHeartbeatTimer.unref();
          }

          this.ctx.logger.info('WEB_SERVER_STARTED', { host: this.host, port: this.port, url: this.getUrl() });
          resolve(this.port);
        });

        srv.listen(portToTry, this.host);
      };

      tryListen(preferredPort);
    });
  }

  public async stop(): Promise<void> {
    if (this.logUnsubscribe) {
      try { this.logUnsubscribe(); } catch {}
      this.logUnsubscribe = null;
    }
    if (this.sseHeartbeatTimer) {
      clearInterval(this.sseHeartbeatTimer);
      this.sseHeartbeatTimer = null;
    }
    for (const client of this.sseClients) {
      try { client.end(); } catch {}
    }
    this.sseClients.clear();

    return new Promise<void>((resolve) => {
      if (!this.server) return resolve();
      const srv = this.server;
      this.server = null;

      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };

      const timer = setTimeout(() => {
        try {
          if (typeof (srv as any).closeAllConnections === 'function') {
            (srv as any).closeAllConnections();
          }
        } catch {}
        done();
      }, 2500);
      if (typeof timer.unref === 'function') timer.unref();

      srv.close(done);
      try {
        if (typeof (srv as any).closeIdleConnections === 'function') {
          (srv as any).closeIdleConnections();
        }
        if (typeof (srv as any).closeAllConnections === 'function') {
          (srv as any).closeAllConnections();
        }
      } catch {}
    });
  }

  private isAllowedHostHeader(rawHost: string | undefined): boolean {
    if (!rawHost) return true;
    const h = rawHost.trim().toLowerCase();
    const hostnameOnly = h.startsWith('[')
      ? h.slice(0, h.indexOf(']') + 1)
      : h.split(':')[0];

    const allowed = new Set([
      `127.0.0.1:${this.port}`,
      `localhost:${this.port}`,
      `[::1]:${this.port}`,
      '127.0.0.1',
      'localhost',
      '[::1]'
    ]);
    if (allowed.has(h)) return true;

    const allowedHosts = this.getAllowedHostsList();
    if (allowedHosts.length > 0) {
      if (allowedHosts.includes('*') && Boolean(this.getConfiguredPassword())) {
        return true;
      }
      for (const entry of allowedHosts) {
        if (entry === h || entry === hostnameOnly) {
          return true;
        }
      }
    }

    // When intentionally bound to a non-loopback host WITH password protection, allow direct IP/host access
    if (!isLoopbackHost(this.host) && Boolean(this.getConfiguredPassword())) {
      return this.host === '0.0.0.0' || this.host === '::' || hostnameOnly === this.host.toLowerCase();
    }

    return false;
  }

  private isAllowedOrigin(origin: string | undefined, reqHost?: string): boolean {
    if (!origin) return true;
    try {
      const u = new URL(origin);
      const isStrictLoopbackMode = isLoopbackHost(this.host) && this.getAllowedHostsList().length === 0;
      if (isStrictLoopbackMode) {
        const validProtocol = u.protocol === 'http:';
        const validHost = u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '::1' || u.hostname === '[::1]';
        const validPort = String(u.port || '80') === String(this.port);
        return validProtocol && validHost && validPort;
      }
      // Remote / reverse proxy mode: strict same-origin matching against validated Host header
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
      if (reqHost && u.host.toLowerCase() === reqHost.trim().toLowerCase()) {
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  private applySecurityHeaders(res: http.ServerResponse, origin?: string, reqHost?: string): void {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
    );
    // Strict same-origin CORS only (NEVER wildcard '*')
    if (origin && this.isAllowedOrigin(origin, reqHost)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    }
  }

  private async handleHttpRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    const secFetchSite = typeof req.headers['sec-fetch-site'] === 'string' ? req.headers['sec-fetch-site'].toLowerCase() : '';
    this.applySecurityHeaders(res, originHeader, req.headers.host);

    // 1. Block DNS rebinding via strict Host validation
    if (!this.isAllowedHostHeader(req.headers.host)) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: 'Forbidden host header' }));
      return;
    }

    // 2. Reject cross-origin browser requests (blocks CSRF / cross-site local API hijacking)
    if (originHeader && !this.isAllowedOrigin(originHeader, req.headers.host)) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: 'Cross-origin request rejected' }));
      return;
    }
    if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: 'Cross-site request rejected' }));
      return;
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(req.url || '/', `http://${this.host}:${this.port}`);
    } catch {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: 'Malformed request URL' }));
      return;
    }

    // 2.5 Unauthenticated Health Check (for Docker HEALTHCHECK / uptime probes)
    if (parsedUrl.pathname === '/api/health' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          success: true,
          ok: true,
          status: 'up',
          uptimeSeconds: Math.floor((Date.now() - this.startedAtMs) / 1000)
        })
      );
      return;
    }

    // 2.6 Built-in Web UI Authentication Routes
    if (parsedUrl.pathname === '/api/auth/web/status' && req.method === 'GET') {
      const authRequired = Boolean(this.getConfiguredPassword());
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          success: true,
          authRequired,
          authenticated: authRequired ? this.isRequestAuthenticated(req) : true
        })
      );
      return;
    }

    if (parsedUrl.pathname === '/api/auth/web/login' && req.method === 'POST') {
      const configuredPw = this.getConfiguredPassword();
      if (!configuredPw) {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: true, authRequired: false, authenticated: true }));
        return;
      }

      const remoteAddr = String(req.socket?.remoteAddress || 'unknown');
      const isLoopbackPeer =
        remoteAddr === '127.0.0.1' || remoteAddr === '::1' || remoteAddr === '::ffff:127.0.0.1';
      const cfIp = typeof req.headers['cf-connecting-ip'] === 'string' ? req.headers['cf-connecting-ip'].trim() : '';
      const xffRaw = typeof req.headers['x-forwarded-for'] === 'string' ? req.headers['x-forwarded-for'] : '';
      const xffFirst = xffRaw ? xffRaw.split(',')[0].trim() : '';
      const clientIp = isLoopbackPeer && (cfIp || xffFirst) ? (cfIp || xffFirst) : remoteAddr;
      const isHttpsProxy = String(req.headers['x-forwarded-proto'] || '').toLowerCase() === 'https';
      const secureFlag = isHttpsProxy ? '; Secure' : '';

      const existingRate = this.failedLoginAttempts.get(clientIp);
      if (existingRate && Date.now() < existingRate.resetAt && existingRate.count >= 10) {
        const retrySec = Math.max(1, Math.ceil((existingRate.resetAt - Date.now()) / 1000));
        res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: `登录失败次数过多，请在 ${retrySec} 秒后再试` }));
        return;
      }

      let loginBody: any = {};
      try {
        loginBody = await this.readRequestBody(req, 16 * 1024);
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: '请求格式无效' }));
        return;
      }

      const provided = typeof loginBody?.password === 'string' ? loginBody.password : '';
      if (!provided || !sha256Equal(provided, configuredPw)) {
        const rateRes = this.checkAndRecordLoginAttempt(clientIp, false);
        this.ctx.logger.warn('WEB_AUTH_LOGIN_FAILED', { ip: clientIp });
        res.writeHead(rateRes.allowed ? 401 : 429, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: rateRes.allowed ? '访问密码错误' : `登录失败次数过多，请稍后重试` }));
        return;
      }

      this.checkAndRecordLoginAttempt(clientIp, true);
      const token = this.createSessionToken(configuredPw);
      this.ctx.logger.info('WEB_AUTH_LOGIN_SUCCESS', { ip: clientIp });
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Set-Cookie': `${WEB_AUTH_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${WEB_AUTH_TTL_SECONDS}${secureFlag}`
      });
      res.end(JSON.stringify({ success: true, authenticated: true }));
      return;
    }

    if (parsedUrl.pathname === '/api/auth/web/logout' && req.method === 'POST') {
      const isHttpsProxy = String(req.headers['x-forwarded-proto'] || '').toLowerCase() === 'https';
      const secureFlag = isHttpsProxy ? '; Secure' : '';
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Set-Cookie': `${WEB_AUTH_COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secureFlag}`
      });
      res.end(JSON.stringify({ success: true, authenticated: false }));
      return;
    }

    // 2.7 Enforce Authentication on all protected /api/* routes & SSE events
    if (parsedUrl.pathname.startsWith('/api/') && !this.isRequestAuthenticated(req)) {
      res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: 'AUTH_REQUIRED', authRequired: true }));
      return;
    }

    // 3. Server-Sent Events live stream (GET /api/events)
    if (parsedUrl.pathname === '/api/events' && req.method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive'
      });
      res.write('event: connected\ndata: {"ok":true}\n\n');
      this.sseClients.add(res);
      req.on('close', () => {
        this.sseClients.delete(res);
      });
      return;
    }

    // 4. Route API requests
    if (parsedUrl.pathname.startsWith('/api/')) {
      let body: any = undefined;
      if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE') {
        try {
          const maxBytes = parsedUrl.pathname === '/api/clash/import' ? 10 * 1024 * 1024 : 2 * 1024 * 1024;
          body = await this.readRequestBody(req, maxBytes);
        } catch (err: any) {
          const status = err?.message === 'Payload too large' ? 413 : 400;
          res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ success: false, error: status === 413 ? 'Request payload too large' : 'Invalid JSON request body' }));
          return;
        }
      }

      const { status, data, headers, rawBody } = await this.apiRouter.handleRequest(parsedUrl, req.method || 'GET', body);
      if (rawBody) {
        res.writeHead(status, headers || { 'Content-Type': 'application/octet-stream' });
        res.end(rawBody);
        return;
      }
      res.writeHead(status, headers || { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data));
      return;
    }

    // 5. Route Static UI Assets
    this.serveStaticFile(parsedUrl.pathname, res);
  }

  private serveStaticFile(reqPath: string, res: http.ServerResponse): void {
    let decodedPath = reqPath;
    try {
      decodedPath = decodeURIComponent(reqPath);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }

    const relativePath = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
    const resolvedRoot = path.resolve(this.staticDir);
    let safePath = path.resolve(resolvedRoot, relativePath);
    const rel = path.relative(resolvedRoot, safePath);

    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    if (!fs.existsSync(safePath) || fs.statSync(safePath).isDirectory()) {
      safePath = path.join(resolvedRoot, 'index.html');
    }

    if (!fs.existsSync(safePath)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('UI file not found');
      return;
    }

    const ext = path.extname(safePath).toLowerCase();
    const mimeTypes: Record<string, string> = {
      '.html': 'text/html; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.svg': 'image/svg+xml',
      '.ico': 'image/x-icon'
    };

    const contentType = mimeTypes[ext] || 'application/octet-stream';
    try {
      const content = fs.readFileSync(safePath);
      res.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': 'no-store, no-cache, must-revalidate, private',
        'Pragma': 'no-cache'
      });
      res.end(content);
    } catch {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Error reading static file');
    }
  }

  private readRequestBody(req: http.IncomingMessage, maxBytes: number): Promise<any> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      let totalBytes = 0;
      let aborted = false;

      req.on('data', (chunk: Buffer | string) => {
        if (aborted) return;
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
        totalBytes += buf.length;
        if (totalBytes > maxBytes) {
          aborted = true;
          req.destroy();
          reject(new Error('Payload too large'));
          return;
        }
        chunks.push(buf);
      });

      req.on('end', () => {
        if (aborted) return;
        const text = Buffer.concat(chunks).toString('utf8');
        if (!text.trim()) return resolve({});
        try {
          resolve(JSON.parse(text));
        } catch (e) {
          reject(e);
        }
      });

      req.on('error', (err) => {
        if (!aborted) {
          aborted = true;
          reject(err);
        }
      });
    });
  }
}
