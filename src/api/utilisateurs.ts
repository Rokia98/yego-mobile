import { api } from './client';
import type { Utilisateur } from './types';

export function monProfil(id: number): Promise<Utilisateur> {
  return api.get<Utilisateur>(`/utilisateurs/${id}`).then((r) => r.data);
}

// `photoUrl` : URL http(s) ou data URI base64 (image ≤ 40 Ko décodée — voir
// src/photoProfil.ts qui prépare la valeur avant l'appel).
// Champ OMIS = inchangé ; `photoUrl: null` explicite = retire la photo (le serveur
// distingue les deux — ne pas envoyer `null` par erreur pour un champ qu'on ne
// touche pas).
// Depuis 0.29.0 : `motDePasse` n'est plus accepté ici (400) — voir
// `changerMotDePasse` dans api/auth.ts (PATCH /auth/mot-de-passe).
export function modifierProfil(
  id: number,
  champs: { nom?: string; email?: string; photoUrl?: string | null },
): Promise<Utilisateur> {
  return api.patch<Utilisateur>(`/utilisateurs/${id}`, champs).then((r) => r.data);
}

// Suppression définitive du compte par son titulaire (exigée par l'App Store et
// Google Play). Les réservations passées restent côté serveur, détachées du
// compte, pour la comptabilité des compagnies.
export function supprimerCompte(id: number): Promise<void> {
  return api.delete(`/utilisateurs/${id}`).then(() => undefined);
}
