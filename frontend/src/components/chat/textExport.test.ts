import { expect, it } from 'vitest';
import { textExport } from './textExport';

it('preserves Unicode, speaker order and line breaks', () => {
  expect(textExport('Chat', [
    { role: 'user', content: 'नमस्कार' },
    { role: 'assistant', content: 'Hello\n  world' },
  ])).toBe('Chat\n\nUser:\nनमस्कार\n\nbhaiAI:\nHello\n  world\n');
});

it('includes only the file name for an attachment-only message', () => {
  expect(textExport('Photo', [{
    role: 'user', content: '',
    attachments: [{ id: '1', name: 'a.png', mime_type: 'image/png', size_bytes: 42,
      kind: 'image', url: '/private/a.png' }],
  }])).toBe('Photo\n\nUser:\nAttachment: a.png\n');
});
