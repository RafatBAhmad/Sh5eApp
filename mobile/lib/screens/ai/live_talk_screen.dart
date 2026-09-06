import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../providers/ai_provider.dart';
import '../../services/live_session.dart';
import '../../utils/theme.dart';

/// محادثةٌ صوتية مع «شيخي AI».
///
/// وأهمُّ ما فيها **المقاطعة**: من تكلّم والمساعدُ يتكلّم سكت المساعد،
/// كما يفعل معلّمٌ حقيقيّ. ولذلك يبقى الميكروفون مفتوحاً في أثناء كلامه
/// ولا يُكتَم — والواجهةُ الحيّة هي التي تُنبّه إلى المقاطعة، فنُفرّغ
/// عندها ما لم يُسمَع بعدُ من صوته.
class LiveTalkScreen extends StatefulWidget {
  const LiveTalkScreen({super.key});

  @override
  State<LiveTalkScreen> createState() => _LiveTalkScreenState();
}

class _LiveTalkScreenState extends State<LiveTalkScreen> {
  late final LiveSession _session = LiveSession(mode: LiveMode.talk);

  @override
  void initState() {
    super.initState();
    _session.addListener(_onSession);
    WidgetsBinding.instance.addPostFrameCallback((_) => _session.start());
  }

  bool _refreshed = false;

  void _onSession() {
    // انتهت الجلسة: يُعاد قراءةُ الرصيد ليرى صاحبُه ما بقي — والخصمُ
    // وقع في الخادم عند إغلاق القناة لا هنا
    if (_session.phase == LivePhase.ended && !_refreshed && mounted) {
      _refreshed = true;
      context.read<AiProvider>().fetchStatus();
    }
  }

  @override
  void dispose() {
    _session.removeListener(_onSession);
    _session.dispose();
    super.dispose();
  }

  String _clock(Duration d) {
    final m = d.inMinutes.toString().padLeft(2, '0');
    final s = (d.inSeconds % 60).toString().padLeft(2, '0');
    return '$m:$s';
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('محادثة مع شيخي')),
      body: AnimatedBuilder(
        animation: _session,
        builder: (context, _) {
          final phase = _session.phase;
          return Padding(
            padding: const EdgeInsets.fromLTRB(20, 16, 20, 28),
            child: Column(
              children: [
                _PhaseBanner(session: _session),
                const Spacer(),
                _Waveform(
                  levels: _session.levels,
                  active: _session.isLive,
                  speaking: phase == LivePhase.speaking,
                ),
                const SizedBox(height: 22),
                SizedBox(
                  height: 96,
                  child: SingleChildScrollView(
                    reverse: true,
                    child: Text(
                      _session.said.isEmpty
                          ? (phase == LivePhase.listening
                              ? 'تكلّمْ — أنا أسمعك'
                              : '')
                          : _session.said,
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        fontSize: 16,
                        height: 1.8,
                        color: _session.said.isEmpty
                            ? Colors.grey[600]
                            : Theme.of(context).textTheme.bodyLarge?.color,
                      ),
                    ),
                  ),
                ),
                const Spacer(),
                if (_session.isLive)
                  Text(
                    _clock(_session.elapsed),
                    style: TextStyle(fontSize: 15, color: Colors.grey[600]),
                  ),
                const SizedBox(height: 16),
                _EndButton(session: _session),
                const SizedBox(height: 10),
                Text(
                  'يُخصَم الرصيد بمدّة الجلسة كما يقيسها الخادم — بالثانية.',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 11, color: Colors.grey[600]),
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}

/// حالُ الجلسة بكلمةٍ واحدة — وأخطاؤها تُقال كما هي لا «حدث خطأ».
class _PhaseBanner extends StatelessWidget {
  final LiveSession session;
  const _PhaseBanner({required this.session});

  @override
  Widget build(BuildContext context) {
    final error = session.error;
    if (error != null) {
      return Container(
        width: double.infinity,
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: AppTheme.errorColor.withValues(alpha: 0.10),
          borderRadius: BorderRadius.circular(12),
        ),
        child: Text(
          error,
          textAlign: TextAlign.center,
          style: TextStyle(color: AppTheme.errorColor, height: 1.6),
        ),
      );
    }

    final (text, color) = switch (session.phase) {
      LivePhase.connecting => ('يُفتح الاتصال…', Colors.grey),
      LivePhase.listening => ('أسمعك', AppTheme.successColor),
      LivePhase.speaking => ('شيخي يتكلّم — قاطِعْه متى شئت', AppTheme.primaryColor),
      LivePhase.ended => ('انتهت الجلسة', Colors.grey),
      LivePhase.idle => ('', Colors.grey),
    };

    return Text(
      text,
      style: TextStyle(color: color, fontWeight: FontWeight.bold, fontSize: 15),
    );
  }
}

/// موجةُ الصوت — أعمدةٌ يرتفع بها ما يُسمَع.
///
/// وهي تُرسم من عيّنات الميكروفون نفسِها: لا من مؤقّتٍ يتحرّك وحده.
/// وفرقُ ذلك أن الصمتَ يُرى صمتاً — فمن لم يعمل ميكروفونُه رأى خطّاً
/// ساكناً فعرف، ولم يبقَ يتكلّم لجهازٍ لا يسمعه.
class _Waveform extends StatelessWidget {
  final List<double> levels;
  final bool active;
  final bool speaking;

  const _Waveform({
    required this.levels,
    required this.active,
    required this.speaking,
  });

  @override
  Widget build(BuildContext context) {
    final color = speaking ? AppTheme.primaryColor : AppTheme.successColor;
    return SizedBox(
      height: 110,
      child: Row(
        mainAxisAlignment: MainAxisAlignment.center,
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          for (var i = 0; i < levels.length; i++)
            AnimatedContainer(
              duration: const Duration(milliseconds: 120),
              margin: const EdgeInsets.symmetric(horizontal: 1.5),
              width: 3,
              height: 6 + (active ? levels[i] : 0) * 96,
              decoration: BoxDecoration(
                color: color.withValues(
                  alpha: active ? 0.35 + levels[i] * 0.65 : 0.25,
                ),
                borderRadius: BorderRadius.circular(2),
              ),
            ),
        ],
      ),
    );
  }
}

class _EndButton extends StatelessWidget {
  final LiveSession session;
  const _EndButton({required this.session});

  @override
  Widget build(BuildContext context) {
    final ended = session.phase == LivePhase.ended;
    return SizedBox(
      width: double.infinity,
      child: ElevatedButton.icon(
        onPressed: () async {
          if (ended) {
            Navigator.of(context).pop();
            return;
          }
          await session.stop();
        },
        style: ElevatedButton.styleFrom(
          padding: const EdgeInsets.all(16),
          backgroundColor: ended ? null : AppTheme.errorColor,
        ),
        icon: Icon(ended ? Icons.arrow_back : Icons.call_end),
        label: Text(
          ended ? 'رجوع' : 'إنهاء الجلسة',
          style: const TextStyle(fontSize: 16),
        ),
      ),
    );
  }
}
