import fs from 'node:fs';
import path from 'node:path';

function main() {
  const sourceCandidates = [
    path.join(process.cwd(), 'bot', 'PREDICTED.json'),
    path.join(process.cwd(), 'PREDICTED.json')
  ];

  let sourcePath = '';
  for (const p of sourceCandidates) {
    if (fs.existsSync(p)) {
      sourcePath = p;
      break;
    }
  }

  if (!sourcePath) {
    console.error('Error: PREDICTED.json source file is missing from both bot/ and root directories.');
    process.exit(1);
  }

  const outputDir = path.join(process.cwd(), 'output');
  try {
    fs.mkdirSync(outputDir, { recursive: true });
  } catch (err: any) {
    console.error(`Error: Failed to create output directory "${outputDir}": ${err?.message || err}`);
    process.exit(1);
  }

  const outputPath = path.join(outputDir, 'PREDICTED.json');

  try {
    const rawData = fs.readFileSync(sourcePath);
    fs.writeFileSync(outputPath, rawData);

    const parsed = JSON.parse(rawData.toString('utf8'));
    const handle = parsed.handle || 'unknown';
    const orderId = parsed.order?.id || parsed.receipt?.order_id || 'unknown';

    console.log(`Successfully copied PREDICTED.json | Handle: ${handle} | Order ID: ${orderId}`);
    process.exit(0);
  } catch (err: any) {
    console.error(`Error: Failed to process PREDICTED.json: ${err.message}`);
    process.exit(1);
  }
}

main();
