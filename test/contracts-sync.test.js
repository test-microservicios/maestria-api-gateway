// Test: the local contracts/ directory in maestria-api-gateway must
// be a byte-equal copy of the corresponding .proto files from
// maestria-grpc-contracts. This is a defensive gate against the local
// copy silently drifting from the source of truth.
//
// Note on the missing-source branch: per-service CI runs without the
// maestria-grpc-contracts sibling checked out, so the canonical
// source is intentionally not present in that environment. The test
// therefore skips the byte-equal assertion in that case but emits a
// visible warning so the skip is never silent. Run this test in an
// environment where ../maestria-grpc-contracts is available to
// actually enforce drift detection.

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const GRPC_CONTRACTS = path.resolve(ROOT, '..', 'maestria-grpc-contracts');

const PROTO_FILES = [
  'user.proto',
  'catalog.proto',
  'media.proto',
  'enrollment.proto',
  'sales.proto',
];

describe('maestria-api-gateway contracts/ sync with maestria-grpc-contracts', () => {
  for (const proto of PROTO_FILES) {
    it(`the local contracts/${proto} is a byte-equal copy of the source`, () => {
      const localPath = path.join(ROOT, 'contracts', proto);
      const sourcePath = path.join(GRPC_CONTRACTS, proto);

      if (!fs.existsSync(sourcePath)) {
        // eslint-disable-next-line no-console
        console.warn(
          `[contracts-sync] canonical source not found at ${sourcePath} — skipping drift check. ` +
            'Run with ../maestria-grpc-contracts present to enforce sync.',
        );
        return;
      }

      const local = fs.readFileSync(localPath, 'utf8');
      const source = fs.readFileSync(sourcePath, 'utf8');
      expect(local).toBe(source);
    });
  }

  it('the local contracts/index.ts is a byte-equal copy of the source', () => {
    const localPath = path.join(ROOT, 'contracts', 'index.ts');
    const sourcePath = path.join(GRPC_CONTRACTS, 'index.ts');

    if (!fs.existsSync(sourcePath)) {
      // eslint-disable-next-line no-console
      console.warn(
        `[contracts-sync] canonical source not found at ${sourcePath} — skipping drift check. ` +
          'Run with ../maestria-grpc-contracts present to enforce sync.',
      );
      return;
    }

    const local = fs.readFileSync(localPath, 'utf8');
    const source = fs.readFileSync(sourcePath, 'utf8');
    expect(local).toBe(source);
  });
});
