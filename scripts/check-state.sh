#!/usr/bin/env bash
# SPDX-License-Identifier: MPL-2.0
# Use the same estate STATE profile locally and in OpenSSF CI.
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
revision=00c2d8b5aacd00ea496bffc1b7fdd914f55cf0ec
validator="$tmp/deed_lint.mjs"
curl -fsSL --proto '=https' --proto-redir '=https' \
  "https://raw.githubusercontent.com/metadatastician/standards/$revision/1-formats/deed/tools/deed_lint.js" \
  -o "$validator"
echo "c4bb7b7f529f46e5963f2e366944b59290e0c44dee09ec37685cb3659ea2d462  $validator" | sha256sum -c --status
node --input-type=module - "$validator" .machine_readable/descriptiles/STATE.deed <<'JS'
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const [validator, file] = process.argv.slice(2);
const {checkState} = await import(pathToFileURL(validator));
const result = checkState(readFileSync(file, 'utf8'), file);
if (!result) throw new Error(file + ' must be a STATE descriptile');
for (const warning of result.warnings) console.warn(warning);
console.log(file + ': ' + result.phase + ', maturity ' + result.maturity);
JS
