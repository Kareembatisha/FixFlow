import { detectImageType } from './detect-image-type';

describe('detectImageType', () => {
  it('recognises a jpeg', () => {
    expect(detectImageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]))).toBe(
      'image/jpeg',
    );
  });

  it('recognises a png', () => {
    const png = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1,
    ]);

    expect(detectImageType(png)).toBe('image/png');
  });

  it('recognises a webp', () => {
    const webp = Buffer.concat([
      Buffer.from('RIFF'),
      Buffer.from([0x10, 0, 0, 0]),
      Buffer.from('WEBP'),
    ]);

    expect(detectImageType(webp)).toBe('image/webp');
  });

  it.each([
    ['a pdf', Buffer.from('%PDF-1.4')],
    ['plain text', Buffer.from('hello world, not an image')],
    ['a riff file that is not webp (wav)', Buffer.from('RIFF\0\0\0\0WAVEfmt ')],
    ['an empty file', Buffer.alloc(0)],
    ['a file shorter than any signature', Buffer.from([0xff, 0xd8])],
  ])('rejects %s', (_name, buffer) => {
    expect(detectImageType(buffer)).toBeNull();
  });
});
