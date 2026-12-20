import { decodeFileName } from './decode-file-name';

/** What Multer hands us for a UTF-8 name: the UTF-8 bytes read as latin1. */
const asMulterSends = (name: string) =>
  Buffer.from(name, 'utf8').toString('latin1');

describe('decodeFileName', () => {
  it('restores an Arabic name that arrived garbled', () => {
    expect(decodeFileName(asMulterSends('تسريب المياه.webp'))).toBe(
      'تسريب المياه.webp',
    );
  });

  it('restores accented latin names', () => {
    expect(decodeFileName(asMulterSends('café.png'))).toBe('café.png');
  });

  it('leaves a plain ASCII name alone', () => {
    expect(decodeFileName('photo-1.png')).toBe('photo-1.png');
  });

  it('leaves a name that is already proper unicode alone', () => {
    expect(decodeFileName('تسريب.png')).toBe('تسريب.png');
  });

  it('keeps a latin1 name whose bytes are not valid UTF-8', () => {
    expect(decodeFileName('caf\u00e9.png')).toBe('caf\u00e9.png');
  });
});
