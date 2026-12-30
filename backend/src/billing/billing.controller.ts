import { Controller, Get, Post, Body, Param, HttpCode, Res } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { Response } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { BillingService } from './billing.service';
import { CreditService } from './credit.service';
import { AlipayOrdersService } from './alipay/alipay-orders.service';
import { OrderRefundService } from './alipay/order-refund.service';
import { User } from '../users/entities/user.entity';
import { IsString, MaxLength } from 'class-validator';

class IapVerifyDto {
  @IsString() receiptData: string;
  @IsString() productId: string;
}

// 金额和点数只由服务端决定：这里只收"买哪个套餐"，其他字段（包括旧版客户端可能带的金额）会被全局校验管道丢弃
class CreateAlipayOrderDto {
  @IsString() @MaxLength(32) packageCode: string;
}

@ApiTags('计费与购买')
@Controller('billing')
export class BillingController {
  constructor(
    private readonly billingService: BillingService,
    private readonly creditService: CreditService,
    private readonly alipayOrders: AlipayOrdersService,
    private readonly orderRefunds: OrderRefundService,
  ) {}

  @Get('packages')
  @ApiOperation({ summary: '获取套餐列表（价格和点数以服务端为准）' })
  async getPackages() {
    return this.billingService.getPackages();
  }

  @Get('quota')
  @ApiBearerAuth()
  @ApiOperation({ summary: '查询点数余额' })
  async getQuota(@CurrentUser() user: User) {
    return this.creditService.getBalance(user.id);
  }

  @Post('alipay/orders')
  @ApiBearerAuth()
  @ApiOperation({ summary: '支付宝 - 按套餐创建订单（返回手机支付宝 SDK 用的 orderStr）' })
  async createAlipayOrder(@CurrentUser() user: User, @Body() dto: CreateAlipayOrderDto) {
    return this.alipayOrders.createOrder(user.id, { packageCode: dto.packageCode });
  }

  @Post('alipay/web-orders')
  @ApiBearerAuth()
  @ApiOperation({ summary: '支付宝 - 网页按套餐创建订单（返回付款地址，浏览器打开就是支付宝的付款页）' })
  async createAlipayWebOrder(@CurrentUser() user: User, @Body() dto: CreateAlipayOrderDto) {
    return this.alipayOrders.createOrder(user.id, { packageCode: dto.packageCode, platform: 'web' });
  }

  @Get('orders')
  @ApiBearerAuth()
  @ApiOperation({ summary: '最近 10 条充值记录（含已退款、退款中），每条带服务端判定的能否退款和原因' })
  async listOrders(@CurrentUser() user: User) {
    return { orders: await this.orderRefunds.listRecords(user.id) };
  }

  @Post('orders/:id/refund')
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiOperation({ summary: '申请退款：整笔一点没用、付款不超过两个月才能退，符合条件立即退回原支付宝账户' })
  async refundOrder(@CurrentUser() user: User, @Param('id') id: string) {
    return this.orderRefunds.requestRefund(user.id, id);
  }

  @Get('alipay/orders/:id')
  @ApiBearerAuth()
  @ApiOperation({ summary: '支付宝 - 按订单标识或订单号查询自己的订单状态（待支付的订单会先向支付宝确认）' })
  async getAlipayOrder(@CurrentUser() user: User, @Param('id') id: string) {
    return this.alipayOrders.getOrderStatus(user.id, id);
  }

  // 支付宝服务器回调：不需要登录，靠验签保证真实性；必须回纯文本 success / fail
  @Public()
  @Post('alipay/notify')
  @HttpCode(200)
  @ApiOperation({ summary: '支付宝异步通知（无需鉴权，表单格式）' })
  async alipayNotify(@Body() body: Record<string, string>, @Res() res: Response) {
    const result = await this.alipayOrders.handleNotify(body ?? {});
    res.type('text/plain').send(result);
  }

  @Post('iap/verify')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'iOS Apple IAP 收据验证' })
  async verifyIap(@CurrentUser() user: User, @Body() dto: IapVerifyDto) {
    return this.billingService.verifyIap(user.id, dto.receiptData, dto.productId);
  }
}
