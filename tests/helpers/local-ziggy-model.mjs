import { loadZiggyModel } from '../../src/ziggy-model.js';
import { withLocalModelEnvironment } from './local-gow-model.mjs';

export function localZiggyModel() {
  return withLocalModelEnvironment(loadZiggyModel);
}
