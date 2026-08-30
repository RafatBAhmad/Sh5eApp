import 'package:flutter/services.dart' show rootBundle;
import 'package:intl/intl.dart' as intl;
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:printing/printing.dart';

import '../utils/image_helper.dart';

/// شهادة آخر الفصل — بتصميم شهادة المدرسة: اسم الطالب الرباعي، واسم
/// الدار وختمها، وعدد اللقاءات والحضور والغياب، وعلامة كل لقاء، وما
/// أنجزه حفظاً ومراجعة.
///
/// وهي تُبنى من الكشف نفسه الذي يعرضه التطبيق: ما يقرؤه الطالب على
/// شاشته هو ما يخرج من الطابعة، لا كشفان يفترقان.
class TermCertificatePdfService {
  static Future<void> printCertificate(Map<String, dynamic> data) async {
    final doc = await _build(data);
    final name = '${data['student']?['name'] ?? 'الطالب'}';
    await Printing.layoutPdf(
      onLayout: (format) async => doc.save(),
      name: 'term-certificate-$name.pdf',
    );
  }

  static Future<void> shareCertificate(Map<String, dynamic> data) async {
    final doc = await _build(data);
    await Printing.sharePdf(
      bytes: await doc.save(),
      filename: 'term-certificate.pdf',
    );
  }

  static String _date(dynamic iso) {
    if (iso == null) return '—';
    final d = DateTime.tryParse('$iso');
    return d == null ? '—' : intl.DateFormat('yyyy/MM/dd').format(d.toLocal());
  }

  static String _grade(dynamic g) => g == null ? '—' : '$g';

  static Future<pw.Document> _build(Map<String, dynamic> data) async {
    final regular =
        pw.Font.ttf(await rootBundle.load('assets/fonts/Cairo-Regular.ttf'));
    final bold =
        pw.Font.ttf(await rootBundle.load('assets/fonts/Cairo-Bold.ttf'));

    const green = PdfColor.fromInt(0xFF2E7D32);
    const gold = PdfColor.fromInt(0xFFFFB300);
    const grey = PdfColor.fromInt(0xFF616161);

    final student = (data['student'] as Map?) ?? const {};
    final institute = (data['institute'] as Map?) ?? const {};
    final group = (data['group'] as Map?);
    final term = (data['term'] as Map?) ?? const {};
    final summary = (data['summary'] as Map?) ?? const {};
    final meetings = List<Map<String, dynamic>>.from(
        (data['meetings'] as List?) ?? const []);

    // ختم الدار: شعارها إن كان مخزَّناً Data URI
    final stampBytes = ImageHelper.decode('${institute['logo'] ?? ''}');
    final stamp = stampBytes == null ? null : pw.MemoryImage(stampBytes);

    final doc = pw.Document();

    doc.addPage(
      pw.MultiPage(
        pageFormat: PdfPageFormat.a4,
        textDirection: pw.TextDirection.rtl,
        theme: pw.ThemeData.withFont(base: regular, bold: bold),
        margin: const pw.EdgeInsets.all(24),
        build: (context) => [
          pw.Container(
            decoration: pw.BoxDecoration(
              border: pw.Border.all(color: gold, width: 3),
            ),
            padding: const pw.EdgeInsets.all(16),
            child: pw.Column(
              crossAxisAlignment: pw.CrossAxisAlignment.stretch,
              children: [
                // ترويسة الدار — كترويسة المدرسة على شهاداتها
                pw.Row(
                  crossAxisAlignment: pw.CrossAxisAlignment.center,
                  children: [
                    if (stamp != null)
                      pw.Container(
                        width: 56,
                        height: 56,
                        child: pw.Image(stamp),
                      ),
                    pw.SizedBox(width: 12),
                    pw.Expanded(
                      child: pw.Column(
                        crossAxisAlignment: pw.CrossAxisAlignment.start,
                        children: [
                          pw.Text('${institute['name'] ?? ''}',
                              style: pw.TextStyle(
                                  font: bold, fontSize: 18, color: green)),
                          pw.Text('بسم الله الرحمن الرحيم',
                              style:
                                  pw.TextStyle(font: regular, fontSize: 11)),
                        ],
                      ),
                    ),
                    pw.Text(
                      'التاريخ: ${_date(term['to'])}',
                      style: pw.TextStyle(
                          font: regular, fontSize: 10, color: grey),
                    ),
                  ],
                ),
                pw.Divider(color: gold),
                pw.SizedBox(height: 6),
                pw.Center(
                  child: pw.Text('شهادة نهاية الفصل',
                      style: pw.TextStyle(
                          font: bold, fontSize: 26, color: gold)),
                ),
                pw.SizedBox(height: 10),
                pw.Center(
                  child: pw.Text('${student['name'] ?? ''}',
                      style: pw.TextStyle(
                          font: bold, fontSize: 20, color: green)),
                ),
                pw.SizedBox(height: 4),
                pw.Center(
                  child: pw.Text(
                    [
                      if (group != null) 'حلقة ${group['name']}',
                      if (group?['teacherName'] != null &&
                          '${group!['teacherName']}'.isNotEmpty)
                        'الشيخ: ${group['teacherName']}',
                      'الفصل: ${_date(term['from'])} — ${_date(term['to'])}',
                    ].join('  •  '),
                    style:
                        pw.TextStyle(font: regular, fontSize: 11, color: grey),
                  ),
                ),
                pw.SizedBox(height: 14),

                // خلاصة الفصل — الأرقام التي يسأل عنها البيت
                pw.Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    _cell('عدد اللقاءات', '${summary['meetings'] ?? 0}',
                        bold, regular),
                    _cell('الحضور', '${summary['attended'] ?? 0}', bold,
                        regular),
                    _cell('الغياب', '${summary['absences'] ?? 0}', bold,
                        regular),
                    _cell('بعذر', '${summary['excused'] ?? 0}', bold, regular),
                    _cell('صفحات الحفظ', '${summary['pagesMemorized'] ?? 0}',
                        bold, regular),
                    _cell('صفحات المراجعة', '${summary['pagesReviewed'] ?? 0}',
                        bold, regular),
                    _cell('معدّل الحفظ',
                        _grade(summary['memorizationAverage']), bold, regular),
                    _cell('معدّل المراجعة', _grade(summary['reviewAverage']),
                        bold, regular),
                  ],
                ),
                pw.SizedBox(height: 14),

                pw.Text('علامات اللقاءات',
                    style: pw.TextStyle(font: bold, fontSize: 13)),
                pw.SizedBox(height: 6),
                pw.TableHelper.fromTextArray(
                  headers: const ['التاريخ', 'الحالة', 'الحفظ', 'المراجعة'],
                  headerStyle: pw.TextStyle(font: bold, fontSize: 10),
                  cellStyle: pw.TextStyle(font: regular, fontSize: 10),
                  headerDecoration:
                      const pw.BoxDecoration(color: PdfColor.fromInt(0xFFE8F5E9)),
                  cellAlignment: pw.Alignment.center,
                  border: pw.TableBorder.all(color: grey, width: .3),
                  data: meetings
                      .map((m) => [
                            _date(m['date']),
                            _statusLabel('${m['status']}'),
                            _grade(m['memorization']?['grade']),
                            _grade(m['review']?['grade']),
                          ])
                      .toList(),
                ),
                pw.SizedBox(height: 20),

                pw.Row(
                  mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
                  children: [
                    pw.Column(children: [
                      pw.Text('توقيع الشيخ',
                          style: pw.TextStyle(font: regular, fontSize: 10)),
                      pw.SizedBox(height: 24),
                      pw.Container(width: 110, height: .6, color: grey),
                    ]),
                    if (stamp != null)
                      pw.Column(children: [
                        pw.Text('ختم الدار',
                            style: pw.TextStyle(font: regular, fontSize: 10)),
                        pw.SizedBox(height: 4),
                        pw.Opacity(
                          opacity: 0.75,
                          child: pw.Container(
                              width: 64, height: 64, child: pw.Image(stamp)),
                        ),
                      ]),
                    pw.Column(children: [
                      pw.Text('توقيع الإدارة',
                          style: pw.TextStyle(font: regular, fontSize: 10)),
                      pw.SizedBox(height: 24),
                      pw.Container(width: 110, height: .6, color: grey),
                    ]),
                  ],
                ),
                pw.SizedBox(height: 10),
                pw.Center(
                  child: pw.Text(
                    '﴿ وَلَقَدْ يَسَّرْنَا الْقُرْآنَ لِلذِّكْرِ فَهَلْ مِن مُّدَّكِرٍ ﴾',
                    style:
                        pw.TextStyle(font: bold, fontSize: 12, color: green),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );

    return doc;
  }

  static pw.Widget _cell(
      String label, String value, pw.Font bold, pw.Font regular) {
    return pw.Container(
      width: 116,
      padding: const pw.EdgeInsets.symmetric(vertical: 6, horizontal: 8),
      decoration: pw.BoxDecoration(
        border: pw.Border.all(color: const PdfColor.fromInt(0xFFBDBDBD), width: .5),
        borderRadius: pw.BorderRadius.circular(4),
      ),
      child: pw.Column(children: [
        pw.Text(label,
            style: pw.TextStyle(
                font: regular, fontSize: 9, color: const PdfColor.fromInt(0xFF616161))),
        pw.SizedBox(height: 2),
        pw.Text(value, style: pw.TextStyle(font: bold, fontSize: 13)),
      ]),
    );
  }

  static String _statusLabel(String status) => switch (status) {
        'present' => 'حاضر',
        'late' => 'متأخر',
        'absent' => 'غائب',
        'excused' => 'مستأذن',
        _ => '—',
      };
}
