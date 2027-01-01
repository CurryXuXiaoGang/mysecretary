import 'package:flutter/material.dart';

/// 很长的说明先收成两行，点一下展开，再点收起
class ClampText extends StatefulWidget {
  const ClampText(this.text, {super.key, this.style});

  final String text;
  final TextStyle? style;

  @override
  State<ClampText> createState() => _ClampTextState();
}

class _ClampTextState extends State<ClampText> {
  bool _open = false;

  @override
  Widget build(BuildContext context) => GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: () => setState(() => _open = !_open),
        // 收起时空行不占那两行
        child: Text(
          _open ? widget.text : widget.text.replaceAll(RegExp(r'\s*\n\s*'), ' '),
          style: widget.style,
          maxLines: _open ? null : 2,
          overflow: _open ? null : TextOverflow.ellipsis,
        ),
      );
}
