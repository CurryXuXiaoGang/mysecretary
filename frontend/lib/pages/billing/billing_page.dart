import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../models/credit_balance.dart';
import 'package:intl/intl.dart';
import '../../models/credit_package.dart';
import '../../models/order_record.dart';
import '../../services/api_error.dart';
import '../../providers/billing_provider.dart';
import '../../services/alipay_payment.dart';
import '../../theme/app_theme.dart';
import 'refund_rules.dart';

// 角标是展示用的，和价格、点数无关；套餐本身全部来自服务端
const _packageLabels = {'standard': '推荐', 'professional': '最划算'};

class BillingPage extends ConsumerStatefulWidget {
  const BillingPage({super.key});

  @override
  ConsumerState<BillingPage> createState() => _BillingPageState();
}

class _BillingPageState extends ConsumerState<BillingPage> with WidgetsBindingObserver {
  // 付款后如果还没确认到，页面在前台期间继续刷新余额：支付宝的通知晚到几分钟时，点数一到账用户就能看到
  static const _creditWatchInterval = Duration(seconds: 10);
  static const _creditWatchTicks = 60; // 10 秒 × 60 = 10 分钟

  Timer? _creditWatch;
  CreditBalance? _balance;
  List<CreditPackage>? _packages;
  bool _packagesFailed = false;
  bool _loading = true;
  bool _purchasing = false;
  bool _confirming = false;
  List<OrderRecord>? _records;
  bool _recordsFailed = false;
  // 正在处理退款的订单号；处理期间其他退款按钮暂时点不了，避免重复提交
  String? _refundingId;

  String? _selectedCode;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _loadBalance();
    _loadPackages();
    _loadRecords();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _creditWatch?.cancel();
    super.dispose();
  }

  // 从支付宝或后台回来时刷新一次余额
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _refreshBalanceEverywhere();
  }

  Future<void> _refreshBalanceEverywhere() async {
    await _loadBalance();
    if (mounted) await ref.read(billingProvider.notifier).refresh();
    if (mounted) await _loadRecords();
  }

  void _watchForCredit() {
    _creditWatch?.cancel();
    final startBalance = _balance?.balance ?? 0;
    var ticks = 0;
    _creditWatch = Timer.periodic(_creditWatchInterval, (timer) async {
      ticks++;
      await _loadBalance();
      if (!mounted) {
        timer.cancel();
        return;
      }
      final added = (_balance?.balance ?? startBalance) - startBalance;
      if (added > 0) {
        timer.cancel();
        _toast('点数已到账，已获得 $added 点');
        await ref.read(billingProvider.notifier).refresh();
      } else if (ticks >= _creditWatchTicks) {
        timer.cancel();
      }
    });
  }

  CreditPackage? get _selectedPackage {
    final code = _selectedCode;
    if (code == null) return null;
    for (final pkg in _packages ?? const <CreditPackage>[]) {
      if (pkg.code == code) return pkg;
    }
    return null;
  }

  // 默认选中"标准包"；重新加载套餐时保留已有的选择
  String? _defaultSelection(List<CreditPackage> list) {
    if (list.isEmpty) return null;
    if (_selectedCode != null && list.any((p) => p.code == _selectedCode)) return _selectedCode;
    return list.any((p) => p.code == 'standard') ? 'standard' : list.first.code;
  }

  Future<void> _loadBalance() async {
    try {
      final bal = await ref.read(billingApiProvider).getBalance();
      if (mounted) setState(() { _balance = bal; _loading = false; });
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _loadRecords() async {
    try {
      final list = await ref.read(billingApiProvider).getOrders();
      if (mounted) setState(() { _records = list; _recordsFailed = false; });
    } catch (_) {
      if (mounted) setState(() { _records = null; _recordsFailed = true; });
    }
  }

  Future<void> _startRefund(OrderRecord record) async {
    if (_refundingId != null) return;
    final confirmed = await showDialog<bool>(context: context, builder: (_) => _RefundDialog(record: record));
    if (confirmed != true || !mounted) return;

    setState(() => _refundingId = record.orderId);
    try {
      final result = await ref.read(billingApiProvider).refundOrder(record.orderId);
      _toast(result.refunded
          ? '退款成功：¥${_yuan(result.amountCents)} 将退回你的支付宝账户'
          : '退款正在处理，到账后会更新记录');
    } catch (e) {
      _toast(errorMessageOf(e, fallback: '退款失败，请稍后重试'));
    }
    if (!mounted) return;
    setState(() => _refundingId = null);
    // 不管成不成功都刷新：失败可能是因为这笔订单的状态已经变了（比如点数刚被用掉）
    await _refreshBalanceEverywhere();
  }

  Future<void> _loadPackages() async {
    try {
      final list = await ref.read(billingApiProvider).getPackages();
      if (mounted) setState(() { _packages = list; _packagesFailed = false; _selectedCode = _defaultSelection(list); });
    } catch (_) {
      if (mounted) setState(() { _packages = null; _packagesFailed = true; });
    }
  }

  void _toast(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(message)));
  }

  Future<void> _startPayment(CreditPackage pkg) async {
    if (_purchasing) return;
    if (!ref.read(paymentSupportedProvider)) {
      _toast('暂未开放');
      return;
    }
    _creditWatch?.cancel();
    setState(() => _purchasing = true);
    final result = await ref.read(alipayPaymentFlowProvider).pay(
          packageCode: pkg.code,
          onConfirming: () {
            if (mounted) setState(() => _confirming = true);
          },
        );
    if (!mounted) return;
    setState(() { _purchasing = false; _confirming = false; });

    switch (result.outcome) {
      case PaymentOutcome.paid:
        _toast('充值成功，已获得 ${result.points} 点');
      case PaymentOutcome.cancelled:
        _toast('已取消支付');
      case PaymentOutcome.failed:
        _toast('支付没有成功，请重试');
      case PaymentOutcome.notInstalled:
        _toast('没有检测到支付宝，请先安装支付宝后再充值');
      case PaymentOutcome.stillPending:
        _toast('支付结果还在确认中。如果你已经付款，点数会在确认后自动到账');
      case PaymentOutcome.error:
        _toast(result.message ?? '充值失败，请稍后重试');
    }
    if (result.outcome == PaymentOutcome.paid || result.outcome == PaymentOutcome.stillPending) {
      await _refreshBalanceEverywhere();
    }
    if (mounted && result.outcome == PaymentOutcome.stillPending) _watchForCredit();
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Scaffold(
      appBar: AppBar(title: const Text('充值')),
      body: Stack(
        children: [
          if (_loading)
            const Center(child: CircularProgressIndicator())
          else
            ListView(
              padding: const EdgeInsets.all(16),
              children: [
                _buildBalanceCard(),
                const SizedBox(height: 12),
                _buildPaymentMethod(),
                const SizedBox(height: 20),
                Text('选择套餐', style: AppText.heading.copyWith(color: c.textPrimary)),
                const SizedBox(height: 8),
                _buildPackageGrid(),
                const SizedBox(height: 20),
                _buildRecordsSection(),
                const SizedBox(height: 16),
                _buildExplanation(),
              ],
            ),
          if (_confirming) _buildConfirmingOverlay(),
        ],
      ),
      bottomNavigationBar: _loading ? null : _buildPayBar(),
    );
  }

  Widget _buildPayBar() {
    final pkg = _selectedPackage;
    final label = pkg == null ? '支付宝支付' : '支付宝支付  ¥${pkg.priceYuan.toStringAsFixed(0)}（${pkg.points} 点）';
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
        child: SizedBox(
          width: double.infinity,
          height: 48,
          child: ElevatedButton(
            key: const Key('pay-button'),
            onPressed: (pkg == null || _purchasing) ? null : () => _startPayment(pkg),
            style: ElevatedButton.styleFrom(
              backgroundColor: AppColors.alipayBlue,
              foregroundColor: AppColors.onAlipayBlue,
            ),
            child: _purchasing
                ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: AppColors.onAlipayBlue))
                : Text(label),
          ),
        ),
      ),
    );
  }

  // 拉起过支付宝之后，向服务端确认结果期间挡住页面，避免重复下单
  Widget _buildConfirmingOverlay() {
    final c = context.colors;
    return Positioned.fill(
      child: Container(
        color: Colors.black38,
        alignment: Alignment.center,
        child: Container(
          key: const Key('payment-confirming'),
          padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 24),
          decoration: BoxDecoration(color: c.card, borderRadius: AppRadius.md),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const CircularProgressIndicator(),
              const SizedBox(height: 16),
              Text('正在确认支付结果…', style: AppText.body.copyWith(color: c.textPrimary)),
              const SizedBox(height: 4),
              Text('最长约 1 分钟，请不要退出', style: AppText.caption.copyWith(color: c.textWeak)),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildPaymentMethod() {
    final c = context.colors;
    return Container(
      key: const Key('payment-method'),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(
        color: c.card,
        border: Border.all(color: c.border),
        borderRadius: AppRadius.md,
      ),
      child: Row(
        children: [
          Container(
            width: 28,
            height: 28,
            alignment: Alignment.center,
            decoration: const BoxDecoration(color: AppColors.alipayBlue, borderRadius: AppRadius.sm),
            child: Text('支', style: AppText.bodyStrong.copyWith(color: AppColors.onAlipayBlue)),
          ),
          const SizedBox(width: 10),
          Expanded(child: Text('支付方式：支付宝', style: AppText.body.copyWith(color: c.textPrimary))),
          const Icon(Icons.check_circle, color: AppColors.alipayBlue, size: 20),
        ],
      ),
    );
  }

  Widget _buildBalanceCard() {
    final c = context.colors;
    final bal = _balance?.balance ?? 0;
    final replies = _balance?.estimatedReplies ?? 0;
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: c.ink,
        borderRadius: AppRadius.md,
      ),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('当前余额', style: AppText.caption.copyWith(color: c.onInkWeak)),
                const SizedBox(height: 4),
                Text(
                  '$bal 点',
                  style: AppText.display.copyWith(color: c.onInk),
                ),
                const SizedBox(height: 4),
                Text(
                  '≈ $replies 条 AI 回复',
                  style: AppText.caption.copyWith(color: c.onInkWeak),
                ),
              ],
            ),
          ),
          Icon(Icons.account_balance_wallet_outlined, color: c.onInk.withValues(alpha: 0.4), size: 48),
        ],
      ),
    );
  }

  Widget _buildPackageGrid() {
    final packages = _packages;
    if (packages == null) {
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 24),
        child: Center(
          child: _packagesFailed
              ? TextButton(
                  key: const Key('retry-packages'),
                  onPressed: _loadPackages,
                  child: const Text('套餐加载失败，点击重试'),
                )
              : const CircularProgressIndicator(),
        ),
      );
    }
    return GridView.builder(
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
        crossAxisCount: 2,
        crossAxisSpacing: 10,
        mainAxisSpacing: 10,
        childAspectRatio: 1.4,
      ),
      itemCount: packages.length,
      itemBuilder: (context, i) => _PackageCard(
        key: Key('package-${packages[i].code}'),
        package: packages[i],
        label: _packageLabels[packages[i].code],
        selected: packages[i].code == _selectedCode,
        onTap: _purchasing ? null : () => setState(() => _selectedCode = packages[i].code),
      ),
    );
  }

  Widget _buildRecordsSection() {
    final c = context.colors;
    final records = _records;
    final Widget body;
    if (_recordsFailed) {
      body = Center(
        child: TextButton(key: const Key('retry-records'), onPressed: _loadRecords, child: const Text('充值记录加载失败，点击重试')),
      );
    } else if (records == null) {
      body = const Padding(padding: EdgeInsets.symmetric(vertical: 16), child: Center(child: CircularProgressIndicator()));
    } else if (records.isEmpty) {
      body = Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: Text('还没有充值记录', style: AppText.caption.copyWith(color: c.textWeak)),
      );
    } else {
      body = Column(children: records.map(_buildRecordTile).toList());
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text('充值记录', style: AppText.heading.copyWith(color: c.textPrimary)),
        const SizedBox(height: 2),
        Text('最近 10 条', style: AppText.caption.copyWith(color: c.textWeak)),
        const SizedBox(height: 8),
        body,
      ],
    );
  }

  Widget _buildRecordTile(OrderRecord r) {
    final c = context.colors;
    final paid = r.status == RecordStatus.paid;
    return Container(
      key: Key('record-${r.orderId}'),
      width: double.infinity,
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: c.card,
        borderRadius: AppRadius.md,
        border: Border.all(color: c.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(r.packageName, style: AppText.bodyStrong.copyWith(color: c.textPrimary)),
                    const SizedBox(height: 2),
                    Text('¥${_yuan(r.amountCents)} · ${r.points} 点', style: AppText.caption.copyWith(color: c.textPrimary)),
                  ],
                ),
              ),
              _statusChip(r.status),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            r.paidAt == null ? '' : DateFormat('MM-dd HH:mm').format(r.paidAt!.toLocal()),
            style: AppText.caption.copyWith(color: c.textWeak),
          ),
          if (paid && r.refundable)
            Align(
              alignment: Alignment.centerRight,
              child: TextButton(
                key: Key('refund-${r.orderId}'),
                onPressed: _refundingId != null ? null : () => _startRefund(r),
                child: const Text('申请退款'),
              ),
            ),
          if (paid && !r.refundable)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(_blockText(r.reason), style: AppText.caption.copyWith(color: c.textWeak)),
            ),
        ],
      ),
    );
  }

  Widget _statusChip(RecordStatus status) {
    final c = context.colors;
    final (label, color, background) = switch (status) {
      RecordStatus.paid => ('已付款', c.success, c.successSoft),
      RecordStatus.refunding => ('退款中', c.warning, c.warningSoft),
      RecordStatus.refunded => ('已退款', c.textWeak, c.subtle),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(color: background, borderRadius: AppRadius.sm),
      child: Text(label, style: AppText.captionStrong.copyWith(color: color)),
    );
  }

  String _blockText(RefundBlock? reason) {
    switch (reason) {
      case RefundBlock.used:
        return '点数已被使用，不能退款';
      case RefundBlock.expired:
        return '已超过两个月，不能退款';
      case RefundBlock.unsupportedChannel:
        return '这笔订单暂不支持退款';
      default:
        return '暂时不能退款';
    }
  }

  Widget _buildExplanation() {
    final c = context.colors;
    final bullet = AppText.caption.copyWith(color: c.textSecondary);
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: c.subtle,
        borderRadius: AppRadius.md,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('计费说明', style: AppText.bodyStrong.copyWith(color: c.textPrimary)),
          const SizedBox(height: 8),
          Text('• 每次 AI 回复按实际内容自动扣点', style: bullet),
          Text('• 点数永久有效，不会过期', style: bullet),
          Text('• 新用户注册即赠 50 点', style: bullet),
          const SizedBox(height: 12),
          Text('退款规则', style: AppText.bodyStrong.copyWith(color: c.textPrimary)),
          const SizedBox(height: 6),
          const _RefundRules(),
        ],
      ),
    );
  }
}

class _PackageCard extends StatelessWidget {
  final CreditPackage package;
  final String? label;
  final bool selected;
  final VoidCallback? onTap;

  const _PackageCard({super.key, required this.package, this.label, this.selected = false, this.onTap});

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final isRecommended = label == '推荐';
    return GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: selected ? c.primarySoft : c.card,
          borderRadius: AppRadius.md,
          border: Border.all(
            color: selected ? c.primary : c.border,
            width: selected ? 2 : 1,
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    package.name,
                    style: AppText.bodyStrong.copyWith(color: c.textPrimary),
                  ),
                ),
                if (label != null)
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                    decoration: BoxDecoration(
                      color: isRecommended ? c.primary : c.warning,
                      borderRadius: AppRadius.sm,
                    ),
                    child: Text(
                      label!,
                      style: AppText.micro.copyWith(color: c.onPrimary, fontWeight: FontWeight.w600),
                    ),
                  ),
              ],
            ),
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '${package.points} 点',
                  style: AppText.heading.copyWith(color: isRecommended ? c.primary : c.textPrimary),
                ),
                Text(
                  '¥${package.priceYuan.toStringAsFixed(0)}',
                  style: AppText.caption.copyWith(color: c.textWeak),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

String _yuan(int cents) => (cents / 100).toStringAsFixed(2);

// 公示的退款规则，计费说明和退款确认框共用
class _RefundRules extends StatelessWidget {
  const _RefundRules();

  @override
  Widget build(BuildContext context) {
    final style = AppText.caption.copyWith(color: context.colors.textSecondary);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        for (final rule in refundRules)
          Padding(
            padding: const EdgeInsets.only(bottom: 4),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('• ', style: style),
                Expanded(child: Text(rule, style: style)),
              ],
            ),
          ),
      ],
    );
  }
}

class _RefundDialog extends StatelessWidget {
  final OrderRecord record;
  const _RefundDialog({required this.record});

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      key: const Key('refund-dialog'),
      title: const Text('申请退款'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('退款 ¥${_yuan(record.amountCents)}，款项退回你的原支付宝账户。', style: AppText.bodyStrong),
            const SizedBox(height: 6),
            Text('将扣回这笔订单的 ${record.points} 点，退款后不能恢复。'),
            const SizedBox(height: 12),
            const Text('退款规则', style: AppText.captionStrong),
            const SizedBox(height: 4),
            const _RefundRules(),
          ],
        ),
      ),
      actions: [
        TextButton(key: const Key('refund-cancel'), onPressed: () => Navigator.pop(context, false), child: const Text('取消')),
        TextButton(
          key: const Key('refund-confirm'),
          onPressed: () => Navigator.pop(context, true),
          child: Text('确认退款', style: TextStyle(color: context.colors.danger)),
        ),
      ],
    );
  }
}
