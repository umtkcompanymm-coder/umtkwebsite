import { buildPdfFile } from './src/lib/pdf.js';

const baseOpts = {
  companyName: 'Test Co',
  title: 'Test Report',
  columns: [
    { header: 'Name', key: 'name', width: 50 },
    { header: 'Value', key: 'value', width: 50, align: 'right' }
  ],
  rows: [
    { name: 'Item 1', value: 100 },
    { name: 'Item 2', value: 200 }
  ]
};

async function run() {
  try {
    console.log('1. A4 Portrait...');
    const p1 = await buildPdfFile({ ...baseOpts, format: 'A4', landscape: false });
    console.log('OK:', p1);
    
    console.log('2. A4 Landscape...');
    const p2 = await buildPdfFile({ ...baseOpts, format: 'A4', landscape: true });
    console.log('OK:', p2);
    
    console.log('3. Legal Portrait...');
    const p3 = await buildPdfFile({ ...baseOpts, format: 'Legal' });
    console.log('OK:', p3);
    
    console.log('4. Legal Landscape...');
    const p4 = await buildPdfFile({ ...baseOpts, format: 'Legal', landscape: true });
    console.log('OK:', p4);
    
    console.log('Done!');
  } catch (e) {
    console.error('ERR', e);
  }
}

run();
