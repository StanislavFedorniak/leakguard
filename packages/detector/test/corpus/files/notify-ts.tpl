export async function notify(text: string): Promise<void> {
  await fetch('<<secret:slack-webhook:medium>>', {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
}
