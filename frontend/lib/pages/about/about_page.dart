import 'package:flutter/material.dart';
import '../../theme/app_theme.dart';
import '../../widgets/avatar_widget.dart';

class AboutPage extends StatelessWidget {
  const AboutPage({super.key});

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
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
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    const SizedBox(height: 24),
                    const AiAvatar(size: 80, fontSize: 44),
                    const SizedBox(height: 12),
                    Text('私人秘书', style: AppText.title.copyWith(color: c.textPrimary)),
                    const SizedBox(height: 4),
                    Text('您的智能日程管理助手', style: AppText.caption.copyWith(color: c.textWeak)),
                  ],
                ),
              ),
            ),
            title: const Text('关于我们'),
          ),
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  // 版本信息
                  _InfoCard(children: [
                    _InfoRow(label: '应用版本', value: '1.0.0'),
                    _InfoRow(label: '更新日期', value: '2026年12月'),
                  ]),
                  const SizedBox(height: 16),

                  // 产品介绍
                  _SectionTitle(title: '产品介绍'),
                  const SizedBox(height: 8),
                  Card(
                    margin: EdgeInsets.zero,
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Text(
                        '私人秘书是一款以自然语言对话为核心的智能日程管理应用。您只需用日常语言告诉助手您的计划，它便会自动拆解任务、合理安排时间，并同步到您的系统日历。\n\n'
                        '无论是年度目标、项目计划还是今天的待办事项，私人秘书都能帮您从容应对。',
                        style: AppText.body.copyWith(height: 1.7, color: c.textSecondary),
                      ),
                    ),
                  ),
                  const SizedBox(height: 16),

                  // 核心功能
                  _SectionTitle(title: '核心功能'),
                  const SizedBox(height: 8),
                  _FeatureGrid(),
                  const SizedBox(height: 16),

                  // 联系我们
                  _SectionTitle(title: '联系我们'),
                  const SizedBox(height: 8),
                  _InfoCard(children: [
                    _InfoRow(label: '产品反馈', value: 'feedback@mysecretary.app'),
                    _InfoRow(label: '商务合作', value: 'business@mysecretary.app'),
                  ]),
                  const SizedBox(height: 32),

                  // 底部版权
                  Center(
                    child: Text(
                      '© 2026 我的秘书开源项目  保留所有权利',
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
  const _InfoRow({required this.label, required this.value});

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(label, style: AppText.body.copyWith(color: c.textPrimary)),
          Text(value, style: AppText.body.copyWith(color: c.textWeak)),
        ],
      ),
    );
  }
}

class _FeatureGrid extends StatelessWidget {
  final _features = const [
    _FeatureDef(Icons.chat_bubble_rounded,      '自然语言', '用日常对话管理任务'),
    _FeatureDef(Icons.auto_awesome_rounded,     'AI 拆解', '自动分解复杂目标'),
    _FeatureDef(Icons.calendar_today_rounded,   '日历同步', '任务同步系统日历'),
    _FeatureDef(Icons.record_voice_over_rounded,'语音交互', '语音输入与播报'),
  ];

  const _FeatureGrid();

  @override
  Widget build(BuildContext context) {
    return GridView.count(
      crossAxisCount: 2,
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      mainAxisSpacing: 12,
      crossAxisSpacing: 12,
      childAspectRatio: 1.4,
      children: _features.map((f) => _FeatureCard(def: f)).toList(),
    );
  }
}

class _FeatureDef {
  final IconData icon;
  final String title;
  final String subtitle;
  const _FeatureDef(this.icon, this.title, this.subtitle);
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
