const API_KEY = '<<secret:alnum32:medium>>';

export async function request(path: string, token: string): Promise<Response> {
  const headers = new Headers({ 'x-api-key': API_KEY });
  headers.set('Authorization', `Bearer ${token}`);
  return fetch(`/api${path}`, { headers });
}
