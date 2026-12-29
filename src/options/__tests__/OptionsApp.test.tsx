import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import OptionsApp from '../OptionsApp';

// OptionsApp loads settings from StorageService (backed by chrome.storage).
// With storage empty it falls back to defaults (provider 'openai'), so the
// API Keys tab renders the three provider key fields.
describe('OptionsApp', () => {
  beforeEach(() => {
    (chrome.storage.sync.get as jest.Mock).mockResolvedValue({});
    (chrome.storage.sync.set as jest.Mock).mockResolvedValue(undefined);
    (chrome.storage.local.get as jest.Mock).mockResolvedValue({});
    (chrome.storage.local.set as jest.Mock).mockResolvedValue(undefined);
  });

  it('renders the API Keys tab with masked key inputs by default', async () => {
    render(<OptionsApp />);

    // Wait for async settings load to populate the form.
    const openaiField = await screen.findByLabelText(/OpenAI API Key/i);
    expect(openaiField).toBeInTheDocument();
    // Keys are password-masked until explicitly revealed.
    expect(openaiField).toHaveAttribute('type', 'password');

    expect(screen.getByLabelText(/Anthropic API Key/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Google Gemini API Key/i)).toBeInTheDocument();
  });

  it('reveals the OpenAI key when the visibility toggle is clicked', async () => {
    render(<OptionsApp />);
    const openaiField = await screen.findByLabelText(/OpenAI API Key/i);
    expect(openaiField).toHaveAttribute('type', 'password');

    // The show/hide toggle sits in the field's input adornment.
    const group = openaiField.closest('.MuiFormControl-root') as HTMLElement;
    const toggle = within(group).getByRole('button');
    fireEvent.click(toggle);

    await waitFor(() => expect(openaiField).toHaveAttribute('type', 'text'));
  });

  it('shows an honest at-rest encryption notice (not an over-promise)', async () => {
    render(<OptionsApp />);
    await screen.findByLabelText(/OpenAI API Key/i);
    // Copy should describe at-rest obfuscation, not claim absolute security.
    expect(screen.getByText(/encrypted at rest/i)).toBeInTheDocument();
    expect(screen.getByText(/not a defence against malware/i)).toBeInTheDocument();
  });

  it('wires tab panels with accessible roles', async () => {
    render(<OptionsApp />);
    await screen.findByLabelText(/OpenAI API Key/i);
    // The a11y wiring added in the hardening pass exposes tab/tabpanel roles.
    expect(screen.getByRole('tablist', { name: /settings sections/i })).toBeInTheDocument();
    expect(screen.getAllByRole('tab').length).toBeGreaterThanOrEqual(4);
  });
});
