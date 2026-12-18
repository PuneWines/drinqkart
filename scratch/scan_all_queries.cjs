const fs = require('fs');
const path = require('path');
const { jsPDF } = require('jspdf');
const { autoTable } = require('jspdf-autotable');

const srcDir = path.join(process.cwd(), 'src');
const results = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else if (/\.(js|jsx|ts|tsx)$/.test(entry.name)) {
      const content = fs.readFileSync(full, 'utf8');
      const rel = path.relative(srcDir, full).replace(/\\/g, '/');
      const pageName = entry.name.replace(/\.(js|jsx|ts|tsx)$/, '');

      // Match supabase.from('table')...
      const fromRegex = /supabase\s*\.from\(\s*['"`]([^'"`]+)['"`]\s*\)\s*([\s\S]{0,160})/g;
      let m;
      while ((m = fromRegex.exec(content)) !== null) {
        const table = m[1];
        const tail = m[2].replace(/\s+/g, ' ').trim();
        let op = 'SELECT';
        if (/\.insert\(/i.test(tail)) op = 'INSERT';
        else if (/\.upsert\(/i.test(tail)) op = 'UPSERT';
        else if (/\.update\(/i.test(tail)) op = 'UPDATE';
        else if (/\.delete\(/i.test(tail)) op = 'DELETE';

        const snippet = `supabase.from('${table}')${tail.slice(0, 90)}`;
        results.push([pageName, rel, table, op, snippet]);
      }

      // Match supabase.rpc('fn')
      const rpcRegex = /supabase\s*\.rpc\(\s*['"`]([^'"`]+)['"`]/g;
      while ((m = rpcRegex.exec(content)) !== null) {
        results.push([pageName, rel, m[1], 'RPC', `supabase.rpc('${m[1]}')`]);
      }
    }
  }
}

walk(srcDir);

const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
doc.setFontSize(16);
doc.text('Drinqkart - System-Wide Supabase Query Report', 40, 36);
doc.setFontSize(9);
doc.setTextColor(100);
doc.text(`Total Queries Found: ${results.length} | Generated: 2026-12-18`, 40, 52);

autoTable(doc, {
  startY: 66,
  head: [['Page / Module', 'File Path', 'Table / RPC', 'Op', 'Query Snippet']],
  body: results,
  styles: { fontSize: 7, cellPadding: 3, overflow: 'linebreak' },
  headStyles: { fillColor: [79, 70, 229] },
  columnStyles: {
    0: { cellWidth: 95 },
    1: { cellWidth: 165 },
    2: { cellWidth: 105 },
    3: { cellWidth: 45 },
    4: { cellWidth: 340, font: 'courier', fontSize: 6.5 }
  }
});

doc.save('All_Systems_Queries_Report.pdf');
console.log(`Generated All_Systems_Queries_Report.pdf with ${results.length} queries`);
