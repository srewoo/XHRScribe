import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { defaultSettings } from '../defaultSettings';
import AdvancedSection from '../sections/AdvancedSection';
import PrivacySection from '../sections/PrivacySection';

describe('settings sections', () => {
  it('explains an invalid masking pattern at the field and does not save it', () => {
    const onChange = jest.fn();
    render(<PrivacySection settings={defaultSettings()} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Regular expression'), { target: { value: '([' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByText(/Invalid regular expression/)).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Regular expression'), { target: { value: 'CUST-\\d+' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(onChange.mock.calls[0][0].dataMasking.customPatterns).toContain('CUST-\\d+');
  });

  it('saves a cost limit and rejects a negative one', () => {
    const onChange = jest.fn();
    render(<AdvancedSection settings={defaultSettings()} onChange={onChange} onReset={jest.fn()} onClearData={jest.fn()} />);
    const field = screen.getByLabelText(/Ask before spending/);
    fireEvent.change(field, { target: { value: '-1' } });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText(/Enter 0 or more/)).toBeInTheDocument();
    fireEvent.change(field, { target: { value: '2.5' } });
    expect(onChange.mock.calls[0][0].advanced.maxGenerationCost).toBe(2.5);
  });
});
