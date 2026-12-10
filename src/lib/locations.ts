import { supabase } from '@/lib/supabase';
import type { Location } from '@/types';

export const LOCATION_NAME_MAX_LENGTH = 120;
export const LOCATION_DESCRIPTION_MAX_LENGTH = 500;

export interface LocationInput {
  name: string;
  description?: string;
  active?: boolean;
}

export function normalizeLocationName(value: string): string {
  return value.trim();
}

export function normalizeLocationDescription(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function validateLocationInput(input: LocationInput): string | null {
  const name = normalizeLocationName(input.name);
  if (name.length < 2) return 'Informe um nome com pelo menos 2 caracteres.';
  if (name.length > LOCATION_NAME_MAX_LENGTH) {
    return `O nome deve ter no máximo ${LOCATION_NAME_MAX_LENGTH} caracteres.`;
  }
  if ((input.description ?? '').trim().length > LOCATION_DESCRIPTION_MAX_LENGTH) {
    return `A descrição deve ter no máximo ${LOCATION_DESCRIPTION_MAX_LENGTH} caracteres.`;
  }
  return null;
}

export function isDuplicateLocationError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === '23505' || /duplicate|unique/i.test(error.message ?? '');
}

export async function createLocation(input: LocationInput, userId: string): Promise<Location> {
  const { data, error } = await supabase
    .from('locations')
    .insert({
      name: normalizeLocationName(input.name),
      description: normalizeLocationDescription(input.description ?? ''),
      active: input.active ?? true,
      created_by: userId,
      updated_by: userId,
    })
    .select('*')
    .single();

  if (error) throw error;
  return data as Location;
}

export async function updateLocation(
  id: string,
  input: LocationInput,
  userId: string,
): Promise<Location> {
  const payload: Record<string, unknown> = {
    name: normalizeLocationName(input.name),
    description: normalizeLocationDescription(input.description ?? ''),
    updated_by: userId,
  };
  if (typeof input.active === 'boolean') payload.active = input.active;

  const { data, error } = await supabase
    .from('locations')
    .update(payload)
    .eq('id', id)
    .select('*')
    .single();

  if (error) throw error;
  return data as Location;
}

export async function setLocationActive(
  id: string,
  active: boolean,
  userId: string,
): Promise<void> {
  const { error } = await supabase
    .from('locations')
    .update({ active, updated_by: userId })
    .eq('id', id);
  if (error) throw error;
}

export async function deleteLocation(id: string): Promise<void> {
  const { error } = await supabase.from('locations').delete().eq('id', id);
  if (error) throw error;
}

export function locationDisplayName(location?: Pick<Location, 'name'> | null): string {
  return location?.name ?? 'Sem local';
}
