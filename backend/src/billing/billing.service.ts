import { Injectable, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import { AnalyticsService } from '../analytics/analytics.service';
import { CreditPackage } from './entities/credit-package.entity';
import { PurchaseOrder } from './entities/purchase-order.entity';
import { CreditService } from './credit.service';

@Injectable()
export class BillingService {
  constructor(
    @InjectRepository(CreditPackage)
    private readonly packageRepo: Repository<CreditPackage>,
    @InjectRepository(PurchaseOrder)
    private readonly orderRepo: Repository<PurchaseOrder>,
    private readonly configService: ConfigService,
    private readonly creditService: CreditService,
    private readonly analytics: AnalyticsService,
  ) {}

  async getPackages() {
    const packages = await this.packageRepo.find({
      where: { isActive: true },
      order: { sortOrder: 'ASC' },
    });
    // 充值页只需要这几项；价格和点数以服务端为准，客户端不再写死
    return packages.map((p) => ({ code: p.code, name: p.name, points: p.creditCount, priceCents: p.priceAndroidCents }));
  }

  // iOS Apple IAP 收据验证
  async verifyIap(userId: string, receiptData: string, productId: string) {
    const sharedSecret = this.configService.get<string>('apple_iap.shared_secret');
    const env = this.configService.get<string>('apple_iap.environment', 'sandbox');
    const verifyUrl = env === 'production'
      ? 'https://buy.itunes.apple.com/verifyReceipt'
      : 'https://sandbox.itunes.apple.com/verifyReceipt';

    const resp = await axios.post(verifyUrl, {
      'receipt-data': receiptData,
      password: sharedSecret,
    });

    if (resp.data.status !== 0) {
      throw new BadRequestException('Apple IAP 验证失败，状态码: ' + resp.data.status);
    }

    const pkg = await this.packageRepo.findOne({ where: { iosProductId: productId } });
    if (!pkg) throw new BadRequestException('未知商品');

    const idempotencyKey = `iap:${receiptData.slice(0, 32)}`;
    const existing = await this.orderRepo.findOne({ where: { idempotencyKey } });
    if (existing) return { success: true, order: existing, message: '订单已处理' };

    const now = new Date();
    const periodEnd = pkg.billingType === 2
      ? new Date(now.getTime() + (pkg.validityDays || 365) * 86400000)
      : new Date(now.getFullYear(), now.getMonth() + 1, now.getDate());

    const order = await this.orderRepo.save(
      this.orderRepo.create({
        userId,
        packageId: pkg.id,
        platform: 'ios',
        channel: 'apple_iap',
        idempotencyKey,
        status: 2,
        amountCents: pkg.priceIosCents,
        creditCount: pkg.creditCount,
        periodStart: now,
        periodEnd,
        rawReceipt: receiptData,
      }),
    );

    await this.creditService.topUp(userId, pkg.creditCount, 'purchase', order.id);
    void this.analytics.record(userId, 'order_paid', { package: pkg.code, amount_cents: order.amountCents }, 'ios');
    return { success: true, order };
  }
}
