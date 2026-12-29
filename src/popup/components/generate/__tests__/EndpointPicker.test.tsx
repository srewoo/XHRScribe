import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import EndpointPicker from '../EndpointPicker';
import { EndpointSummary } from '../endpoints';

const row = (path: string, host = 'api.a.com'): EndpointSummary => ({ signature: `GET ${path}`, method: 'GET', path, host, count: 1 });
const endpoints = [row('/one'), row('/two'), row('/feed', 'live.a.com')];

const setup = (excluded: string[] = []) => {
  const onChange = jest.fn();
  render(<EndpointPicker endpoints={endpoints} excluded={new Set(excluded)} onChange={onChange} disabled={false} />);
  return { onChange, last: () => [...onChange.mock.calls[0][0]] };
};

describe('EndpointPicker', () => {
  it('names a host only where it differs from the main one', () => {
    setup();
    expect(screen.getByText('/one')).toBeInTheDocument();
    expect(screen.getByText('live.a.com/feed')).toBeInTheDocument();
  });

  it('excludes and includes a single endpoint', () => {
    const { last } = setup(['GET /one']);
    expect(screen.getByText('2 of 3 endpoints')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /\/one/ }));
    expect(last()).toEqual([]);
  });

  it('clears everything from the header when all are selected', () => {
    const { last } = setup();
    fireEvent.click(screen.getByRole('checkbox', { name: '3 of 3 endpoints' }));
    expect(last()).toHaveLength(3);
  });
});
