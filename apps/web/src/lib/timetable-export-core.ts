export interface TimetableExportRow {
  sr: number;
  date: string;
  day: string;
  time: string;
  subject: string;
}

export interface TimetableExportDoc {
  college: string;
  subtitle: string;
  program: string;
  semester: string;
  branch: string;
  session: string;
  hod: string;
  rows: TimetableExportRow[];
}

export async function buildTimetablePdfBytes(
  doc: TimetableExportDoc,
): Promise<ArrayBuffer> {
  const [{ jsPDF }, autoTableModule] = await Promise.all([
    import(/* @vite-ignore */ "https://esm.sh/jspdf@4.2.1"),
    import(/* @vite-ignore */ "https://esm.sh/jspdf-autotable@5.0.9"),
  ]);
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = pdf.internal.pageSize.getWidth();

  pdf.setFont("times", "bold");
  pdf.setFontSize(21);
  pdf.text(doc.college.toUpperCase(), pageWidth / 2, 19, { align: "center" });
  pdf.setFontSize(15.75);
  pdf.text(doc.subtitle.toUpperCase(), pageWidth / 2, 29, { align: "center" });
  pdf.setLineWidth(0.6);
  pdf.line(16, 34, pageWidth - 16, 34);

  type PdfDoc = typeof pdf;
  type AutoTableResult = { finalY?: number } | undefined;
  const autoTable = (
    autoTableModule as unknown as {
      default: (
        doc: PdfDoc,
        options: Record<string, unknown>,
      ) => AutoTableResult;
    }
  ).default;

  const infoRows = [
    ["Program:", doc.program, "Semester:", doc.semester],
    ["Branch:", doc.branch, "Session:", doc.session],
  ];
  const infoWidths = [28, 61, 28, 61];
  const infoX = [16, 44, 105, 133];
  const infoPadX = 3;
  const infoPadY = 3;
  const infoLineHeight = 5;
  let infoY = 39;
  pdf.setFont("times", "normal");
  pdf.setFontSize(11.5);
  pdf.setTextColor(0, 0, 0);
  pdf.setDrawColor(0, 0, 0);
  pdf.setLineWidth(0.35);
  for (const row of infoRows) {
    const wrapped = row.map((value, index) =>
      pdf.splitTextToSize(
        String(value),
        (infoWidths[index] ?? 28) - infoPadX * 2,
      ),
    );
    const lineCount = Math.max(1, ...wrapped.map((lines) => lines.length));
    const rowHeight = Math.max(9, lineCount * infoLineHeight + infoPadY * 2);
    row.forEach((_, index) => {
      const x = infoX[index] ?? 16;
      const width = infoWidths[index] ?? 28;
      const lines = wrapped[index] ?? [];
      pdf.rect(x, infoY, width, rowHeight);
      pdf.setFont("times", index % 2 === 0 ? "bold" : "normal");
      lines.forEach((line: string, lineIndex: number) => {
        pdf.text(
          line,
          x + infoPadX,
          infoY + infoPadY + 4 + lineIndex * infoLineHeight,
        );
      });
    });
    infoY += rowHeight;
  }

  const result = autoTable(pdf, {
    startY: infoY + 6,
    head: [["Sr. No.", "Date", "Day", "Time", "Subject"]],
    body: doc.rows.map((r) => [String(r.sr), r.date, r.day, r.time, r.subject]),
    theme: "grid",
    styles: {
      font: "times",
      fontSize: 11,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.35,
      cellPadding: 3,
      valign: "middle",
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontStyle: "bold",
      halign: "center",
      lineColor: [0, 0, 0],
      lineWidth: 0.45,
    },
    columnStyles: {
      0: { halign: "center", cellWidth: 16 },
      1: { halign: "center", cellWidth: 26 },
      2: { halign: "center", cellWidth: 26 },
      3: { halign: "center", cellWidth: 50 },
      4: { halign: "left", cellWidth: "auto" },
    },
    margin: { left: 16, right: 16 },
  });

  const finalY =
    result?.finalY ??
    (pdf as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable
      ?.finalY ??
    120;
  if (doc.hod.trim()) {
    const signatureWidth = 72;
    const signatureRight = pageWidth - 16;
    const signatureLeft = signatureRight - signatureWidth;
    const signatureLineY = finalY + 24;
    pdf.setLineWidth(0.5);
    pdf.line(signatureLeft, signatureLineY, signatureRight, signatureLineY);
    pdf.setFont("times", "bold");
    pdf.setFontSize(12);
    pdf.text(
      doc.hod.trim(),
      (signatureLeft + signatureRight) / 2,
      signatureLineY + 7,
      {
        align: "center",
      },
    );
  }
  return pdf.output("arraybuffer");
}

export async function buildTimetableDocxBytes(
  doc: TimetableExportDoc,
): Promise<ArrayBuffer> {
  const {
    AlignmentType,
    BorderStyle,
    Document,
    Packer,
    Paragraph,
    Table,
    TableCell,
    TableLayoutType,
    TableRow,
    TextRun,
    VerticalAlign,
    WidthType,
  } = await import(/* @vite-ignore */ "https://esm.sh/docx@8.5.0");

  const borderSolid = {
    top: { style: BorderStyle.SINGLE, size: 6, color: "000000" },
    bottom: { style: BorderStyle.SINGLE, size: 6, color: "000000" },
    left: { style: BorderStyle.SINGLE, size: 6, color: "000000" },
    right: { style: BorderStyle.SINGLE, size: 6, color: "000000" },
  };
  type Align = (typeof AlignmentType)[keyof typeof AlignmentType];

  function makeCell(
    text: string,
    bold: boolean,
    align: Align,
    width: number,
    widthType: (typeof WidthType)[keyof typeof WidthType] = WidthType.PERCENTAGE,
  ) {
    return new TableCell({
      width: { size: width, type: widthType },
      borders: borderSolid,
      verticalAlign: VerticalAlign.CENTER,
      margins: { top: 120, bottom: 120, left: 140, right: 140 },
      children: [
        new Paragraph({
          alignment: align,
          children: [
            new TextRun({
              text: String(text ?? ""),
              bold,
              font: "Times New Roman",
              size: 24,
            }),
          ],
        }),
      ],
    });
  }

  const left: Align = AlignmentType.LEFT;
  const center: Align = AlignmentType.CENTER;
  const tableRows = [
    new TableRow({
      tableHeader: true,
      children: [
        makeCell("Sr. No.", true, center, 800, WidthType.DXA),
        makeCell("Date", true, center, 1450, WidthType.DXA),
        makeCell("Day", true, center, 1350, WidthType.DXA),
        makeCell("Time", true, center, 2600, WidthType.DXA),
        makeCell("Subject", true, center, 3906, WidthType.DXA),
      ],
    }),
  ];
  for (const r of doc.rows) {
    tableRows.push(
      new TableRow({
        children: [
          makeCell(String(r.sr), false, center, 800, WidthType.DXA),
          makeCell(r.date, false, center, 1450, WidthType.DXA),
          makeCell(r.day, false, center, 1350, WidthType.DXA),
          makeCell(r.time, false, center, 2600, WidthType.DXA),
          makeCell(r.subject, false, left, 3906, WidthType.DXA),
        ],
      }),
    );
  }

  const document = new Document({
    sections: [
      {
        properties: {
          page: { margin: { top: 1000, right: 900, bottom: 1000, left: 900 } },
        },
        children: [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 100 },
            children: [
              new TextRun({
                text: doc.college.toUpperCase(),
                bold: true,
                font: "Times New Roman",
                size: 42,
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 60 },
            border: {
              bottom: {
                style: BorderStyle.SINGLE,
                size: 12,
                color: "000000",
                space: 1,
              },
            },
            children: [
              new TextRun({
                text: doc.subtitle.toUpperCase(),
                bold: true,
                font: "Times New Roman",
                size: 32,
              }),
            ],
          }),
          new Table({
            alignment: AlignmentType.LEFT,
            layout: TableLayoutType.FIXED,
            width: { size: 10106, type: WidthType.DXA },
            columnWidths: [1700, 3353, 1700, 3353],
            rows: [
              new TableRow({
                children: [
                  makeCell("Program:", true, left, 1700, WidthType.DXA),
                  makeCell(doc.program, false, left, 3353, WidthType.DXA),
                  makeCell("Semester:", true, left, 1700, WidthType.DXA),
                  makeCell(doc.semester, false, left, 3353, WidthType.DXA),
                ],
              }),
              new TableRow({
                children: [
                  makeCell("Branch:", true, left, 1700, WidthType.DXA),
                  makeCell(doc.branch, false, left, 3353, WidthType.DXA),
                  makeCell("Session:", true, left, 1700, WidthType.DXA),
                  makeCell(doc.session, false, left, 3353, WidthType.DXA),
                ],
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 120 },
            children: [],
          }),
          new Table({
            alignment: AlignmentType.LEFT,
            layout: TableLayoutType.FIXED,
            width: { size: 10106, type: WidthType.DXA },
            columnWidths: [800, 1450, 1350, 2600, 3906],
            rows: tableRows,
          }),
          ...(doc.hod.trim()
            ? [
                new Paragraph({
                  indent: { left: 6571 },
                  spacing: { before: 700, after: 0 },
                  border: {
                    bottom: {
                      style: BorderStyle.SINGLE,
                      size: 6,
                      color: "000000",
                      space: 1,
                    },
                  },
                  children: [new TextRun({ text: " ", size: 24 })],
                }),
                new Paragraph({
                  alignment: center,
                  indent: { left: 6571 },
                  spacing: { before: 80 },
                  children: [
                    new TextRun({
                      text: doc.hod.trim(),
                      bold: true,
                      font: "Times New Roman",
                      size: 24,
                    }),
                  ],
                }),
              ]
            : []),
        ],
      },
    ],
  });

  const blob = await Packer.toBlob(document);
  return blob.arrayBuffer();
}
