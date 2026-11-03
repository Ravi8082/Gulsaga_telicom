// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import net from 'node:net';
import { loadConfig, type AppConfig } from '../src/config/config';
import { JsonLogger } from '../src/common/logger.service';
import { MailService } from '../src/mail/mail.service';

const secret = 'test-only-secret-not-used-outside-jest-00000000000000000000000000000';

function env(overrides: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    DATABASE_URL: 'postgres://x:y@127.0.0.1:5432/vaani_test',
    AUTH_DATABASE_URL: 'postgres://x:y@127.0.0.1:5432/vaani_test',
    JWT_SECRET: secret,
    // Required for a production boot since Phase 6D; the transport gates are checked after it.
    CREDENTIAL_ENCRYPTION_KEY: 'dmFhbmkgdGVzdCBjcmVkZW50aWFsIGtleSAwMDAwMDA=',
    ...overrides,
  } as NodeJS.ProcessEnv;
}

function smtpConfig(port: number, overrides: Record<string, string> = {}): AppConfig {
  return loadConfig(
    env({
      MAIL_TRANSPORT: 'smtp',
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: String(port),
      MAIL_FROM: 'Vaani CRM <no-reply@vaani.test>',
      ...overrides,
    }),
  );
}

interface FakeRelay {
  port: number;
  /** Raw DATA payloads the relay accepted, in order. */
  messages: string[];
  close: () => Promise<void>;
}

function decodePlain(value: string): { user: string; password: string } {
  const parts = Buffer.from(value, 'base64').toString('utf8').split('\0');
  return { user: parts[1] ?? '', password: parts[2] ?? '' };
}

/**
 * A real SMTP listener on loopback, just enough of the protocol for nodemailer:
 * greeting, EHLO with AUTH, the MAIL/RCPT/DATA dance and QUIT. The point is that the
 * service under test speaks the protocol and the relay sees the bytes it sent.
 */
function startRelay(auth?: { user: string; password: string }): Promise<FakeRelay> {
  const messages: string[] = [];
  const server = net.createServer((socket) => {
    let buffer = '';
    let inData = false;
    let data = '';
    let readingLogin: 'user' | 'password' | null = null;
    let loginUser = '';

    const acceptable = (candidate: { user: string; password: string }) =>
      !auth || (candidate.user === auth.user && candidate.password === auth.password);

    socket.write('220 vaani.test ESMTP ready\r\n');

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      for (;;) {
        if (inData) {
          const end = buffer.indexOf('\r\n.\r\n');
          if (end === -1) return;
          data += buffer.slice(0, end);
          buffer = buffer.slice(end + 5);
          messages.push(data);
          data = '';
          inData = false;
          socket.write('250 2.0.0 OK queued\r\n');
          continue;
        }

        const eol = buffer.indexOf('\r\n');
        if (eol === -1) return;
        const line = buffer.slice(0, eol);
        buffer = buffer.slice(eol + 2);

        if (readingLogin) {
          const candidate =
            readingLogin === 'user'
              ? { user: Buffer.from(line, 'base64').toString('utf8'), password: '' }
              : { user: loginUser, password: Buffer.from(line, 'base64').toString('utf8') };
          if (readingLogin === 'user') {
            loginUser = candidate.user;
            readingLogin = 'password';
            socket.write('334 UGFzc3dvcmQ6\r\n');
          } else {
            readingLogin = null;
            socket.write(
              acceptable(candidate)
                ? '235 2.7.0 Authentication successful\r\n'
                : '535 5.7.8 Authentication credentials invalid\r\n',
            );
          }
          continue;
        }

        const verb = line.slice(0, 4).toUpperCase();
        if (line.toUpperCase().startsWith('STARTTLS')) {
          // This relay has no TLS. A production client must treat that as fatal, not
          // downgrade; the startup test depends on it failing here.
          socket.write('454 4.7.0 TLS not available\r\n');
        } else if (verb === 'EHLO') {
          socket.write(
            auth
              ? '250-vaani.test\r\n250-SIZE 10485760\r\n250-8BITMIME\r\n250-AUTH PLAIN LOGIN\r\n250 HELP\r\n'
              : '250-vaani.test\r\n250-SIZE 10485760\r\n250-8BITMIME\r\n250 HELP\r\n',
          );
        } else if (verb === 'HELO') {
          socket.write('250 vaani.test\r\n');
        } else if (verb === 'AUTH') {
          const [, mechanism = '', argument = ''] = line.split(' ');
          if (mechanism.toUpperCase() === 'PLAIN' && argument.length > 0) {
            socket.write(
              acceptable(decodePlain(argument))
                ? '235 2.7.0 Authentication successful\r\n'
                : '535 5.7.8 Authentication credentials invalid\r\n',
            );
          } else if (mechanism.toUpperCase() === 'LOGIN') {
            readingLogin = 'user';
            socket.write('334 VXNlcm5hbWU6\r\n');
          } else {
            socket.write('504 5.5.4 Unrecognised authentication mechanism\r\n');
          }
        } else if (verb === 'MAIL') {
          socket.write('250 2.1.0 Sender ok\r\n');
        } else if (verb === 'RCPT') {
          socket.write('250 2.1.5 Recipient ok\r\n');
        } else if (verb === 'DATA') {
          inData = true;
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
        } else if (verb === 'QUIT') {
          socket.write('221 2.0.0 Bye\r\n');
          socket.end();
        } else {
          socket.write('250 2.0.0 OK\r\n');
        }
      }
    });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (typeof address !== 'object' || address === null) {
        reject(new Error('relay did not report a port'));
        return;
      }
      resolve({
        port: address.port,
        messages,
        close: () =>
          new Promise<void>((done) => {
            server.close(() => done());
          }),
      });
    });
  });
}

/** A port that was just bound and released, so a connection to it is refused. */
async function closedPort(): Promise<number> {
  const relay = await startRelay();
  await relay.close();
  return relay.port;
}

function captureLogger(): { logger: JsonLogger; lines: Record<string, unknown>[] } {
  const logger = new JsonLogger();
  const lines: Record<string, unknown>[] = [];
  const capture = (payload: unknown) => {
    lines.push(payload as Record<string, unknown>);
  };
  jest.spyOn(logger, 'log').mockImplementation(capture);
  jest.spyOn(logger, 'error').mockImplementation(capture);
  return { logger, lines };
}

describe('phase 4A-9: production email uses SMTP and fails closed', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('delivers invitations through a relay and authenticates with the configured credentials', async () => {
    const relay = await startRelay({ user: 'relay-user', password: 'correct-horse-battery' });
    const { logger, lines } = captureLogger();
    const service = new MailService(
      smtpConfig(relay.port, { SMTP_USER: 'relay-user', SMTP_PASSWORD: 'correct-horse-battery' }),
      logger,
    );
    try {
      await service.onModuleInit();
      await service.send({
        to: 'invitee@vaani.test',
        subject: 'Your Vaani invitation',
        text: 'Use this link to join: https://crm.vaani.test/join/abc',
        purpose: 'invitation',
      });

      expect(lines.map((line) => line.event)).toEqual(
        expect.arrayContaining(['mail.transport_ready', 'mail.sent']),
      );
      expect(relay.messages).toHaveLength(1);
      const delivered = relay.messages[0] ?? '';
      expect(delivered).toContain('From: Vaani CRM <no-reply@vaani.test>');
      expect(delivered).toContain('To: invitee@vaani.test');
      expect(delivered).toContain('Subject: Your Vaani invitation');
      expect(delivered).toContain('Use this link to join');
      expect(JSON.stringify(lines)).not.toContain('correct-horse-battery');
    } finally {
      await relay.close();
    }
  });

  it('refuses to start when the relay rejects the credentials, without logging them', async () => {
    const relay = await startRelay({ user: 'relay-user', password: 'correct-horse-battery' });
    const { logger, lines } = captureLogger();
    const service = new MailService(
      smtpConfig(relay.port, { SMTP_USER: 'relay-user', SMTP_PASSWORD: 'not-the-password' }),
      logger,
    );
    try {
      await expect(service.onModuleInit()).rejects.toThrow(/startup check/);
      const failure = lines.find((line) => line.event === 'mail.transport_failed');
      expect(failure).toBeDefined();
      expect(typeof failure?.code).toBe('string');
      expect(failure?.code).not.toBe('UNKNOWN');
      const captured = JSON.stringify(lines);
      expect(captured).not.toContain('not-the-password');
      expect(captured).not.toContain('correct-horse-battery');
    } finally {
      await relay.close();
    }
  });

  it('logs a send failure with an error code and without the recipient or password', async () => {
    const port = await closedPort();
    const { logger, lines } = captureLogger();
    const service = new MailService(
      smtpConfig(port, { SMTP_USER: 'relay-user', SMTP_PASSWORD: 'relay-secret-value' }),
      logger,
    );

    await service.send({
      to: 'private.person@example.test',
      subject: 'Reset your password',
      text: 'A reset was requested.',
      purpose: 'password_reset',
    });

    const failure = lines.find((line) => line.event === 'mail.send_failed');
    expect(failure).toBeDefined();
    expect(failure?.purpose).toBe('password_reset');
    expect(typeof failure?.code).toBe('string');
    expect(failure?.code).not.toBe('UNKNOWN');
    const captured = JSON.stringify(lines);
    expect(captured).not.toContain('relay-secret-value');
    expect(captured).not.toContain('private.person@example.test');
  }, 20_000);

  it('refuses a production relay that offers no TLS', async () => {
    const relay = await startRelay();
    const { logger } = captureLogger();
    const service = new MailService(
      smtpConfig(relay.port, {
        NODE_ENV: 'production',
        WEB_ORIGIN: 'https://crm.vaani.test',
        COOKIE_SECURE: 'true',
      }),
      logger,
    );
    try {
      await expect(service.onModuleInit()).rejects.toThrow(/startup check/);
    } finally {
      await relay.close();
    }
  });

  it('will not run production mail on the file transport', () => {
    expect(() =>
      loadConfig(
        env({
          NODE_ENV: 'production',
          WEB_ORIGIN: 'https://crm.example.com',
          COOKIE_SECURE: 'true',
        }),
      ),
    ).toThrow(/MAIL_TRANSPORT must be smtp/);
  });

  it('needs an SMTP host and a complete credential pair', () => {
    expect(() => loadConfig(env({ MAIL_TRANSPORT: 'smtp' }))).toThrow(/needs SMTP_HOST/);
    expect(() =>
      loadConfig(env({ MAIL_TRANSPORT: 'smtp', SMTP_HOST: 'smtp.example.com', SMTP_USER: 'u' })),
    ).toThrow(/SMTP_USER and SMTP_PASSWORD/);
    expect(() =>
      loadConfig(
        env({ MAIL_TRANSPORT: 'smtp', SMTP_HOST: 'smtp.example.com', SMTP_PASSWORD: 'p' }),
      ),
    ).toThrow(/SMTP_USER and SMTP_PASSWORD/);
  });

  it('keeps the development mailbox empty when mail goes over SMTP', () => {
    const { logger } = captureLogger();
    const service = new MailService(smtpConfig(2525), logger);
    expect(service.listRecent()).toEqual([]);
  });
});
