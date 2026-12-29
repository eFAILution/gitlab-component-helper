import * as assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';

suite('mocha config', () => {
  const NAMES = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE'];

  teardown(() => NAMES.forEach((name) => delete process.env[name]));

  test("drops git's hook variables, so tests with their own repos can't write to this one", () => {
    const configPath = join(__dirname, '..', '..', '.mocharc.cjs');
    const load = createRequire(__filename);
    NAMES.forEach((name) => { process.env[name] = join(__dirname, 'not-a-repo'); });

    delete load.cache[load.resolve(configPath)];
    load(configPath);

    assert.deepStrictEqual(NAMES.filter((name) => name in process.env), []);
  });
});
