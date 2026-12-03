import { supabase } from '../supabaseClient';
import { AppError, check } from './core';

/**
 * Delete the signed-in player's account and everything that's theirs
 * (migration 006). The password is checked first, so an unlocked phone
 * isn't enough to wipe someone's history. The database removes it all in
 * one go: if anything fails, nothing is removed. Sign out afterwards
 * (AuthContext's signOut), since the sign-in no longer exists.
 */
export async function deleteAccount(password) {
  if (!password) throw new AppError('Enter your password to confirm.', 'password');
  const { data } = await supabase.auth.getSession();
  const email = data && data.session && data.session.user && data.session.user.email;
  if (!email) throw new AppError('Sign in again, then delete your account.');

  const { error: authError } = await supabase.auth.signInWithPassword({ email, password });
  if (authError) throw new AppError('That password isn’t right.', 'password');

  const { error } = await supabase.rpc('delete_my_account');
  if (error) {
    // Migration 006 hasn't been run on this database yet
    if (error.code === 'PGRST202' || error.code === '42883') {
      throw new AppError('Deleting accounts isn’t switched on yet. Nothing was removed.');
    }
    check(error, 'Couldn’t delete your account. Nothing was removed.');
  }
}
