import 'package:flutter/material.dart';

import '../utils/image_helper.dart';

/// يحدّ عرض المحتوى ويوسّطه على الشاشات الكبيرة (iPad، أجهزة لوحية، ويب)
/// حتى لا تتمدد النماذج على كامل العرض. على الهاتف يبقى بعرض كامل.
class ResponsiveCenter extends StatelessWidget {
  final Widget child;
  final double maxWidth;

  const ResponsiveCenter({super.key, required this.child, this.maxWidth = 480});

  @override
  Widget build(BuildContext context) {
    return Center(
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: maxWidth),
        child: child,
      ),
    );
  }
}

/// حالة فارغة (لا توجد بيانات)
class EmptyState extends StatelessWidget {
  final IconData icon;
  final String message;
  final Widget? action;

  const EmptyState({
    super.key,
    this.icon = Icons.inbox_outlined,
    required this.message,
    this.action,
  });

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(32),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(icon, size: 64, color: Colors.grey[400]),
            const SizedBox(height: 16),
            Text(
              message,
              style: TextStyle(fontSize: 16, color: Colors.grey[600]),
              textAlign: TextAlign.center,
            ),
            if (action != null) ...[
              const SizedBox(height: 16),
              action!,
            ],
          ],
        ),
      ),
    );
  }
}

/// خطأ مع زر إعادة المحاولة
class ErrorRetry extends StatelessWidget {
  final String message;
  final VoidCallback onRetry;

  const ErrorRetry({super.key, required this.message, required this.onRetry});

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(32),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            const Icon(Icons.error_outline, size: 64, color: Colors.redAccent),
            const SizedBox(height: 16),
            Text(message, textAlign: TextAlign.center),
            const SizedBox(height: 16),
            ElevatedButton.icon(
              onPressed: onRetry,
              icon: const Icon(Icons.refresh),
              label: const Text('إعادة المحاولة'),
            ),
          ],
        ),
      ),
    );
  }
}

/// بطاقة إحصائية
class StatCard extends StatelessWidget {
  final String title;
  final String value;
  final IconData icon;
  final Color color;
  final VoidCallback? onTap;

  const StatCard({
    super.key,
    required this.title,
    required this.value,
    required this.icon,
    required this.color,
    this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Card(
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(12),
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(icon, size: 32, color: color),
              const SizedBox(height: 8),
              Text(
                value,
                style: Theme.of(context).textTheme.headlineMedium?.copyWith(
                      color: color,
                      fontWeight: FontWeight.bold,
                    ),
              ),
              const SizedBox(height: 4),
              Text(
                title,
                style: Theme.of(context).textTheme.bodySmall,
                textAlign: TextAlign.center,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// **حشوٌ لا يبتلع شريطُ النظامِ آخرَه.**
///
/// والرسمُ من حافةٍ إلى حافة (`SystemUiMode.edgeToEdge`) يجعل الصفحةَ
/// تمتدّ تحت شريط تنقّل Android: فما كان في آخر قائمةٍ مُمَرَّرة — زرٌّ
/// أو بطاقةٌ أو سطرٌ — يبقى مقصوصاً تحته ولو مُرِّرت إلى منتهاها،
/// لأنّ الحشوَ السفليَّ المكتوبَ بالأرقام (٢٤ أو ٢٨) أقصرُ من الشريط
/// نفسِه (نحو ٤٨).
///
/// و`ListView` بلا `padding` يتولّى هذا بنفسه، فمن كتب الحشوَ صراحةً
/// رفَعَ عن نفسه ذلك التولّي: فيُعاد إليه ههنا.
///
/// ويُؤخذ `padding` لا `viewPadding`: إن كان فوق الصفحةِ شريطُ تبويبٍ
/// سفليٌّ (`bottomNavigationBar`) فقد تولّى هو الحافّة، و`Scaffold`
/// يُصفّر `padding` حينئذٍ — فلا يُحسَب الشريطُ مرّتين. وكذلك إن علا
/// لوحُ المفاتيح.
EdgeInsets padSafeBottom(BuildContext context, EdgeInsets base) =>
    base.copyWith(bottom: base.bottom + MediaQuery.paddingOf(context).bottom);

/// **قائمةٌ سفليّة لا يُحجَب آخرُها.**
///
/// و`showModalBottomSheet` بحالها الأصلية تقف عند تسعةِ أجزاءٍ من ستةَ
/// عشرَ من الشاشة، ثم تمتدّ تحت شريط تنقّل النظام. فالقائمةُ التي فيها
/// ستّةُ خيارات — والحذفُ آخرُها كعادته — يُقصّ سطرُها الأخير فلا
/// يُكبَس: يراه صاحبُه ولا يبلغه.
///
/// وكان هذا في مواضعَ كثيرةٍ من التطبيق، لأنّ الصوابَ يحتاج ثلاثةَ
/// أمورٍ مجتمعةً يُنسى منها واحد:
///
///   `isScrollControlled` — فتعلو القائمةُ بقدر ما فيها لا بقدرٍ مفروض.
///   `useSafeArea` و`SafeArea` — فلا تدخل تحت شريط النظام.
///   ومُمَرِّرٌ — فما زاد على الشاشة يُمرَّر ولا يُقصّ.
///
/// فجُمعت الثلاثةُ في بابٍ واحد: من دخل منه أصاب، ولا تُنسى لأنّها لم
/// تعد تُكتب في كل موضع.
///
/// و`SafeArea` في المحتوى لا تضرّ إن بقيت: الثانيةُ لا تجد ما تتّقيه.
/// أمّا من كان محتواه مُمَرِّراً بنفسه (`ListView` وأخواته) فيُمرَّر له
/// `scrollable: false`، وإلّا وقع مُمَرِّرٌ في مُمَرِّرٍ فانفلت الارتفاع.
/// و`capHeight: false` لمن يقيس ارتفاعَه بكسرٍ من الشاشة
/// (`DraggableScrollableSheet`): حدُّنا يصير هو مرجعَ كسره، فثلاثةُ
/// أرباعٍ تعود سبعةً وستّين بالمئة. فيُرفَع عنه الحدُّ ويُترك على قدره.
Future<T?> showAppSheet<T>(
  BuildContext context, {
  required WidgetBuilder builder,
  bool scrollable = true,
  bool capHeight = true,
  bool isDismissible = true,
  bool showDragHandle = false,
  Color? backgroundColor,
  ShapeBorder? shape,
}) {
  return showModalBottomSheet<T>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    isDismissible: isDismissible,
    enableDrag: isDismissible,
    showDragHandle: showDragHandle,
    backgroundColor: backgroundColor,
    shape: shape,
    builder: (sheetContext) {
      final content =
          scrollable ? SingleChildScrollView(child: builder(sheetContext)) : builder(sheetContext);
      return SafeArea(
        child: capHeight
            ? ConstrainedBox(
                // وحدٌّ أعلى كي لا تبتلع الشاشةَ كلَّها: يبقى منها ما
                // يُكبَس للإغلاق، وما زاد عليه يُمرَّر
                constraints: BoxConstraints(
                  maxHeight: MediaQuery.of(sheetContext).size.height * 0.9,
                ),
                child: content,
              )
            : content,
      );
    },
  );
}

/// إظهار SnackBar موحّد
void showAppSnackBar(BuildContext context, String message,
    {bool isError = false}) {
  ScaffoldMessenger.of(context).showSnackBar(
    SnackBar(
      content: Text(message),
      backgroundColor: isError ? Colors.red[700] : Colors.green[700],
      behavior: SnackBarBehavior.floating,
    ),
  );
}

/// حوار تأكيد موحّد — يعيد true عند التأكيد
Future<bool> showConfirmDialog(
  BuildContext context, {
  required String title,
  required String message,
  String confirmText = 'تأكيد',
  bool isDestructive = false,
}) async {
  final result = await showDialog<bool>(
    context: context,
    builder: (context) => AlertDialog(
      title: Text(title),
      content: Text(message),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context, false),
          child: const Text('إلغاء'),
        ),
        TextButton(
          onPressed: () => Navigator.pop(context, true),
          style: isDestructive
              ? TextButton.styleFrom(foregroundColor: Colors.red)
              : null,
          child: Text(confirmText),
        ),
      ],
    ),
  );
  return result ?? false;
}

/// صورة رمزية دائرية تعرض صورة base64 (Data URI) إن وُجدت،
/// وإلا الأحرف الأولى من الاسم فوق خلفية ملوّنة.
/// يعرض صورة العضو مكبَّرة في منتصف الشاشة (بضغطة على صورته المصغّرة).
/// الضغط خارجها أو على زر الإغلاق يعيدك، ويمكن تكبيرها بالأصابع.
void showAvatarViewer(BuildContext context,
    {required String name, String? imageData}) {
  final bytes = ImageHelper.decode(imageData);
  // الصور المخزّنة Data URI، وصور الحلقات قد تأتي رابطاً — نقبل الشكلين
  final isUrl = bytes == null && (imageData?.startsWith('http') ?? false);
  final image = bytes != null
      ? Image.memory(bytes, fit: BoxFit.contain)
      : isUrl
          ? Image.network(imageData!, fit: BoxFit.contain)
          : null;

  showDialog(
    context: context,
    barrierColor: Colors.black87,
    builder: (ctx) => Dialog(
      backgroundColor: Colors.transparent,
      insetPadding: const EdgeInsets.all(20),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Flexible(
            child: image != null
                ? InteractiveViewer(
                    minScale: 1,
                    maxScale: 4,
                    child: ClipRRect(
                      borderRadius: BorderRadius.circular(16),
                      child: image,
                    ),
                  )
                : CircleAvatar(
                    radius: 90,
                    backgroundColor: Colors.white24,
                    child: Text(
                      name.trim().isNotEmpty ? name.trim().substring(0, 1) : '؟',
                      style: const TextStyle(
                          fontSize: 72,
                          fontWeight: FontWeight.bold,
                          color: Colors.white),
                    ),
                  ),
          ),
          const SizedBox(height: 12),
          Text(
            name,
            textAlign: TextAlign.center,
            style: const TextStyle(
                color: Colors.white, fontSize: 16, fontWeight: FontWeight.bold),
          ),
          const SizedBox(height: 8),
          IconButton(
            icon: const Icon(Icons.close, color: Colors.white),
            onPressed: () => Navigator.pop(ctx),
          ),
        ],
      ),
    ),
  );
}

class AppAvatar extends StatelessWidget {
  final String? imageData; // Data URI (base64) أو null
  final String name;
  final double radius;
  /// عند true تفتح ضغطة على الصورة عرضاً مكبَّراً لها
  final bool viewable;

  /// أيقونة بديلة بدل الحرف الأول — تلزم لما ليس شخصاً (حلقة مثلاً)
  final IconData? fallbackIcon;

  const AppAvatar({
    super.key,
    required this.name,
    this.imageData,
    this.radius = 22,
    this.viewable = false,
    this.fallbackIcon,
  });

  @override
  Widget build(BuildContext context) {
    final avatar = _buildAvatar(context);
    if (!viewable) return avatar;
    return InkWell(
      borderRadius: BorderRadius.circular(radius),
      onTap: () =>
          showAvatarViewer(context, name: name, imageData: imageData),
      child: avatar,
    );
  }

  Widget _buildAvatar(BuildContext context) {
    final bytes = ImageHelper.decode(imageData);
    if (bytes != null) {
      return CircleAvatar(radius: radius, backgroundImage: MemoryImage(bytes));
    }
    if (fallbackIcon != null) {
      return CircleAvatar(
        radius: radius,
        backgroundColor: Theme.of(context).colorScheme.primary,
        child: Icon(fallbackIcon, color: Colors.white, size: radius),
      );
    }
    final trimmed = name.trim();
    final initials = trimmed.isNotEmpty ? trimmed.substring(0, 1) : '؟';
    return CircleAvatar(
      radius: radius,
      backgroundColor: Theme.of(context).colorScheme.primary.withOpacity(0.15),
      child: Text(
        initials,
        style: TextStyle(
          fontSize: radius * 0.8,
          fontWeight: FontWeight.bold,
          color: Theme.of(context).colorScheme.primary,
        ),
      ),
    );
  }
}
