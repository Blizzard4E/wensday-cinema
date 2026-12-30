import { waitUntil } from '@vercel/functions';
import { answer, fromEnv } from '../lib/answer.js';

export function GET() {
  return answer(fromEnv(), waitUntil);
}
