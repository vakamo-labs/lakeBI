import { describe, expect, it } from 'vitest';
import { sharedError, splitError } from '../src/engine/errors';

const CORS = "Could not access the table’s data files in object storage. The browser request was blocked — usually the storage bucket is missing a CORS configuration.\n\nDuckDB reported:\nIO Error: Full download failed for s3://b/metadata/v1.json";

describe('report errors', () => {
  it('splits headline, explanation and engine line', () => {
    const e = splitError(CORS);
    expect(e.headline).toBe('Could not access the table’s data files in object storage.');
    expect(e.raw).toBe('IO Error: Full download failed for s3://b/metadata/v1.json');
  });
  it('finds the cause most visuals share', () => {
    expect(sharedError([{ status: 'error', message: CORS }, { status: 'ready' } as never])).toBeNull();
    expect(sharedError([{ status: 'error', message: CORS }, { status: 'error', message: CORS }, { status: 'error', message: 'other' }])?.headline).toContain('object storage');
  });
});
