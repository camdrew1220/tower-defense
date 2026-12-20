// Entry point so that `node --test tests/` works on every Node version:
// Node resolves the folder to this file, which loads each *.test.js beside it.
const fs = require("node:fs");
const path = require("node:path");
fs.readdirSync(__dirname)
  .filter((f) => f.endsWith(".test.js"))
  .sort()
  .forEach((f) => require(path.join(__dirname, f)));
