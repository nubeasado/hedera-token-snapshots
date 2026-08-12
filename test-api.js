// Using native fetch in Node 20
import dotenv from 'dotenv';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
dotenv.config({ path: join(__dirname, '.env') });

const key = process.env.SAUCERSWAP_API_KEY;
const url = 'https://api.saucerswap.finance/tokens/daily';

async function test() {
  console.log('Testing URL:', url);
  console.log('Using Key:', key ? 'YES' : 'NO');
  try {
    const res = await fetch(url, {
      headers: { 'x-api-key': key }
    });
    console.log('Status:', res.status);
    const text = await res.text();
    console.log('Response (first 100 chars):', text.substring(0, 100));
  } catch (err) {
    console.error('Error:', err.message);
  }
}

test();
