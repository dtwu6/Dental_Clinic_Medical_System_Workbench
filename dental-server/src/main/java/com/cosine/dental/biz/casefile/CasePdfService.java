package com.cosine.dental.biz.casefile;

import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import com.lowagie.text.Document;
import com.lowagie.text.Element;
import com.lowagie.text.Font;
import com.lowagie.text.PageSize;
import com.lowagie.text.Paragraph;
import com.lowagie.text.Phrase;
import com.lowagie.text.Rectangle;
import com.lowagie.text.pdf.BaseFont;
import com.lowagie.text.pdf.ColumnText;
import com.lowagie.text.pdf.PdfContentByte;
import com.lowagie.text.pdf.PdfPCell;
import com.lowagie.text.pdf.PdfPTable;
import com.lowagie.text.pdf.PdfPageEventHelper;
import com.lowagie.text.pdf.PdfWriter;

/**
 * 归档病例 PDF（V2.43）：A4 版式、诊所抬头、患者信息、全部病历字段、
 * 医生签名栏、AI 辅助声明与审核时间；不打印模型/供应商/提示词等内部信息。
 */
@Service
public class CasePdfService {

    private static final DateTimeFormatter DT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");

    @Value("${app.pdf.font-path:}")
    private String fontPath;

    private volatile BaseFont cjkFont;

    public byte[] render(Map<String, Object> model) {
        Map<String, Object> c = asMap(model.get("case"));
        try (ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Document doc = new Document(PageSize.A4, 42, 42, 42, 56);
            PdfWriter writer = PdfWriter.getInstance(doc, out);
            BaseFont bf = font();
            String caseNo = str(model.get("caseNo") != null ? model.get("caseNo") : c.get("caseNo"));
            String generatedAt = formatTime(str(model.get("generatedAt")));
            writer.setPageEvent(new FooterEvent(bf, caseNo, generatedAt));
            doc.addTitle("口腔门诊病历");
            doc.addSubject("余弦度口腔诊所门诊病历");
            doc.open();

            Font clinicFont = new Font(bf, 18f, Font.NORMAL, new Color(0, 112, 100));
            Paragraph clinic = new Paragraph("余弦度口腔诊所", clinicFont);
            clinic.setAlignment(Element.ALIGN_CENTER);
            doc.add(clinic);

            String address = str(model.get("clinicAddress"));
            String phone = str(model.get("clinicPhone"));
            if (address.isBlank()) {
                address = "天津市河西区陵水道云山里";
            }
            if (phone.isBlank()) {
                phone = "022-1234 5678";
            }
            Paragraph addr = new Paragraph(address + "    电话：" + phone,
                    new Font(bf, 9f, Font.NORMAL, new Color(110, 110, 110)));
            addr.setAlignment(Element.ALIGN_CENTER);
            addr.setSpacingAfter(6f);
            doc.add(addr);

            Paragraph title = new Paragraph("口腔门诊病历", new Font(bf, 15f, Font.NORMAL, Color.BLACK));
            title.setAlignment(Element.ALIGN_CENTER);
            title.setSpacingBefore(8f);
            title.setSpacingAfter(10f);
            doc.add(title);

            String template = str(c.get("template"));
            if (template.isBlank()) {
                template = str(c.get("aiTemplate"));
            }
            if (template.isBlank()) {
                template = "初诊病历";
            }
            int gender = model.get("patientGender") instanceof Number n ? n.intValue() : 0;
            int age = model.get("patientAge") instanceof Number n ? n.intValue() : 0;
            int visitCount = c.get("visitCount") instanceof Number n ? n.intValue() : 1;
            String doctorName = str(model.get("doctorName"));
            String doctorTitle = str(model.get("doctorTitle"));
            String doctor = doctorName + (doctorTitle.isBlank() ? "" : "（" + doctorTitle + "）");
            String patientName = str(model.get("patientName"));
            String maskedPhone = maskPhone(str(model.get("patientPhone")));

            PdfPTable info = new PdfPTable(2);
            info.setWidthPercentage(100);
            info.setWidths(new float[]{1f, 1f});
            info.setSpacingBefore(4f);
            info.setSpacingAfter(4f);
            addInfoCell(info, bf, "姓名：" + safe(patientName));
            addInfoCell(info, bf, "性别/年龄：" + genderText(gender) + " / " + (age > 0 ? age + " 岁" : "—"));
            addInfoCell(info, bf, "手机号：" + maskedPhone);
            addInfoCell(info, bf, "病例号：" + caseNo);
            addInfoCell(info, bf, "就诊日期：" + safe(str(c.get("visitDate"))));
            addInfoCell(info, bf, "就诊次数：第 " + visitCount + " 次");
            addInfoCell(info, bf, "接诊医生：" + safe(doctor));
            addInfoCell(info, bf, "模板：" + template);
            doc.add(info);

            addField(doc, bf, "主诉", c.get("chiefComplaint"));
            addField(doc, bf, "既往史", c.get("pastHistory"));
            addField(doc, bf, "过敏史", c.get("allergyHistory"));
            addField(doc, bf, "口腔检查", c.get("oralExam"));
            addField(doc, bf, "影像学检查", c.get("imagingExam"));
            addField(doc, bf, "诊断", c.get("diagnosis"));
            addField(doc, bf, "临床诊断", c.get("clinicalDiagnosis"));
            addField(doc, bf, "治疗计划", c.get("treatmentPlan"));
            addField(doc, bf, "处置记录", c.get("treatmentRecord"));
            addField(doc, bf, "医嘱", c.get("advice"));
            addField(doc, bf, "复诊时间", c.get("nextVisit"));

            Font signFont = new Font(bf, 10.5f, Font.NORMAL, Color.BLACK);
            Paragraph sign = new Paragraph(
                    "接诊医生：" + safe(doctor) + "（签名：________________）      日期：______年____月____日",
                    signFont);
            sign.setSpacingBefore(10f);
            doc.add(sign);

            if (Boolean.TRUE.equals(model.get("aiUsed"))) {
                Font aiFont = new Font(bf, 9f, Font.NORMAL, new Color(110, 110, 110));
                String reviewedAt = formatTime(str(model.get("aiReviewedAt")));
                Paragraph ai = new Paragraph(
                        "本病历由 AI 辅助生成，经接诊医生审核确认。"
                                + (reviewedAt.isBlank() ? "" : "审核时间：" + reviewedAt),
                        aiFont);
                ai.setSpacingBefore(10f);
                doc.add(ai);
                Paragraph aiNote = new Paragraph("AI 辅助诊断候选仅作参考，最终诊断以医生确认为准。", aiFont);
                aiNote.setSpacingBefore(2f);
                doc.add(aiNote);
            }

            Paragraph footNote = new Paragraph("本文件由余弦度口腔诊所管理系统生成，仅供患者本人留存。",
                    new Font(bf, 8.5f, Font.NORMAL, new Color(130, 130, 130)));
            footNote.setSpacingBefore(10f);
            doc.add(footNote);

            doc.close();
            return out.toByteArray();
        } catch (Exception e) {
            throw new IllegalStateException("病历 PDF 生成失败：" + e.getMessage(), e);
        }
    }

    private void addInfoCell(PdfPTable table, BaseFont bf, String text) {
        PdfPCell cell = new PdfPCell(new Phrase(text, new Font(bf, 9.2f, Font.NORMAL, Color.BLACK)));
        cell.setBorder(Rectangle.NO_BORDER);
        cell.setPadding(4f);
        table.addCell(cell);
    }

    private void addField(Document doc, BaseFont bf, String label, Object value) throws Exception {
        Font labelFont = new Font(bf, 9.2f, Font.NORMAL, new Color(105, 105, 105));
        Font valueFont = new Font(bf, 11f, Font.NORMAL, Color.BLACK);
        Paragraph lp = new Paragraph(label, labelFont);
        lp.setSpacingBefore(7f);
        lp.setSpacingAfter(1f);
        doc.add(lp);
        String v = value == null ? "" : String.valueOf(value).trim();
        if (v.isEmpty()) {
            v = "—";
        }
        String[] lines = v.split("\\r?\\n", -1);
        for (String line : lines) {
            Paragraph p = new Paragraph(line.isEmpty() ? " " : line, valueFont);
            p.setLeading(16f);
            p.setSpacingBefore(0f);
            p.setSpacingAfter(0f);
            doc.add(p);
        }
    }

    private BaseFont font() {
        if (cjkFont != null) {
            return cjkFont;
        }
        synchronized (this) {
            if (cjkFont != null) {
                return cjkFont;
            }
            List<String> candidates = new ArrayList<>();
            if (fontPath != null && !fontPath.isBlank()) {
                candidates.add(fontPath);
            }
            candidates.add("/System/Library/Fonts/Supplemental/Arial Unicode.ttf");
            candidates.add("/Library/Fonts/Arial Unicode.ttf");
            candidates.add("/usr/share/fonts/truetype/droid/DroidSansFallbackFull.ttf");
            candidates.add("/usr/share/fonts/truetype/droid/DroidSansFallback.ttf");
            candidates.add("/usr/share/fonts/google-droid-sans/DroidSansFallbackFull.ttf");
            candidates.add("/usr/share/fonts/truetype/wqy/wqy-microhei.ttf");
            candidates.add("/usr/share/fonts/truetype/wqy/wqy-zenhei.ttf");
            candidates.add("C:/Windows/Fonts/simhei.ttf");
            for (String path : candidates) {
                try {
                    if (path == null || path.isBlank()) {
                        continue;
                    }
                    File f = new File(path);
                    if (!f.isFile()) {
                        continue;
                    }
                    BaseFont bf = BaseFont.createFont(f.getAbsolutePath(), BaseFont.IDENTITY_H, BaseFont.EMBEDDED);
                    cjkFont = bf;
                    return bf;
                } catch (Exception ignored) {
                    /* 尝试下一个候选字体 */
                }
            }
            throw new IllegalStateException("未找到可嵌入的中文字体，请配置 APP_PDF_FONT 指向 TTF 文件");
        }
    }

    private static String maskPhone(String phone) {
        if (phone == null) {
            return "";
        }
        String s = phone.trim();
        if (s.length() < 7) {
            return s;
        }
        return s.substring(0, 3) + "****" + s.substring(s.length() - 4);
    }

    private static String genderText(int g) {
        return g == 1 ? "男" : (g == 2 ? "女" : "未知");
    }

    private static String formatTime(String value) {
        if (value == null || value.isBlank()) {
            return "";
        }
        try {
            return OffsetDateTime.parse(value).format(DT);
        } catch (Exception e) {
            String s = value.trim();
            int idx = s.indexOf('T');
            if (idx > 0) {
                String d = s.substring(0, idx);
                String t = s.substring(idx + 1);
                if (t.length() >= 5) {
                    return d + " " + t.substring(0, 5);
                }
            }
            return s.length() > 19 ? s.substring(0, 19) : s;
        }
    }

    private static String safe(String s) {
        return s == null || s.isBlank() ? "—" : s;
    }

    private static String str(Object o) {
        return o == null ? "" : String.valueOf(o);
    }

    private static Map<String, Object> asMap(Object o) {
        if (o instanceof Map<?, ?> m) {
            Map<String, Object> out = new java.util.LinkedHashMap<>();
            m.forEach((k, v) -> out.put(String.valueOf(k), v));
            return out;
        }
        return new java.util.LinkedHashMap<>();
    }

    private static final class FooterEvent extends PdfPageEventHelper {
        private final BaseFont bf;
        private final String caseNo;
        private final String generatedAt;

        private FooterEvent(BaseFont bf, String caseNo, String generatedAt) {
            this.bf = bf;
            this.caseNo = caseNo;
            this.generatedAt = generatedAt;
        }

        @Override
        public void onEndPage(PdfWriter writer, Document document) {
            try {
                PdfContentByte cb = writer.getDirectContent();
                Font f = new Font(bf, 8f, Font.NORMAL, new Color(130, 130, 130));
                Phrase phrase = new Phrase("病例号：" + caseNo
                        + "    生成时间：" + generatedAt
                        + "    第 " + writer.getPageNumber() + " 页", f);
                ColumnText.showTextAligned(cb, Element.ALIGN_CENTER, phrase,
                        (document.left() + document.right()) / 2f, 28f, 0f);
            } catch (Exception ignored) {
                /* 页脚失败不影响正文 */
            }
        }
    }
}
