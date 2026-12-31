import 'package:flutter/material.dart';
import '../../l10n/l10n_ext.dart';
import '../../theme/app_theme.dart';
import '../../widgets/avatar_widget.dart';
import '../../widgets/copy_actions.dart';

class AboutPage extends StatelessWidget {
  const AboutPage({super.key});

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    return Scaffold(
      body: CustomScrollView(
        slivers: [
          SliverAppBar(
            expandedHeight: 200,
            pinned: true,
            leading: IconButton(
              icon: const Icon(Icons.arrow_back_ios_new_rounded),
              onPressed: () => Navigator.pop(context),
            ),
            flexibleSpace: FlexibleSpaceBar(
              background: SafeArea(
                // 大字号、窄屏放不下时整块缩小。宽度按安全区里面的算，不然横屏带刘海会无故缩小
                child: LayoutBuilder(
                  builder: (context, constraints) => FittedBox(
                    fit: BoxFit.scaleDown,
                    child: SizedBox(
                      width: constraints.maxWidth,
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const SizedBox(height: 24),
                          const AiAvatar(size: 80),
                          const SizedBox(height: 12),
                          Text(l.aboutProductName, style: AppText.title.copyWith(color: c.textPrimary)),
                          const SizedBox(height: 4),
                          Text(l.aboutTagline,
                              textAlign: TextAlign.center, style: AppText.caption.copyWith(color: c.textWeak)),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
            title: Text(l.settingsAboutUs),
          ),
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  // 版本信息
                  _InfoCard(children: [
                    _InfoRow(label: l.aboutVersion, value: '1.0.0'),
                    _InfoRow(label: l.aboutUpdated, value: l.aboutUpdatedValue),
                  ]),
                  const SizedBox(height: 16),

                  // 产品介绍
                  _SectionTitle(title: l.aboutSectionProduct),
                  const SizedBox(height: 8),
                  Card(
                    margin: EdgeInsets.zero,
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Text(
                        l.aboutProductBody,
                        style: AppText.body.copyWith(height: 1.7, color: c.textSecondary),
                      ),
                    ),
                  ),
                  const SizedBox(height: 16),

                  // 核心功能
                  _SectionTitle(title: l.aboutSectionFeatures),
                  const SizedBox(height: 8),
                  const _FeatureGrid(),
                  const SizedBox(height: 16),

                  // 联系我们
                  _SectionTitle(title: l.aboutSectionContact),
                  const SizedBox(height: 8),
                  _InfoCard(children: [
                    _InfoRow(label: l.aboutContactEmail, value: 'support@curryxu.com', copyable: true),
                  ]),
                  const SizedBox(height: 32),

                  // 底部版权
                  Center(
                    child: Text(
                      l.aboutCopyright,
                      style: AppText.micro.copyWith(color: c.textWeak),
                    ),
                  ),
                  const SizedBox(height: 24),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _SectionTitle extends StatelessWidget {
  final String title;
  const _SectionTitle({required this.title});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(left: 4),
      child: Text(title, style: AppText.captionStrong.copyWith(color: context.colors.textWeak)),
    );
  }
}

class _InfoCard extends StatelessWidget {
  final List<Widget> children;
  const _InfoCard({required this.children});

  @override
  Widget build(BuildContext context) {
    return Card(
      margin: EdgeInsets.zero,
      clipBehavior: Clip.antiAlias,
      child: Column(
        children: children.asMap().entries.map((e) {
          final isLast = e.key == children.length - 1;
          return Column(children: [
            e.value,
            if (!isLast) const Divider(height: 1, indent: 16, endIndent: 16),
          ]);
        }).toList(),
      ),
    );
  }
}

class _InfoRow extends StatelessWidget {
  final String label;
  final String value;
  // 为真时整行可点，点一下复制 value，右边带一个复制图标（不打开邮件应用）
  final bool copyable;
  const _InfoRow({required this.label, required this.value, this.copyable = false});

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final row = Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
      child: Row(
        children: [
          ConstrainedBox(
            constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * 0.4),
            child: Text(label, style: AppText.body.copyWith(color: c.textPrimary)),
          ),
          const SizedBox(width: 12),
          // 窄屏或大字号时，值放不下就在自己这一格里换行，不把复制图标挤出屏幕
          Expanded(
            child: Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: [
                Flexible(child: Text(value, textAlign: TextAlign.end, style: AppText.body.copyWith(color: c.textWeak))),
                if (copyable) ...[
                  const SizedBox(width: 8),
                  Tooltip(
                    message: context.l10n.commonCopy,
                    child: Icon(Icons.content_copy_outlined, size: 18, color: c.textSecondary),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
    if (!copyable) return row;
    return InkWell(onTap: () => copyTextWithToast(context, value, what: 'email'), child: row);
  }
}

class _FeatureGrid extends StatelessWidget {
  const _FeatureGrid();

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final features = [
      _FeatureDef(Icons.chat_bubble_rounded,      l.aboutFeatureNatural,   l.aboutFeatureNaturalHint),
      _FeatureDef(Icons.auto_awesome_rounded,     l.aboutFeatureBreakdown, l.aboutFeatureBreakdownHint),
      _FeatureDef(Icons.calendar_today_rounded,   l.aboutFeatureCalendar,  l.aboutFeatureCalendarHint),
      _FeatureDef(Icons.record_voice_over_rounded,l.aboutFeatureVoice,     l.aboutFeatureVoiceSwipeHint),
    ];
    // 两列，平时是原来的 1.4 宽高比；大字号、窄屏放不下时整行一起长高
    return LayoutBuilder(builder: (context, constraints) {
      final minHeight = (constraints.maxWidth - 12) / 2 / 1.4;
      return Column(
        children: [
          for (var i = 0; i < features.length; i += 2)
            Padding(
              padding: EdgeInsets.only(top: i == 0 ? 0 : 12),
              child: ConstrainedBox(
                constraints: BoxConstraints(minHeight: minHeight),
                child: IntrinsicHeight(
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Expanded(child: _FeatureCard(def: features[i])),
                      const SizedBox(width: 12),
                      Expanded(child: _FeatureCard(def: features[i + 1])),
                    ],
                  ),
                ),
              ),
            ),
        ],
      );
    });
  }
}

class _FeatureDef {
  final IconData icon;
  final String title;
  final String subtitle;
  _FeatureDef(this.icon, this.title, this.subtitle);
}

class _FeatureCard extends StatelessWidget {
  final _FeatureDef def;
  const _FeatureCard({required this.def});

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Card(
      margin: EdgeInsets.zero,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Container(
              width: 36,
              height: 36,
              decoration: BoxDecoration(
                color: c.subtle,
                borderRadius: AppRadius.sm,
              ),
              child: Icon(def.icon, size: 20, color: c.primary),
            ),
            const SizedBox(height: 8),
            Text(def.title, style: AppText.bodyStrong.copyWith(color: c.textPrimary)),
            const SizedBox(height: 2),
            Text(def.subtitle, style: AppText.micro.copyWith(color: c.textWeak, fontWeight: FontWeight.w400)),
          ],
        ),
      ),
    );
  }
}
