import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminBootstrapCard from './AdminBootstrapCard';
import type { Profile } from '@/types';

const { refreshProfile, rpc } = vi.hoisted(() => ({
  refreshProfile: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock('@/context/auth', () => ({
  useAuth: () => ({ refreshProfile }),
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpc(...args),
  },
}));

const baseProfile: Profile = {
  id: 'u1',
  email: 'admin.teste@zuno.local',
  full_name: 'Admin',
  role: 'consulta',
  active: true,
  created_at: '2026-12-16T20:41:10Z',
  updated_at: '2026-12-16T20:41:10Z',
};

describe('AdminBootstrapCard', () => {
  beforeEach(() => {
    rpc.mockReset();
    refreshProfile.mockReset();
    rpc.mockResolvedValue({ data: false, error: null });
    refreshProfile.mockResolvedValue(undefined);
  });

  it('mostra confirmação apenas quando o banco confirma elegibilidade', async () => {
    rpc.mockResolvedValueOnce({ data: true, error: null });

    render(<AdminBootstrapCard profile={baseProfile} />);

    expect(
      await screen.findByRole('button', { name: /tornar-me administrador/i }),
    ).toBeInTheDocument();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('can_bootstrap_first_admin');
  });

  it('não oferece promoção quando usuário não é elegível', async () => {
    rpc.mockResolvedValueOnce({ data: false, error: null });

    render(<AdminBootstrapCard profile={{ ...baseProfile, id: 'u2' }} />);

    await waitFor(() => {
      expect(rpc).toHaveBeenCalledWith('can_bootstrap_first_admin');
    });
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /tornar-me administrador/i })).not.toBeInTheDocument();
    });
    expect(refreshProfile).toHaveBeenCalled();
  });

  it('promove somente após confirmação explícita e atualiza perfil', async () => {
    rpc
      .mockResolvedValueOnce({ data: true, error: null }) // can_bootstrap_first_admin
      .mockResolvedValueOnce({ data: null, error: null }); // promote_first_admin

    const user = userEvent.setup();
    render(<AdminBootstrapCard profile={baseProfile} />);

    const button = await screen.findByRole('button', { name: /tornar-me administrador/i });
    await user.click(button);

    await waitFor(() => {
      expect(rpc).toHaveBeenCalledWith('promote_first_admin');
    });
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(refreshProfile).toHaveBeenCalled();
  });

  it('trata erro esperado de admin já existente sem travar', async () => {
    rpc
      .mockResolvedValueOnce({ data: true, error: null })
      .mockResolvedValueOnce({ data: null, error: { message: 'Já existe um administrador neste sistema.' } });

    const user = userEvent.setup();
    render(<AdminBootstrapCard profile={baseProfile} />);

    const button = await screen.findByRole('button', { name: /tornar-me administrador/i });
    await user.click(button);

    await waitFor(() => {
      expect(refreshProfile).toHaveBeenCalled();
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('não consulta bootstrap para perfil já admin', async () => {
    render(<AdminBootstrapCard profile={{ ...baseProfile, role: 'admin' }} />);

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /tornar-me administrador/i })).not.toBeInTheDocument();
    });
    expect(rpc).not.toHaveBeenCalled();
  });
});
