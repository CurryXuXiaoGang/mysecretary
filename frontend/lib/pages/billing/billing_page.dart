import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../l10n/l10n_ext.dart';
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
Map<String, String> _packageLabels(BuildContext context) => {
      'standard': context.l10n.billingLabelRecommended,
      'professional': context.l10n.billingLabelBestValue,
    };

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
        _toast(context.l10n.billingAdded(added));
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
    final l = context.l10n;
    try {
      final result = await ref.read(billingApiProvider).refundOrder(record.orderId);
      _toast(result.refunded
          ? l.billingRefundDone(_yuan(result.amountCents))
          : l.billingRefundPending);
    } catch (e) {
      _toast(errorMessageOf(e, fallback: l.billingRefundFailed));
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
      _toast(context.l10n.billingNotAvailable);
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
        _toast(context.l10n.billingTopUpSuccess(result.points));
      case PaymentOutcome.cancelled:
        _toast(context.l10n.billingPaymentCancelled);
      case PaymentOutcome.failed:
        _toast(context.l10n.billingPaymentFailed);
      case PaymentOutcome.notInstalled:
        _toast(context.l10n.billingAlipayNotInstalled);
      case PaymentOutcome.stillPending:
        _toast(context.l10n.billingPaymentPending);
      case PaymentOutcome.error:
        _toast(result.message ?? context.l10n.billingTopUpFailed);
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
      appBar: AppBar(title: Text(context.l10n.billingPageTitle)),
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
                Text(context.l10n.billingSelectPackage, style: AppText.heading.copyWith(color: c.textPrimary)),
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
    final label = pkg == null
        ? context.l10n.billingPayButton
        : context.l10n.billingPayButtonWithPackage(pkg.priceYuan.toStringAsFixed(0), pkg.points);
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
              Text(context.l10n.billingConfirmingPayment, style: AppText.body.copyWith(color: c.textPrimary)),
              const SizedBox(height: 4),
              Text(context.l10n.billingConfirmingHint, style: AppText.caption.copyWith(color: c.textWeak)),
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
            child: Text(context.l10n.billingAlipayIcon, style: AppText.bodyStrong.copyWith(color: AppColors.onAlipayBlue)),
          ),
          const SizedBox(width: 10),
          Expanded(child: Text(context.l10n.billingPaymentMethod, style: AppText.body.copyWith(color: c.textPrimary))),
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
                Text(context.l10n.billingCurrentBalance, style: AppText.caption.copyWith(color: c.onInkWeak)),
                const SizedBox(height: 4),
                Text(
                  context.l10n.billingBalance(bal),
                  style: AppText.display.copyWith(color: c.onInk),
                ),
                const SizedBox(height: 4),
                Text(
                  context.l10n.billingEstimatedReplies(replies),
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
                  child: Text(context.l10n.billingPackagesFailedRetry),
                )
              : const CircularProgressIndicator(),
        ),
      );
    }
    final labels = _packageLabels(context);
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
        label: labels[packages[i].code],
        labelRecommended: context.l10n.billingLabelRecommended,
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
        child: TextButton(key: const Key('retry-records'), onPressed: _loadRecords, child: Text(context.l10n.billingRecordsFailedRetry)),
      );
    } else if (records == null) {
      body = const Padding(padding: EdgeInsets.symmetric(vertical: 16), child: Center(child: CircularProgressIndicator()));
    } else if (records.isEmpty) {
      body = Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: Text(context.l10n.billingRecordsEmpty, style: AppText.caption.copyWith(color: c.textWeak)),
      );
    } else {
      body = Column(children: records.map(_buildRecordTile).toList());
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(context.l10n.billingRecordsTitle, style: AppText.heading.copyWith(color: c.textPrimary)),
        const SizedBox(height: 2),
        Text(context.l10n.billingRecordsSubtitle, style: AppText.caption.copyWith(color: c.textWeak)),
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
                    Text(r.packageName ?? context.l10n.billingDefaultPackage, style: AppText.bodyStrong.copyWith(color: c.textPrimary)),
                    const SizedBox(height: 2),
                    Text(context.l10n.billingRecordLine(_yuan(r.amountCents), r.points), style: AppText.caption.copyWith(color: c.textPrimary)),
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
                child: Text(context.l10n.billingApplyRefund),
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
      RecordStatus.paid => (context.l10n.billingStatusPaid, c.success, c.successSoft),
      RecordStatus.refunding => (context.l10n.billingStatusRefunding, c.warning, c.warningSoft),
      RecordStatus.refunded => (context.l10n.billingStatusRefunded, c.textWeak, c.subtle),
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
        return context.l10n.billingBlockUsed;
      case RefundBlock.expired:
        return context.l10n.billingRefundExpired;
      case RefundBlock.unsupportedChannel:
        return context.l10n.billingBlockUnsupportedChannel;
      default:
        return context.l10n.billingBlockDefault;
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
          Text(context.l10n.billingExplanationTitle, style: AppText.bodyStrong.copyWith(color: c.textPrimary)),
          const SizedBox(height: 8),
          Text('• ${context.l10n.billingExplainPoint1}', style: bullet),
          Text('• ${context.l10n.billingExplainPoint2}', style: bullet),
          Text('• ${context.l10n.billingExplainPoint3}', style: bullet),
          const SizedBox(height: 12),
          Text(context.l10n.billingRefundRulesTitle, style: AppText.bodyStrong.copyWith(color: c.textPrimary)),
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
  final String labelRecommended;
  final bool selected;
  final VoidCallback? onTap;

  const _PackageCard({super.key, required this.package, this.label, required this.labelRecommended, this.selected = false, this.onTap});

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final isRecommended = label == labelRecommended;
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
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    package.name,
                    style: AppText.bodyStrong.copyWith(color: c.textPrimary),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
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
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
              ],
            ),
            const Spacer(),
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  context.l10n.billingPackagePoints(package.points),
                  style: AppText.heading.copyWith(color: isRecommended ? c.primary : c.textPrimary),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
                Text(
                  '¥${package.priceYuan.toStringAsFixed(0)}',
                  style: AppText.caption.copyWith(color: c.textWeak),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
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
        for (final rule in refundRules(context.l10n))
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
      title: Text(context.l10n.billingApplyRefund),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(context.l10n.billingRefundConfirmAmount(_yuan(record.amountCents)), style: AppText.bodyStrong),
            const SizedBox(height: 6),
            Text(context.l10n.billingRefundConfirmDeduct(record.points)),
            const SizedBox(height: 12),
            Text(context.l10n.billingRefundRulesTitle, style: AppText.captionStrong),
            const SizedBox(height: 4),
            const _RefundRules(),
          ],
        ),
      ),
      actions: [
        TextButton(key: const Key('refund-cancel'), onPressed: () => Navigator.pop(context, false), child: Text(context.l10n.commonCancel)),
        TextButton(
          key: const Key('refund-confirm'),
          onPressed: () => Navigator.pop(context, true),
          child: Text(context.l10n.billingConfirmRefund, style: TextStyle(color: context.colors.danger)),
        ),
      ],
    );
  }
}
