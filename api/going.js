import { fromEnv } from '../lib/answer.js';
import { toListings } from '../lib/collect.js';
import { handleGoing } from '../lib/going.js';
import { originalPath } from '../lib/share.js';

const listings = async () => {
  const times = await fromEnv()?.load();
  return times && toListings(times);
};
const handle = (req) => handleGoing(req, { listings, path: originalPath(req) });

export { handle as GET, handle as POST, handle as DELETE };
