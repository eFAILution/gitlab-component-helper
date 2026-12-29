// @mocha
/**
 * The stable release-it config: the changelog heading has to use the version our own plugin picks.
 */

import * as assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

suite('.release-it.json', () => {
  test('lets the changelog use the released version, not its own guess (#464)', () => {
    const config = JSON.parse(readFileSync(join(__dirname, '../../.release-it.json'), 'utf8'));
    // When false, a fixes-only beta released as 0.26.0 got a changelog headed 0.25.9.
    assert.equal(config.plugins['@release-it/conventional-changelog'].ignoreRecommendedBump, true);
  });
});
