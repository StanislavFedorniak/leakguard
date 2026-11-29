import request from 'supertest';

const token = '<<secret:jwt:low>>';

describe('auth', () => {
  it('rejects a wrong password', async () => {
    await request(app).post('/login').send({ email: 'a@example.com', password: 'Passw0rd!' }).expect(401);
  });

  it('accepts a valid token', async () => {
    await request(app).get('/me').set('Authorization', `Bearer ${token}`).expect(200);
  });
});
