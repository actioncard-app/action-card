import { jsPDF } from 'jspdf';

// Generate the fixture locally so a clean checkout needs no ignored test-docs PDFs.
export function digitalPdf(pages = 2) {
  const doc = new jsPDF({ unit: 'pt', format: [300, 380] });
  for (let i = 1; i <= pages; i++) {
    if (i > 1) doc.addPage();
    doc.setFontSize(10).text([
      'LetterScan sample invoice for electricity services',
      'Please pay the outstanding amount by 2098-07-20.',
      'Amount due: EUR 42.00',
      'Customer reference: TEST-0921',
      'Page ' + i,
    ], 20, 40);
  }
  return Buffer.from(doc.output('arraybuffer'));
}
