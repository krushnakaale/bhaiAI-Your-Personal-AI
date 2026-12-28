import type { MessageNode } from '@/types/bhaiai';

export function textExport(
  title: string,
  messages: Pick<MessageNode, 'role' | 'content' | 'attachments'>[],
) {
  const sections = messages.map(({ role, content, attachments }) =>
    [
      role === 'user' ? 'User:' : 'bhaiAI:',
      content,
      ...(attachments ?? []).map(file => `Attachment: ${file.name}`),
    ].filter(Boolean).join('\n'),
  );
  return [title, ...sections].join('\n\n') + '\n';
}
