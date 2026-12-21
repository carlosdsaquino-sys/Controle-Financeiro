import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import DatePicker from './DatePicker';
import { dayAriaLabel, getTodayISO } from './datePickerUtils';

describe('DatePicker', () => {
  it('exibe dd/mm/aaaa e abre um calendário personalizado', async () => {
    const user = userEvent.setup();
    render(
      <DatePicker
        aria-label="Data da despesa"
        value="2026-12-15"
        onChange={vi.fn()}
      />,
    );

    const trigger = screen.getByLabelText('Data da despesa');
    expect(within(trigger).getByText('15/12/2026')).toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await user.click(trigger);

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const dialog = await screen.findByRole('dialog', { name: 'Escolher Data da despesa' });
    expect(within(dialog).getByText('Dezembro de 2026')).toBeInTheDocument();
    expect(within(dialog).getAllByRole('button').length).toBeGreaterThan(28);
  });

  it('seleciona datas mantendo o formato yyyy-mm-dd enviado ao onChange', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<DatePicker aria-label="Vencimento" value="2026-12-15" onChange={onChange} />);

    await user.click(screen.getByLabelText('Vencimento'));
    const targetDate = new Date(2026, 11, 21);
    await user.click(await screen.findByRole('button', { name: dayAriaLabel(targetDate) }));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].target.value).toBe('2026-12-21');
  });

  it('navega entre meses e anos', async () => {
    const user = userEvent.setup();
    render(<DatePicker aria-label="Período" value="2026-12-15" onChange={vi.fn()} />);

    await user.click(screen.getByLabelText('Período'));
    await screen.findByRole('dialog');

    await user.click(screen.getByLabelText('Próximo mês'));
    expect(await screen.findByText('Janeiro de 2027')).toBeInTheDocument();

    await user.click(screen.getByLabelText('Próximo ano'));
    expect(await screen.findByText('Janeiro de 2028')).toBeInTheDocument();

    await user.click(screen.getByLabelText('Ano anterior'));
    expect(await screen.findByText('Janeiro de 2027')).toBeInTheDocument();
  });

  it('respeita limites mínimo e máximo', async () => {
    const user = userEvent.setup();
    render(
      <DatePicker
        aria-label="Período"
        value="2026-12-15"
        min="2026-12-10"
        max="2026-12-20"
        onChange={vi.fn()}
      />,
    );

    await user.click(screen.getByLabelText('Período'));
    await screen.findByRole('dialog');

    const beforeMin = screen.getByRole('button', {
      name: dayAriaLabel(new Date(2026, 11, 9)),
    });
    const afterMax = screen.getByRole('button', {
      name: dayAriaLabel(new Date(2026, 11, 21)),
    });
    const allowed = screen.getByRole('button', {
      name: dayAriaLabel(new Date(2026, 11, 15)),
    });

    expect(beforeMin).toBeDisabled();
    expect(afterMax).toBeDisabled();
    expect(allowed).toBeEnabled();
  });

  it('permite limpar a data e ir para hoje', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<DatePicker aria-label="Pagamento" value="2026-12-15" onChange={onChange} />);

    await user.click(screen.getByLabelText('Pagamento'));
    await screen.findByRole('dialog');
    await user.click(screen.getByRole('button', { name: /^Limpar$/ }));

    expect(onChange.mock.calls[0][0].target.value).toBe('');

    onChange.mockClear();
    await user.click(screen.getByLabelText('Pagamento'));
    await user.click(await screen.findByRole('button', { name: 'Hoje' }));

    expect(onChange.mock.calls[0][0].target.value).toBe(getTodayISO());
  });

  it('navega com setas e fecha com Escape', async () => {
    const user = userEvent.setup();
    render(<DatePicker aria-label="Vencimento" value="2026-12-15" onChange={vi.fn()} />);

    await user.click(screen.getByLabelText('Vencimento'));
    const dialog = await screen.findByRole('dialog');
    fireEvent.keyDown(dialog, { key: 'ArrowRight' });

    await waitFor(() => {
      expect(document.activeElement).toHaveAttribute(
        'aria-label',
        dayAriaLabel(new Date(2026, 11, 16)),
      );
    });

    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(screen.getByLabelText('Vencimento')).toHaveFocus();
  });

  it('mantém o input nativo oculto para validação e compatibilidade', () => {
    render(
      <DatePicker
        id="paymentDate"
        name="paid_at"
        aria-label="Data do pagamento"
        value="2026-12-15"
        required
        min="2026-01-01"
        max="2026-12-31"
        onChange={vi.fn()}
      />,
    );

    const native = document.querySelector('input[type="date"]');
    expect(native).toHaveClass('sr-only');
    expect(native).toHaveAttribute('aria-hidden', 'true');
    expect(native).toHaveAttribute('name', 'paid_at');
    expect(native).toBeRequired();
    expect(native).toHaveAttribute('min', '2026-01-01');
    expect(native).toHaveAttribute('max', '2026-12-31');
    expect(native).toHaveValue('2026-12-15');
  });
});
