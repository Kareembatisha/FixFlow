/**
 * Multer reads the file name from the multipart header as latin1, so a name sent as UTF-8
 * (an Arabic photo name, for example) arrives garbled. Re-reading its bytes as UTF-8 fixes it.
 * A name that is already proper unicode, or is not valid UTF-8 underneath, is returned as is.
 */
export function decodeFileName(name: string): string {
  if ([...name].some((char) => char.charCodeAt(0) > 0xff)) {
    return name;
  }

  const decoded = Buffer.from(name, 'latin1').toString('utf8');

  return decoded.includes('\uFFFD') ? name : decoded;
}
