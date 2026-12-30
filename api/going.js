import { handleGoing } from '../lib/going.js';
import { originalPath } from '../lib/share.js';

const handle = (req) => handleGoing(req, undefined, originalPath(req));

export { handle as GET, handle as POST, handle as DELETE };
