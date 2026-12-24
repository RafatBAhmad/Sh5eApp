import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../providers/auth_provider.dart';
import '../../services/api_service.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// حذف الحساب نهائياً — متطلّب إلزامي في App Store (إرشاد 5.1.1(v)):
/// كل تطبيق يسمح بإنشاء حساب يجب أن يسمح بحذفه من داخل التطبيق.
///
/// المسار: معاينة ما سيُحذف ← كتابة كلمة «حذف» ← كلمة السر ← تأكيد أخير.
class DeleteAccountScreen extends StatefulWidget {
  const DeleteAccountScreen({super.key});

  @override
  State<DeleteAccountScreen> createState() => _DeleteAccountScreenState();
}

class _DeleteAccountScreenState extends State<DeleteAccountScreen> {
  final _confirmController = TextEditingController();
  final _passwordController = TextEditingController();

  Map<String, dynamic>? _preview;
  bool _loading = true;
  bool _deleting = false;
  bool _obscure = true;
  String? _error;

  static const _confirmWord = 'حذف';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  @override
  void dispose() {
    _confirmController.dispose();
    _passwordController.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await ApiService()
          .get('/auth/delete-account/preview', requiresAuth: true);
      if (!mounted) return;
      if (res['success'] == true) {
        setState(() {
          _preview = Map<String, dynamic>.from(res['data'] as Map);
          _loading = false;
        });
      } else {
        setState(() {
          _error = res['message']?.toString() ?? 'تعذّر جلب بيانات الحساب';
          _loading = false;
        });
      }
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _error = 'تعذّر الاتصال بالخادم';
        _loading = false;
      });
    }
  }

  bool get _requiresPassword => _preview?['requiresPassword'] == true;

  bool get _canSubmit =>
      !_deleting &&
      _confirmController.text.trim() == _confirmWord &&
      (!_requiresPassword || _passwordController.text.isNotEmpty);

  Future<void> _submit() async {
    final owned = (_preview?['ownedInstitutes'] as List?) ?? const [];
    final affected = _preview?['affectedMembers'] ?? 0;

    final warning = StringBuffer(
        'سيُحذف حسابك وكل بياناتك نهائياً، ولا يمكن التراجع عن هذه الخطوة.');
    if (owned.isNotEmpty) {
      warning.write('\n\nستُحذف أيضاً ${owned.length == 1 ? 'دار' : '${owned.length} دور'}: '
          '${owned.join('، ')}');
      if (affected is num && affected > 0) {
        warning.write('\nوستفقد بيانات $affected عضواً في هذه الدور.');
      }
    }

    final confirmed = await showConfirmDialog(
      context,
      title: 'حذف الحساب نهائياً',
      message: warning.toString(),
      confirmText: 'احذف حسابي',
      isDestructive: true,
    );
    if (!confirmed || !mounted) return;

    setState(() {
      _deleting = true;
      _error = null;
    });

    final auth = context.read<AuthProvider>();
    final ok = await auth.deleteAccount(
      confirm: _confirmController.text.trim(),
      password: _requiresPassword ? _passwordController.text : null,
    );

    if (!mounted) return;
    if (ok) {
      // AuthProvider نظّف الجلسة محلياً، والـ router سيعيدنا لشاشة الترحيب
      showAppSnackBar(context, 'تم حذف حسابك وكل بياناتك نهائياً');
    } else {
      setState(() {
        _deleting = false;
        _error = auth.error ?? 'تعذّر حذف الحساب';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Theme.of(context).scaffoldBackgroundColor,
      appBar: AppBar(title: const Text('حذف الحساب')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _preview == null
              ? ErrorRetry(
                  message: _error ?? 'تعذّر جلب بيانات الحساب',
                  onRetry: _load,
                )
              : _body(),
    );
  }

  Widget _body() {
    final profiles = (_preview!['profiles'] as List?) ?? const [];
    final owned = (_preview!['ownedInstitutes'] as List?) ?? const [];
    final affected = _preview!['affectedMembers'] ?? 0;

    return ListView(
      padding: padSafeBottom(context, const EdgeInsets.all(16)),
      children: [
        // ===== تحذير رئيسي =====
        Container(
          padding: const EdgeInsets.all(18),
          decoration: BoxDecoration(
            color: Colors.red.withValues(alpha: 0.08),
            borderRadius: BorderRadius.circular(AppTheme.radiusXl),
            border: Border.all(color: Colors.red.withValues(alpha: 0.3)),
          ),
          child: const Column(
            children: [
              Icon(Icons.warning_amber_rounded, color: Colors.red, size: 40),
              SizedBox(height: 10),
              Text(
                'حذف الحساب إجراء نهائي',
                style: TextStyle(
                    fontWeight: FontWeight.bold,
                    fontSize: 17,
                    color: Colors.red),
              ),
              SizedBox(height: 6),
              Text(
                'لا يمكن استرجاع الحساب أو أي من بياناته بعد الحذف.',
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 13),
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),

        // ===== ما الذي سيُحذف =====
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('ما الذي سيُحذف؟',
                    style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
                const SizedBox(height: 10),
                _bullet('حسابك ورقم هاتفك وبياناتك الشخصية'),
                if (profiles.length > 1)
                  _bullet('كل ملفات الحساب (${profiles.length}): '
                      '${profiles.join('، ')}'),
                _bullet('سجلّ التسميعات والحضور والسلوك والشهادات'),
                _bullet('خططك الدراسية وإشعاراتك ورسائل محادثاتك'),
                _bullet('جلسات الدخول على كل أجهزتك'),
              ],
            ),
          ),
        ),

        // ===== تحذير خاص لمالك دار =====
        if (owned.isNotEmpty)
          Card(
            color: Colors.orange.withValues(alpha: 0.10),
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const Icon(Icons.business_outlined,
                          color: Colors.orange, size: 20),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          owned.length == 1
                              ? 'أنت مدير دار «${owned.first}»'
                              : 'أنت مدير ${owned.length} دور',
                          style: const TextStyle(
                              fontWeight: FontWeight.bold, fontSize: 14),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Text(
                    owned.length == 1
                        ? 'ستُحذف الدار وكل بياناتها مع حسابك.'
                        : 'ستُحذف هذه الدور وكل بياناتها مع حسابك: '
                            '${owned.join('، ')}.',
                    style: const TextStyle(fontSize: 13),
                  ),
                  if (affected is num && affected > 0) ...[
                    const SizedBox(height: 6),
                    Text(
                      'سيفقد $affected عضواً بيانات هذه الدور. '
                      'حسابات الأعضاء نفسها تبقى، ويمكنهم الانضمام لدار أخرى.',
                      style: TextStyle(fontSize: 12, color: Colors.grey[700]),
                    ),
                  ],
                  const SizedBox(height: 8),
                  const Text(
                    'إن أردت الإبقاء على الدار، انقل الإدارة لعضو آخر قبل الحذف.',
                    style: TextStyle(fontSize: 12, fontStyle: FontStyle.italic),
                  ),
                ],
              ),
            ),
          ),

        const SizedBox(height: 6),

        // ===== خطوات التأكيد =====
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('للتأكيد',
                    style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
                const SizedBox(height: 12),
                Text('اكتب كلمة «$_confirmWord» في الحقل التالي:',
                    style: const TextStyle(fontSize: 13)),
                const SizedBox(height: 8),
                TextField(
                  controller: _confirmController,
                  enabled: !_deleting,
                  onChanged: (_) => setState(() {}),
                  decoration: const InputDecoration(
                    hintText: _confirmWord,
                    prefixIcon: Icon(Icons.edit_outlined),
                  ),
                ),
                if (_requiresPassword) ...[
                  const SizedBox(height: 14),
                  const Text('أدخل كلمة السر:',
                      style: TextStyle(fontSize: 13)),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _passwordController,
                    enabled: !_deleting,
                    obscureText: _obscure,
                    onChanged: (_) => setState(() {}),
                    decoration: InputDecoration(
                      prefixIcon: const Icon(Icons.lock_outline),
                      suffixIcon: IconButton(
                        icon: Icon(_obscure
                            ? Icons.visibility_outlined
                            : Icons.visibility_off_outlined),
                        onPressed: () => setState(() => _obscure = !_obscure),
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),

        if (_error != null) ...[
          const SizedBox(height: 10),
          Text(_error!,
              style: const TextStyle(color: Colors.red, fontSize: 13),
              textAlign: TextAlign.center),
        ],

        const SizedBox(height: 16),
        SizedBox(
          width: double.infinity,
          child: FilledButton.icon(
            style: FilledButton.styleFrom(
              backgroundColor: Colors.red,
              padding: const EdgeInsets.symmetric(vertical: 14),
            ),
            icon: _deleting
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(
                        strokeWidth: 2, color: Colors.white),
                  )
                : const Icon(Icons.delete_forever),
            label: Text(_deleting ? 'جارٍ الحذف…' : 'حذف حسابي نهائياً'),
            onPressed: _canSubmit ? _submit : null,
          ),
        ),
        const SizedBox(height: 10),
        Center(
          child: TextButton(
            onPressed: _deleting ? null : () => Navigator.of(context).maybePop(),
            child: const Text('إلغاء والعودة'),
          ),
        ),
        const SizedBox(height: 24),
      ],
    );
  }

  Widget _bullet(String text) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 3),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Padding(
              padding: EdgeInsets.only(top: 5),
              child: Icon(Icons.remove, size: 14, color: Colors.grey),
            ),
            const SizedBox(width: 8),
            Expanded(child: Text(text, style: const TextStyle(fontSize: 13))),
          ],
        ),
      );
}
