// @nestjs/typeorm is ESM-only and its typeorm-compat.js uses `import.meta`, which Jest (CommonJS)
// cannot run. This is the same lookup written for CommonJS: it only reads two optional exports.
const typeorm = require('typeorm');

exports.Connection = typeorm.Connection;
exports.AbstractRepository = typeorm.AbstractRepository;
