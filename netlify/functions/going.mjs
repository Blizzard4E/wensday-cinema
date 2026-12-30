import { handleGoing } from '../../lib/going.js';

export const config = { path: '/api/going/*' };

export default (req) => handleGoing(req);
