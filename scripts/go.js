// npm convenience wrapper. Go users can run the same commands directly.
const { spawnSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const direct = '/snap/go/current/bin/go';
const go = process.env.GO_BINARY ||
  (spawnSync('go', ['version'], {stdio: 'ignore'}).status !== 0 && existsSync(direct) ? direct : 'go');
const result = spawnSync(go, process.argv.slice(2), {stdio:'inherit'});
if (result.error) console.error(result.error.message);
process.exitCode = result.status ?? 1;
