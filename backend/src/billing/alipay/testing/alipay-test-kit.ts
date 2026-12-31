import { createSign, generateKeyPairSync } from 'crypto';
import type { ConfigService } from '@nestjs/config';
import { ALIPAY_SANDBOX_GATEWAY } from '../alipay.service';
import { normalizeKey } from '../alipay.util';

// 测试里同时扮演"我们的应用"和"支付宝"：各生成一对 RSA 密钥，所以可以像支付宝一样给通知签名，全程不联网。
const rsa = (privateType: 'pkcs1' | 'pkcs8') =>
  generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: privateType, format: 'pem' },
  });

const appKeys = rsa('pkcs1');
const appKeysPkcs8 = rsa('pkcs8');
const alipayKeys = rsa('pkcs8');
// 网页是同一个商家的另一个应用，两把密钥都是自己的
const webKeys = rsa('pkcs8');
const webAlipayKeys = rsa('pkcs8');

export const TEST_APP_ID = '2021000000000000';
export const TEST_WEB_APP_ID = '2021000000000001';
export const TEST_SELLER_ID = '2088000000000000';
export const TEST_NOTIFY_URL = 'https://mysecretary.curryxu.com/api/billing/alipay/notify';

export const testKeys = {
  appPrivatePkcs1Pem: appKeys.privateKey,
  appPrivatePkcs1: normalizeKey(appKeys.privateKey),
  appPrivatePkcs8: normalizeKey(appKeysPkcs8.privateKey),
  appPublicPem: appKeys.publicKey,
  alipayPublic: normalizeKey(alipayKeys.publicKey),
  webPrivate: normalizeKey(webKeys.privateKey),
  webPublicPem: webKeys.publicKey,
  webAlipayPublic: normalizeKey(webAlipayKeys.publicKey),
};

export type AlipaySettings = Partial<
  Record<'app_id' | 'app_private_key' | 'alipay_public_key' | 'seller_id' | 'notify_url' | 'gateway' | 'web.app_id' | 'web.app_private_key' | 'web.alipay_public_key', string>
>;

export const validSettings = (): AlipaySettings => ({
  app_id: TEST_APP_ID,
  app_private_key: testKeys.appPrivatePkcs1,
  alipay_public_key: testKeys.alipayPublic,
  seller_id: TEST_SELLER_ID,
  notify_url: TEST_NOTIFY_URL,
  gateway: ALIPAY_SANDBOX_GATEWAY,
});

// 手机和网页两个应用都配好
export const webSettings = (): AlipaySettings => ({
  ...validSettings(),
  'web.app_id': TEST_WEB_APP_ID,
  'web.app_private_key': testKeys.webPrivate,
  'web.alipay_public_key': testKeys.webAlipayPublic,
});

// 假的 ConfigService：app.mode、app.public_url 和 alipay.* 以外的键返回默认值
export function fakeConfig(mode: string, alipay: AlipaySettings = validSettings()): ConfigService {
  return {
    get: (key: string, fallback?: unknown) => {
      if (key === 'app.mode') return mode;
      if (key === 'app.public_url') return 'https://mysecretary.curryxu.com';
      if (key.startsWith('alipay.')) return alipay[key.slice('alipay.'.length) as keyof AlipaySettings] ?? fallback;
      return fallback;
    },
  } as unknown as ConfigService;
}

// 用指定私钥给通知参数签名（签名内容不含 sign 和 sign_type），返回带 sign 的参数
export function signWithKey(params: Record<string, string>, privateKeyPem: string): Record<string, string> {
  const content = Object.keys(params)
    .filter((k) => k !== 'sign' && k !== 'sign_type')
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');
  const sign = createSign('RSA-SHA256').update(content, 'utf8').sign(privateKeyPem, 'base64');
  return { ...params, sign_type: 'RSA2', sign };
}

// 像支付宝一样签名：用"支付宝的私钥"
export const signAsAlipay = (params: Record<string, string>) => signWithKey(params, alipayKeys.privateKey);

// 一个不相干的人的私钥，用来伪造通知
export const strangerPrivateKey = rsa('pkcs8').privateKey;

// 一条"买家付款成功"的通知（已签名），overrides 里的字段在签名之前覆盖
export function successNotification(overrides: Record<string, string> = {}): Record<string, string> {
  return signAsAlipay({
    notify_id: 'notify-1',
    notify_type: 'trade_status_sync',
    app_id: TEST_APP_ID,
    seller_id: TEST_SELLER_ID,
    out_trade_no: 'ap1abc',
    trade_no: '2026120122001400001',
    trade_status: 'TRADE_SUCCESS',
    total_amount: '5.00',
    subject: '我的秘书-点数充值',
    ...overrides,
  });
}

// 网页应用那边的同一条通知：应用 ID 和签名用的钥匙都换成网页的
export function webNotification(overrides: Record<string, string> = {}): Record<string, string> {
  return signWithKey(successNotification({ app_id: TEST_WEB_APP_ID, ...overrides }), webAlipayKeys.privateKey);
}
