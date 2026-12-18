const { jsPDF } = require('jspdf');
const { autoTable } = require('jspdf-autotable');

const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });

doc.setFontSize(18);
doc.text('Drinqkart - Margin System Database Queries Documentation', 40, 40);
doc.setFontSize(10);
doc.setTextColor(100);
doc.text('Generated: 2026-12-18 | Pages: Margin Report & Master Margin', 40, 58);

const rows = [
  ['Margin Report', 'shop', 'SELECT', "supabase.from('shop').select('shop_name').order('shop_name')", 'Load all shops for Superadmin/HOD dropdown'],
  ['Margin Report', 'margin_master_ranges', 'SELECT', "supabase.from('margin_master_ranges').select('*').order('min_val')", 'Load configured margin ranges'],
  ['Margin Report', 'margin_master_config', 'SELECT', "supabase.from('margin_master_config').select('*').eq('id', 1).maybeSingle()", 'Check if range selection is locked'],
  ['Margin Report', 'margin_sheet', 'SELECT', "supabase.from('margin_sheet').select('*').order('id', { ascending: false })", 'Load uploaded sheets for filter dropdown'],
  ['Margin Report', 'margin_report_staging', 'SELECT', "supabase.from('margin_report_staging').select('*').order('id', { ascending: true })", 'Load temporary uploaded Excel rows'],
  ['Margin Report', 'margin_report_saved', 'SELECT', "supabase.from('margin_report_saved').select('*').order('saved_at', { ascending: false })", 'Load saved margin report rows'],
  ['Margin Report', 'margin_sheet', 'INSERT', "supabase.from('margin_sheet').insert({ sheet_name, shop_name, uploaded_by }).select().single()", 'Create sheet record on Excel upload'],
  ['Margin Report', 'margin_report_staging', 'INSERT', "supabase.from('margin_report_staging').insert(chunk)", 'Batch insert grouped Excel rows (500/chunk)'],
  ['Margin Report', 'margin_sheet', 'DELETE', "supabase.from('margin_sheet').delete().in('id', sheetIds)", 'Clear Sheet (cascades to staging/saved)'],
  ['Margin Report', 'margin_report_saved', 'INSERT', "supabase.from('margin_report_saved').insert(chunk)", 'Save filtered rows with Pending status'],
  ['Margin Report', 'margin_report_saved', 'UPDATE', "supabase.from('margin_report_saved').update({ status, status_updated_by, status_updated_at }).eq('id', rowId)", 'Update item status (Pending/Approved/Rejected)'],
  ['Master Margin', 'margin_master_ranges', 'SELECT', "supabase.from('margin_master_ranges').select('*').order('min_val', { ascending: true })", 'Load all margin ranges in Range Tab'],
  ['Master Margin', 'margin_master_config', 'SELECT', "supabase.from('margin_master_config').select('*').eq('id', 1).maybeSingle()", 'Load current lock/unlock state'],
  ['Master Margin', 'margin_master_config', 'UPSERT', "supabase.from('margin_master_config').upsert({ id: 1, ranges_locked, updated_by, updated_at })", 'Toggle Lock / Unlock for range selection'],
  ['Master Margin', 'margin_master_ranges', 'INSERT', "supabase.from('margin_master_ranges').insert({ label, min_val, max_val }).select().single()", 'Add new margin range'],
  ['Master Margin', 'margin_master_ranges', 'UPDATE', "supabase.from('margin_master_ranges').update({ label, min_val, max_val }).eq('id', id)", 'Edit existing margin range'],
  ['Master Margin', 'margin_master_ranges', 'UPDATE', "supabase.from('margin_master_ranges').update({ is_active }).in('id', ids)", 'Save Lock Range selection (active/inactive)'],
  ['Master Margin', 'margin_master_ranges', 'DELETE', "supabase.from('margin_master_ranges').delete().eq('id', id)", 'Delete a margin range'],
  ['Master Margin', 'margin_sheet', 'SELECT', "supabase.from('margin_sheet').select('*').order('id', { ascending: false })", 'Load all uploaded sheets in Master Sheet Tab'],
  ['Master Margin', 'margin_sheet', 'UPDATE', "supabase.from('margin_sheet').update({ sheet_name, shop_name }).eq('id', id)", 'Edit sheet name / shop name'],
  ['Master Margin', 'margin_sheet', 'DELETE', "supabase.from('margin_sheet').delete().eq('id', sheet.id)", 'Delete sheet (cascades to staging & saved)']
];

autoTable(doc, {
  startY: 75,
  head: [['Page Name', 'Table', 'Operation', 'Supabase Query', 'Purpose']],
  body: rows,
  styles: { fontSize: 8, cellPadding: 4, overflow: 'linebreak' },
  headStyles: { fillColor: [79, 70, 229] },
  columnStyles: {
    0: { cellWidth: 80 },
    1: { cellWidth: 110 },
    2: { cellWidth: 55 },
    3: { cellWidth: 320, font: 'courier', fontSize: 7.5 },
    4: { cellWidth: 180 }
  }
});

doc.save('Margin_System_Queries_Documentation.pdf');
console.log('PDF created successfully');
