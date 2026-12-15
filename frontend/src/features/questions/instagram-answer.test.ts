import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateAnswers } from '@/features/questions/validate';
import type { JsonformSchema } from '@/features/questions/types';

// The 2027 payload, the same file the server spec and Playwright use.
const payload = JSON.parse(
  readFileSync(resolve(__dirname, '../../../../tests/e2e/fixtures/jsonform.json'), 'utf8'),
) as { schema: JsonformSchema };

const errorFor = (handle: string) => validateAnswers(payload.schema, { instagram: handle }).instagram;

describe('team Instagram answer (2027 payload)', () => {
  it.each(['@6.packattack', '@sam.okafor', '@a.b.c', '@_cart_', '#chiditarod', `@${'a'.repeat(30)}`])(
    'accepts %s',
    (handle) => expect(errorFor(handle)).toBeUndefined(),
  );

  it.each(['.sam', '@.sam', '@sam.', '@sam..o', '@sam o', 'sam', `@${'a'.repeat(31)}`])(
    'rejects %s',
    (handle) => expect(errorFor(handle)).toBeTruthy(),
  );
});
