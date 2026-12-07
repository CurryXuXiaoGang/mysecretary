import { describe, it, expect, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { Logger } from '@nestjs/common';
import { MockEmailSender } from './mock-email-sender';
import { SesEmailSender } from './ses-email-sender';
import { createEmailSender } from './email-sender.factory';

const cfg = (values: Record<string, unknown>) => new ConfigService(values);

describe('MockEmailSender', () => {
  it('writes recipient and body (including the code) to the log', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    await new MockEmailSender().send({ to: 'a@example.com', subject: 's', text: '验证码 123456' });
    expect(warn).toHaveBeenCalledOnce();
    const logged = String(warn.mock.calls[0][0]);
    expect(logged).toContain('a@example.com');
    expect(logged).toContain('123456');
    warn.mockRestore();
  });
});

describe('SesEmailSender', () => {
  const config = cfg({ aws_ses: { region: 'us-east-1', from_address: 'no-reply@example.com' } });

  it('sends a SendEmailCommand with the right from / to / subject / body', async () => {
    const send = vi.fn().mockResolvedValue({});
    await new SesEmailSender(config, { send }).send({
      to: 'user@example.com',
      subject: '验证码',
      text: '123456',
      html: '<b>123456</b>',
    });

    expect(send).toHaveBeenCalledOnce();
    const input = send.mock.calls[0][0].input;
    expect(input.FromEmailAddress).toBe('no-reply@example.com');
    expect(input.Destination.ToAddresses).toEqual(['user@example.com']);
    expect(input.Content.Simple.Subject.Data).toBe('验证码');
    expect(input.Content.Simple.Body.Text.Data).toBe('123456');
    expect(input.Content.Simple.Body.Html.Data).toBe('<b>123456</b>');
  });

  it('omits the Html body when none is given', async () => {
    const send = vi.fn().mockResolvedValue({});
    await new SesEmailSender(config, { send }).send({ to: 'u@example.com', subject: 's', text: 't' });
    expect(send.mock.calls[0][0].input.Content.Simple.Body.Html).toBeUndefined();
  });

  it('propagates provider errors to the caller', async () => {
    const send = vi.fn().mockRejectedValue(new Error('MessageRejected'));
    await expect(
      new SesEmailSender(config, { send }).send({ to: 'u@example.com', subject: 's', text: 't' }),
    ).rejects.toThrow('MessageRejected');
  });

  it('fails fast when region or from_address is missing', () => {
    expect(() => new SesEmailSender(cfg({ aws_ses: { region: 'us-east-1' } }))).toThrow(/aws_ses/);
  });
});

describe('createEmailSender', () => {
  it('returns the SES sender for provider=ses', () => {
    const sender = createEmailSender(
      cfg({ email: { provider: 'ses' }, aws_ses: { region: 'us-east-1', from_address: 'a@example.com' } }),
    );
    expect(sender).toBeInstanceOf(SesEmailSender);
  });

  it('returns the mock sender for provider=mock outside production', () => {
    const sender = createEmailSender(cfg({ email: { provider: 'mock' }, app: { mode: 'dev_test' } }));
    expect(sender).toBeInstanceOf(MockEmailSender);
  });

  it('refuses to start with provider=mock in production mode', () => {
    expect(() => createEmailSender(cfg({ email: { provider: 'mock' }, app: { mode: 'production' } }))).toThrow(
      /production/,
    );
  });

  it('treats a missing app.mode as production (mock is refused)', () => {
    expect(() => createEmailSender(cfg({ email: { provider: 'mock' } }))).toThrow(/production/);
  });

  it('rejects an unknown provider', () => {
    expect(() => createEmailSender(cfg({ email: { provider: 'smtp' }, app: { mode: 'dev_test' } }))).toThrow(
      /smtp/,
    );
  });
});
