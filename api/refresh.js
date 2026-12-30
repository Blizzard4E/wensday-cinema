import { fromEnv, refresh } from '../lib/answer.js';

// Vercel calls this every morning (see vercel.json), so times are ready before anyone visits.
// Calling it more often is harmless: it does nothing while the saved times are fresh.
export async function GET() {
  try {
    return Response.json({ result: await refresh(fromEnv()) }, { headers: { 'cache-control': 'no-store' } });
  } catch (err) {
    console.error('[refresh]', err.message);
    return Response.json({ result: 'failed' }, { status: 502, headers: { 'cache-control': 'no-store' } });
  }
}
