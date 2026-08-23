import 'package:flutter/services.dart' show rootBundle;
import 'package:intl/intl.dart' as intl;
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:printing/printing.dart';

import '../models/certificate_model.dart';

/// توليد شهادة إتمام حفظ بصيغة PDF بتصميم عربي أنيق
/// (حزمة pdf تدعم العربية وRTL بشكل كامل مع خط Cairo المضمّن)
class CertificatePdfService {
  static Future<void> printCertificate(Certificate certificate) async {
    final doc = await _buildDocument(certificate);
    await Printing.layoutPdf(
      onLayout: (format) async => doc.save(),
      name: 'certificate-${certificate.certificateNumber}.pdf',
    );
  }

  static Future<void> shareCertificate(Certificate certificate) async {
    final doc = await _buildDocument(certificate);
    await Printing.sharePdf(
      bytes: await doc.save(),
      filename: 'certificate-${certificate.certificateNumber}.pdf',
    );
  }

  static Future<pw.Document> _buildDocument(Certificate certificate) async {
    final regularFont =
        pw.Font.ttf(await rootBundle.load('assets/fonts/Cairo-Regular.ttf'));
    final boldFont =
        pw.Font.ttf(await rootBundle.load('assets/fonts/Cairo-Bold.ttf'));

    const green = PdfColor.fromInt(0xFF2E7D32);
    const gold = PdfColor.fromInt(0xFFFFB300);

    final dateStr = intl.DateFormat('yyyy/MM/dd').format(certificate.issueDate);
    final partsText = certificate.partsCompleted
        .map((p) => p.partName.isNotEmpty ? p.partName : 'الجزء ${p.partNumber}')
        .join('، ');

    final doc = pw.Document();

    doc.addPage(
      pw.Page(
        pageFormat: PdfPageFormat.a4.landscape,
        textDirection: pw.TextDirection.rtl,
        theme: pw.ThemeData.withFont(base: regularFont, bold: boldFont),
        build: (context) {
          return pw.Container(
            decoration: pw.BoxDecoration(
              border: pw.Border.all(color: gold, width: 4),
            ),
            padding: const pw.EdgeInsets.all(8),
            child: pw.Container(
              decoration: pw.BoxDecoration(
                border: pw.Border.all(color: green, width: 2),
              ),
              padding: const pw.EdgeInsets.all(32),
              child: pw.Column(
                mainAxisAlignment: pw.MainAxisAlignment.center,
                children: [
                  pw.Text(
                    'بسم الله الرحمن الرحيم',
                    style: pw.TextStyle(font: boldFont, fontSize: 18),
                  ),
                  pw.SizedBox(height: 12),
                  if (certificate.instituteName != null)
                    pw.Text(
                      certificate.instituteName!,
                      style: pw.TextStyle(
                          font: boldFont, fontSize: 22, color: green),
                    ),
                  pw.SizedBox(height: 20),
                  pw.Text(
                    // الدرع على السرد لا على الحفظ — فلا يُسمّى شهادة حفظ
                    certificate.isShield ? 'درع الإتقان' : 'شهادة إتمام حفظ',
                    style: pw.TextStyle(
                        font: boldFont, fontSize: 36, color: gold),
                  ),
                  pw.SizedBox(height: 24),
                  pw.Text(
                    'تشهد إدارة الدار بأن الطالب',
                    style: pw.TextStyle(font: regularFont, fontSize: 16),
                  ),
                  pw.SizedBox(height: 8),
                  pw.Text(
                    certificate.studentName,
                    style: pw.TextStyle(
                        font: boldFont, fontSize: 28, color: green),
                  ),
                  pw.SizedBox(height: 8),
                  pw.Text(
                    certificate.isShield
                        ? 'قد أتمّ بحمد الله سرد ${certificate.awardParts ?? 0} أجزاء'
                            '${certificate.awardRangeText != null ? ' ${certificate.awardRangeText}' : ''}'
                            ' من كتاب الله'
                        : 'قد أتم بحمد الله تسميع: $partsText',
                    style: pw.TextStyle(font: regularFont, fontSize: 16),
                    textAlign: pw.TextAlign.center,
                  ),
                  if (certificate.grade != null) ...[
                    pw.SizedBox(height: 8),
                    pw.Text(
                      'بتقدير: ${certificate.gradeArabic}'
                      '${certificate.score != null ? ' (${certificate.score})' : ''}',
                      style: pw.TextStyle(
                          font: boldFont, fontSize: 18, color: green),
                    ),
                  ],
                  pw.SizedBox(height: 28),
                  pw.Row(
                    mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
                    children: [
                      pw.Column(
                        children: [
                          pw.Text('رقم الشهادة',
                              style: pw.TextStyle(
                                  font: regularFont, fontSize: 12)),
                          pw.Text(certificate.certificateNumber,
                              style:
                                  pw.TextStyle(font: boldFont, fontSize: 12)),
                        ],
                      ),
                      if (certificate.teacherName != null)
                        pw.Column(
                          children: [
                            pw.Text('الشيخ المسمِّع',
                                style: pw.TextStyle(
                                    font: regularFont, fontSize: 12)),
                            pw.Text(certificate.teacherName!,
                                style: pw.TextStyle(
                                    font: boldFont, fontSize: 14)),
                          ],
                        ),
                      pw.Column(
                        children: [
                          pw.Text('تاريخ الإصدار',
                              style: pw.TextStyle(
                                  font: regularFont, fontSize: 12)),
                          pw.Text(dateStr,
                              style:
                                  pw.TextStyle(font: boldFont, fontSize: 14)),
                        ],
                      ),
                    ],
                  ),
                  pw.SizedBox(height: 16),
                  pw.Text(
                    '﴿ وَلَقَدْ يَسَّرْنَا الْقُرْآنَ لِلذِّكْرِ فَهَلْ مِن مُّدَّكِرٍ ﴾',
                    style: pw.TextStyle(
                        font: boldFont, fontSize: 14, color: green),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );

    return doc;
  }
}
