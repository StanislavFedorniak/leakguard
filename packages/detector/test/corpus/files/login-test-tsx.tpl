import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const fakeToken = '<<secret:jwt:low>>';

it('logs in', async () => {
  const user = userEvent.setup();
  render(<Login onToken={() => fakeToken} />);
  await user.type(screen.getByLabelText(/password/i), 'SuperSecret123!');
});
