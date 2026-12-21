import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import Select from './Select';

const basicOptions = (
  <>
    <option value="">Todas as equipes</option>
    <option value="team-1">Operações</option>
    <option value="team-2">Financeiro</option>
  </>
);

describe('Select', () => {
  it('abre um listbox personalizado em vez do menu nativo', async () => {
    const user = userEvent.setup();
    render(
      <Select value="" onChange={vi.fn()} aria-label="Filtrar por equipe">
        {basicOptions}
      </Select>,
    );

    const trigger = screen.getByLabelText('Filtrar por equipe');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await user.click(trigger);

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const listbox = await screen.findByRole('listbox');
    expect(within(listbox).getAllByRole('option')).toHaveLength(3);
    expect(document.querySelector('select[aria-hidden="true"]')).toBeInTheDocument();
  });

  it('seleciona opções com o mouse e preserva o valor enviado ao onChange', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <Select value="" onChange={onChange} aria-label="Equipe">
        {basicOptions}
      </Select>,
    );

    await user.click(screen.getByLabelText('Equipe'));
    await user.click(await screen.findByRole('option', { name: 'Financeiro' }));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].target.value).toBe('team-2');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('navega com teclado e seleciona com Enter', async () => {
    render(
      <Select value="" onChange={vi.fn()} aria-label="Equipe">
        {basicOptions}
      </Select>,
    );

    const trigger = screen.getByLabelText('Equipe');
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });

    const listbox = await screen.findByRole('listbox');
    listbox.focus();
    fireEvent.keyDown(listbox, { key: 'ArrowDown' });
    fireEvent.keyDown(listbox, { key: 'Enter' });

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('fecha com Escape sem deixar o menu aberto', async () => {
    render(
      <Select value="" onChange={vi.fn()} aria-label="Equipe">
        {basicOptions}
      </Select>,
    );

    const trigger = screen.getByLabelText('Equipe');
    fireEvent.click(trigger);
    const listbox = await screen.findByRole('listbox');

    fireEvent.keyDown(listbox, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    });
    expect(trigger).toHaveFocus();
  });

  it('fecha ao clicar fora', async () => {
    const user = userEvent.setup();
    render(
      <Select value="" onChange={vi.fn()} aria-label="Equipe">
        {basicOptions}
      </Select>,
    );

    await user.click(screen.getByLabelText('Equipe'));
    await screen.findByRole('listbox');
    await user.click(document.body);

    await waitFor(() => {
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    });
  });

  it('permite limpar a seleção quando existe opção vazia', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <Select value="team-1" onChange={onChange} aria-label="Equipe">
        {basicOptions}
      </Select>,
    );

    expect(within(screen.getByLabelText('Equipe')).getByText('Operações')).toBeInTheDocument();
    await user.click(screen.getByLabelText('Limpar seleção'));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].target.value).toBe('');
  });

  it('pesquisa internamente quando há muitas opções', async () => {
    render(
      <Select value="" onChange={vi.fn()} aria-label="Dia do mês">
        {Array.from({ length: 31 }, (_, index) => index + 1).map((day) => (
          <option key={day} value={day}>
            Dia {day}
          </option>
        ))}
      </Select>,
    );

    fireEvent.click(screen.getByLabelText('Dia do mês'));
    fireEvent.change(screen.getByPlaceholderText('Pesquisar opção...'), {
      target: { value: 'Dia 12' },
    });

    const listbox = await screen.findByRole('listbox');
    expect(within(listbox).getAllByRole('option')).toHaveLength(1);
    expect(within(listbox).getByRole('option', { name: 'Dia 12' })).toBeInTheDocument();
  });

  it('respeita estados desabilitado e carregando', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <Select value="" onChange={vi.fn()} aria-label="Equipe" disabled>
        {basicOptions}
      </Select>,
    );

    expect(screen.getByLabelText('Equipe')).toBeDisabled();
    await user.click(screen.getByLabelText('Equipe'));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    rerender(
      <Select value="" onChange={vi.fn()} aria-label="Equipe" loading>
        {basicOptions}
      </Select>,
    );

    expect(screen.getByLabelText('Equipe')).toBeDisabled();
    expect(screen.getByLabelText('Equipe').querySelector('.animate-spin')).toBeInTheDocument();
  });
});
